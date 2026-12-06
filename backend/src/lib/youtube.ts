/**
 * @fileoverview YouTube Data API v3 との連携。
 * search.list で配信中・配信予定の動画IDを取得し、videos.list で詳細を取得する。
 * 結果は youtubeCache に3分間キャッシュする。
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

/**
 * 指定チャンネルIDの配信中・配信予定の動画一覧を取得する。
 *
 * YouTube Search APIで"live"/"upcoming"のvideoIdを並列取得し、
 * 重複除去したのちVideos APIで詳細情報をまとめて取得する。
 * 結果はキャッシュ(TTL.LIVE_LIST)し、次回以降はキャッシュヒットすれば
 * APIを叩かずに返す。
 *
 * @param channelId - 対象のYouTubeチャンネルID
 * @returns 配信中→配信予定の順にソートされたLiveVideo配列
 * @throws YOUTUBE_API_KEY が未設定の場合
 */
  export async function getLiveFromChannel(channelId: string): Promise<LiveVideo[]> {
  console.log("[youtube] API_KEY:", process.env.YOUTUBE_API_KEY?.slice(0, 8) + "...");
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

  // live と upcoming を並列で取得
  const [liveIds, upcomingIds] = await Promise.all([
    searchVideoIds(channelId, "live", API_KEY),
    searchVideoIds(channelId, "upcoming", API_KEY),
  ]);

  // 重複を除いてマージ
  const allIds = [...new Set([...liveIds, ...upcomingIds])];
  if (allIds.length === 0) return [];

  // Step2: videos API で詳細情報を取得（一度に50件まで）
  const results: LiveVideo[] = [];
  const CHUNK = 50;
  for (let i = 0; i < allIds.length; i += CHUNK) {
    const chunk = allIds.slice(i, i + CHUNK);
    const videos = await fetchVideoDetails(chunk, API_KEY);
    results.push(...videos);
  }

  youtubeCache.set(cacheKey, results, TTL.LIVE_LIST);
  console.log(`[cache] SET ${cacheKey} (${results.length}件, TTL:3分)`);


  return results.sort((a, b) => b.isLive - a.isLive);
}

/**
 * YouTube Search APIを叩き、指定チャンネル・イベント種別(live/upcoming)の
 * videoIdリストを取得する。APIエラー時は例外を投げず空配列を返す。
 *
 * @param {string} channelId - 対象のYouTubeチャンネルID
 * @param {"live"|"upcoming"} eventType - 配信中(live) / 配信予定(upcoming)
 * @param {string} apiKey - YouTube Data APIキー
 * @returns {Promise<string[]>} videoIdの配列(最大50件)
 */
async function searchVideoIds(
  channelId: string,
  eventType: "live" | "upcoming",
  apiKey: string
): Promise<string[]> {
  const url =
    `https://www.googleapis.com/youtube/v3/search` +
    `?part=id` +
    `&type=video` +
    `&channelId=${channelId}` +
    `&eventType=${eventType}` +
    `&maxResults=50` +
    `&key=${apiKey}`;

  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[youtube] Search API エラー(${eventType}): ${res.status}`);
    return [];
  }

  const data = await res.json();
  return (data.items ?? []).map((item: any) => item.id.videoId).filter(Boolean);
}

/**
 * YouTube Videos APIを叩き、videoIdリストから詳細情報(タイトル・配信状況等)を
 * 取得してLiveVideo[]に整形する。APIエラー時は空配列を返す。
 *
 * isLiveの判定基準:
 * - actualStartTimeがあり、actualEndTimeが無い → 配信中(1)
 * - actualStartTimeが無く、scheduledStartTimeがある → 配信予定(2)
 * - それ以外(終了済み or 通常動画) → 0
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
    `https://www.googleapis.com/youtube/v3/videos` +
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
    let status: 0 | 1 | 2 = 0;

    if (liveDetails.actualStartTime && !liveDetails.actualEndTime) {
      status = 1; // 配信中
    } else if (!liveDetails.actualStartTime && liveDetails.scheduledStartTime) {
      status = 2; // 配信予定
    } else {
      status = 0; // 終了 or 通常動画
    }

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
 * @param channelIds - 対象チャンネルIDの配列
 * @returns 配信中→配信予定→終了の順にソートされたLiveVideo配列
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

  // 配信中 → 配信予定 → 終了 の順にソート
  return videos.sort((a, b) => b.isLive - a.isLive);
}