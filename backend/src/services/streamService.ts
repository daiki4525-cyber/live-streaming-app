/**
 * @fileoverview 配信情報の取得ロジック。
 * YouTube由来の配信とDB内のINTERNAL配信を、共通の形式(StreamDto)にそろえて返す。
 */

import prisma from "../lib/prisma";
import { Prisma } from "@prisma/client"; // ← 追加
import { getLiveFromChannel, LiveVideo } from "../lib/youtube";

/**
 * フロントに返す配信情報の共通DTO。
 * YouTube由来(source: "YOUTUBE")とDB内配信(source: "INTERNAL")の両方をこの形に正規化する。
 */
export interface StreamDto {
  id: string;
  title: string;
  description: string | null;
  thumbnail: string | null;
  source: "YOUTUBE" | "INTERNAL";
  isLive: 0 | 1 | 2;
  viewerCount: number;
  scheduledStartTime: string | null;
  userId: number | null;
  channel: {
    id: number;
    name: string;
    avatarUrl: string | null;
  };
  user: { name: string; avatarUrl: string | null } | null;
  createdAt: string;
}

// ↓ Prismaのinclude結果に対応した型を明示的に定義
type StreamWithRelations = Prisma.StreamGetPayload<{
  include: { channel: true; User: true };
}>;

/**
 * 環境変数YOUTUBE_CHANNEL_IDSに設定された全チャンネルの配信中・配信予定動画を取得し、
 * StreamDto形式に変換して返す。
 *
 * - USE_MOCK=true の場合はYouTube API自体を呼ばず空配列を返す(モック運用/開発用)
 * - チャンネルIDごとの取得は Promise.allSettled で行い、一部失敗しても続行する
 * - isLive===0(終了/通常動画)のものは除外し、配信中・配信予定のみ返す
 */
async function getYouTubeStreams(): Promise<StreamDto[]> {
  if (process.env.USE_MOCK === "true") {
    console.log("[streamService] MOCK MODE - YouTube APIスキップ");
    return [];
  }

  const channelIds = process.env.YOUTUBE_CHANNEL_IDS?.split(",").map(id => id.trim()) ?? [];
  if (channelIds.length === 0) {
    console.warn("[streamService] YOUTUBE_CHANNEL_IDS が未設定です");
    return [];
  }

  try {
    const results = await Promise.allSettled(
      channelIds.map(id => getLiveFromChannel(id))
    );

    const allVideos: LiveVideo[] = [];
    results.forEach((result, i) => {
      if (result.status === "fulfilled") {
        allVideos.push(...result.value);
      } else {
        console.error(`[streamService] チャンネル取得失敗(${channelIds[i]}):`, result.reason);
      }
    });

    return allVideos
      .filter((v) => v.isLive !== 0)
      .map((v): StreamDto => ({
        id: v.videoId,
        title: v.title,
        description: v.description ?? null,
        thumbnail: v.thumbnail,
        source: "YOUTUBE",
        isLive: v.isLive,
        viewerCount: v.viewers ?? 0,
        scheduledStartTime: v.scheduledStartTime ?? null,
        channel: {
          id: 0,
          name: v.channelTitle,
          avatarUrl: v.channelIcon ?? null,
        },
        user: null,
        createdAt: new Date().toISOString(),
        userId: null,
      }));
  } catch (err) {
    console.error("[streamService] YouTube取得エラー:", err);
    return [];
  }
}

/**
 * DB内の配信中(isLive: 1)のINTERNAL配信一覧を、作成日時の新しい順にStreamDto形式で取得する。
 */
async function getInternalStreams(): Promise<StreamDto[]> {
  const streams = await prisma.stream.findMany({
    where: {
      source: "INTERNAL",
      isLive: 1,
    },
    include: { channel: true, User: true },
    orderBy: { createdAt: "desc" },
  });

  return streams.map(internalStreamToDto); // ← 共通関数を再利用
}

/**
 * 詳細ページ用: isLiveの状態に関わらず単一のstreamを取得する
 * Prismaから取得したStream(relations込み)をStreamDtoに変換する。
 * getInternalStreams / getStreamById の両方から共通利用される。
 */
function internalStreamToDto(stream: StreamWithRelations): StreamDto {
  return {
    id: String(stream.id),
    title: stream.title,
    description: stream.description ?? null,
    thumbnail: stream.thumbnail ?? stream.channel.avatarUrl ?? null,
    source: "INTERNAL",
    isLive: stream.isLive as 0 | 1 | 2,
    viewerCount: 0,
    scheduledStartTime: null,
    userId: stream.userId,
    channel: {
      id: stream.channel.id,
      name: stream.channel.name,
      avatarUrl: stream.channel.avatarUrl ?? null,
    },
    user: stream.User
      ? { name: stream.User.name, avatarUrl: stream.User.avatarUrl ?? null }
      : null,
    createdAt: stream.createdAt.toISOString(),
  };
}

/**
 * 一覧画面向けに、現在アクティブな配信(YouTube配信中/予定 + DB内配信中)をまとめて取得する。
 * 2つのソースを並列取得し単純に連結して返す(ソート等はルート側/フロント側に委ねる)。
 */
export async function getActiveStreams(): Promise<StreamDto[]> {
  const [youtubeStreams, internalStreams] = await Promise.all([
    getYouTubeStreams(),
    getInternalStreams(),
  ]);
  return [...youtubeStreams, ...internalStreams];
}

/**
 * 詳細ページ向けに、IDから単一の配信を取得する。
 * IDが数値文字列であればINTERNAL配信のPK、それ以外はYouTubeのvideoIdとして扱う。
 *
 * 注意: INTERNAL配信はisLiveの状態を問わず(終了済みでも)取得できるが、
 * YouTube側は getYouTubeStreams() を再利用するため配信中・配信予定のもの限定となる。
 */
export async function getStreamById(id: string): Promise<StreamDto | null> {
  // 数値文字列 = INTERNAL配信のID として扱う
  if (/^\d+$/.test(id)) {
    const stream = await prisma.stream.findUnique({
      where: { id: Number(id) },
      include: { channel: true, User: true },
    });
    if (!stream || stream.source !== "INTERNAL") return null;
    return internalStreamToDto(stream);
  }

  // それ以外はYouTube動画IDとして扱う（配信中のもののみ検索対象）
  const youtubeStreams = await getYouTubeStreams();
  return youtubeStreams.find((s) => s.id === id) ?? null;
}