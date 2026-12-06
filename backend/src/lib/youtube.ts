/**
 * @fileoverview YouTube Data API v3 との連携。
 * チャンネルのアップロード再生リスト(playlistItems.list)から最新の動画IDを取得し、
 * videos.list で詳細を取得して、配信中・配信予定のものだけを返す。
 * 結果は youtubeCache に3分間キャッシュする。
 *
 * ※ search.list は使わない。search.list は2026年6月以降、専用の利用枠(既定で1日100回)で
 *   数えられるため、定期同期で使うとすぐに上限に達する。
 *   この方式なら1チャンネルあたり1回の取得で2ユニット(playlistItems 1 + videos 1)で済む。
 */

/**
 * YouTubeから取得したライブ配信の情報
 * @property {string} videoId - YouTubeの動画ID
 * @property {string} title - タイトル
 * @property {string} thumbnail - サムネイルURL(高画質)
 * @property {string} channelTitle - チャンネル名
 * @property {string} [channelIcon] - チャンネルアイコンURL(動画のdefaultサムネイル)
 * @property {string} [description] - 説明文
 * @property {0|1|2} isLive - 0:終了・通常動画 / 1:配信中 / 2:配信予定
 * @property {string} [scheduledStartTime] - 配信開始予定時刻(ISO 8601)
 * @property {number} [viewers] - 同時視聴者数
 */
export interface LiveVideo {
  videoId: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  channelIcon?: string;
  description?: string;
  isLive: 0 | 1 | 2; // 0=終了, 1=配信中, 2=配信予定
  scheduledStartTime?: string;
  viewers?: number;
}

import { youtubeCache, TTL } from "./youtubeCache";

const API_BASE = "https://www.googleapis.com/youtube/v3";

/** アップロード再生リストから取得する動画の件数(videos.list の1回の上限と同じ50件) */
const RECENT_UPLOADS_LIMIT = 50;

/**
 * 配信中(1) → 配信予定(2) → その他(0) の順に並べるための比較関数。
 * ※ isLive の数値の大小(b.isLive - a.isLive)で並べると配信予定が先になるため、順位を明示する。
 * @param {LiveVideo} a
 * @param {LiveVideo} b
 * @returns {number} 並び順の比較結果
 */
function byLiveStatus(a: LiveVideo, b: LiveVideo): number {
  const rank = (v: LiveVideo) => (v.isLive === 1 ? 0 : v.isLive === 2 ? 1 : 2);
  return rank(a) - rank(b);
}

/**
 * 指定チャンネルIDの配信中・配信予定の動画一覧を取得する。
 *
 * 1. チャンネルのアップロード再生リストから最新50件の動画IDを取得(1ユニット)
 * 2. videos.list で詳細をまとめて取得(1ユニット)
 * 3. 配信中(1)・配信予定(2)のものだけに絞り込む
 *
 * 結果はキャッシュ(TTL.LIVE_LIST)し、キャッシュが有効な間はAPIを呼ばずに返す。
 *
 * @param {string} channelId - 対象のYouTubeチャンネルID
 * @returns {Promise<LiveVideo[]>} 配信中→配信予定の順にソートされたLiveVideo配列
 * @throws {Error} YOUTUBE_API_KEY が未設定の場合
 */
export async function getLiveFromChannel(channelId: string): Promise<LiveVideo[]> {
  const API_KEY = process.env.YOUTUBE_API_KEY;
  const cacheKey = `live_list:${channelId}`;
  const cached = youtubeCache.get<LiveVideo[]>(cacheKey);

  if (cached) {
    console.log(`[cache] HIT ${cacheKey}`);
    return cached;
  }
  if (!API_KEY) {
    throw new Error("YOUTUBE_API_KEY が設定されていません");
  }

  const uploadsPlaylistId = await getUploadsPlaylistId(channelId, API_KEY);
  if (!uploadsPlaylistId) return [];

  const videoIds = await fetchRecentUploadIds(uploadsPlaylistId, API_KEY);
  if (videoIds.length === 0) {
    youtubeCache.set(cacheKey, [], TTL.LIVE_LIST);
    return [];
  }

  const videos = await fetchVideoDetails(videoIds, API_KEY);
  const results = videos
    .filter((v) => v.isLive !== 0)
    .sort(byLiveStatus);

  youtubeCache.set(cacheKey, results, TTL.LIVE_LIST);
  console.log(`[cache] SET ${cacheKey} (${results.length}件, TTL:3分)`);

  return results;
}

/**
 * チャンネルのアップロード再生リストIDを返す。
 *
 * 通常のチャンネルID("UC"で始まる)は、先頭を"UU"に置き換えたものがアップロード再生リストIDになるため、
 * APIを呼ばずに求める。それ以外の形式の場合のみ channels.list(1ユニット)で取得し、1時間キャッシュする。
 *
 * @param {string} channelId - YouTubeチャンネルID
 * @param {string} apiKey - YouTube Data APIキー
 * @returns {Promise<string | null>} アップロード再生リストID。取得できなければ null
 */
async function getUploadsPlaylistId(channelId: string, apiKey: string): Promise<string | null> {
  if (channelId.startsWith("UC")) {
    return "UU" + channelId.slice(2);
  }

  const cacheKey = `uploads_playlist:${channelId}`;
  const cached = youtubeCache.get<string>(cacheKey);
  if (cached) return cached;

  const url =
    `${API_BASE}/channels` +
    `?part=contentDetails` +
    `&id=${encodeURIComponent(channelId)}` +
    `&key=${apiKey}`;

  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[youtube] Channels API エラー(${channelId}): ${res.status}`);
    return null;
  }

  const data = await res.json();
  const playlistId: string | undefined =
    data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!playlistId) {
    console.error(`[youtube] アップロード再生リストが見つかりません(${channelId})`);
    return null;
  }

  youtubeCache.set(cacheKey, playlistId, TTL.CHANNEL_INFO);
  return playlistId;
}

/**
 * アップロード再生リストから、新しい順に最大50件の動画IDを取得する(playlistItems.list:1ユニット)。
 * 配信中・配信予定の枠もアップロード再生リストに含まれる。
 * APIエラー時(動画が1本もないチャンネルの404を含む)は例外を投げず空配列を返す。
 *
 * @param {string} playlistId - アップロード再生リストID
 * @param {string} apiKey - YouTube Data APIキー
 * @returns {Promise<string[]>} 動画IDの配列
 */
async function fetchRecentUploadIds(playlistId: string, apiKey: string): Promise<string[]> {
  const url =
    `${API_BASE}/playlistItems` +
    `?part=contentDetails` +
    `&playlistId=${encodeURIComponent(playlistId)}` +
    `&maxResults=${RECENT_UPLOADS_LIMIT}` +
    `&key=${apiKey}`;

  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[youtube] PlaylistItems API エラー(${playlistId}): ${res.status}`);
    return [];
  }

  const data = await res.json();
  return (data.items ?? [])
    .map((item: any) => item.contentDetails?.videoId)
    .filter(Boolean);
}

/**
 * YouTube Videos APIを叩き、videoIdリストから詳細情報(タイトル・配信状況等)を
 * 取得してLiveVideo[]に整形する(videos.list:1ユニット)。APIエラー時は空配列を返す。
 *
 * isLiveの判定には snippet.liveBroadcastContent を使う:
 * - "live" → 配信中(1)
 * - "upcoming" → 配信予定(2)
 * - "none"(終了済みの配信・通常動画) → 0
 *
 * @param {string[]} videoIds - 詳細を取得するvideoId(最大50件)
 * @param {string} apiKey - YouTube Data APIキー
 * @returns {Promise<LiveVideo[]>} 整形した配信情報
 */
async function fetchVideoDetails(
  videoIds: string[],
  apiKey: string
): Promise<LiveVideo[]> {
  const url =
    `${API_BASE}/videos` +
    `?part=snippet,liveStreamingDetails` +
    `&id=${videoIds.join(",")}` +
    `&key=${apiKey}`;

  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[youtube] Videos API エラー: ${res.status}`);
    return [];
  }

  const data = await res.json();

  return (data.items ?? []).map((video: any): LiveVideo => {
    const liveDetails = video.liveStreamingDetails || {};
    const broadcast = video.snippet?.liveBroadcastContent;
    const status: 0 | 1 | 2 =
      broadcast === "live" ? 1 : broadcast === "upcoming" ? 2 : 0;

    return {
      videoId: video.id,
      title: video.snippet.title,
      thumbnail: video.snippet.thumbnails?.high?.url ?? "",
      channelTitle: video.snippet.channelTitle,
      channelIcon: video.snippet.thumbnails?.default?.url,
      description: video.snippet.description,
      isLive: status,
      scheduledStartTime: liveDetails.scheduledStartTime,
      viewers: liveDetails.concurrentViewers
        ? parseInt(liveDetails.concurrentViewers, 10)
        : 0,
    };
  });
}

/**
 * 複数チャンネルIDの配信情報をまとめて取得しマージする。
 * 一部チャンネルの取得に失敗しても(Promise.allSettled)、
 * 成功分だけを返しエラーはログに出すのみで処理を止めない。
 *
 * @param {string[]} channelIds - 対象チャンネルIDの配列
 * @returns {Promise<LiveVideo[]>} 配信中→配信予定の順にソートされたLiveVideo配列
 */
export async function getLiveFromChannels(
  channelIds: string[]
): Promise<LiveVideo[]> {
  const results = await Promise.allSettled(
    channelIds.map((id) => getLiveFromChannel(id))
  );

  const videos: LiveVideo[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") {
      videos.push(...result.value);
    } else {
      console.error("[youtube] チャンネル取得エラー:", result.reason);
    }
  }

  // 配信中 → 配信予定 の順にソート
  return videos.sort(byLiveStatus);
}
