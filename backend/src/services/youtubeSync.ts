/**
 * @fileoverview YouTubeの配信中・配信予定の動画を取得し、DBのチャンネル・配信テーブルに反映(upsert)する同期処理。
 */

import prisma from "../lib/prisma";
import { getLiveFromChannel, LiveVideo } from "../lib/youtube";

/**
 * 指定チャンネルID群の配信中・配信予定動画をYouTubeから取得し、DB(Stream/Channel)に反映する。
 *
 * - 各チャンネルの取得はPromise.allSettledで並列実行し、一部失敗しても他は継続する
 * - 終了済み(isLive===0)の動画は同期対象から除外する
 * - DBへの反映(upsert)も並列実行する
 *
 * @param channelIds - 同期対象のYouTubeチャンネルID配列(空配列なら何もしない)
 */
export async function syncYouTubeStreams(channelIds: string[]): Promise<void> {
  if (channelIds.length === 0) return;

  console.log(`[youtubeSync] 同期開始: ${channelIds.length}チャンネル`);

  // 並列でAPIを叩く（直列→並列に変更）
  const results = await Promise.allSettled(
    channelIds.map((id) => getLiveFromChannel(id))
  );

  const allVideos: LiveVideo[] = [];
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      allVideos.push(...result.value);
    } else {
      // 1チャンネル失敗しても他は継続
      console.error(`[youtubeSync] チャンネル取得失敗(${channelIds[i]}):`, result.reason);
    }
  });

  // 終了済みをスキップ（配信中=1 と 配信予定=2 のみ処理）
  const activeVideos = allVideos.filter((v) => v.isLive !== 0);

  console.log(
    `[youtubeSync] 対象動画: ${activeVideos.length}件（全${allVideos.length}件中）`
  );

  // DB upsertも並列化
  await Promise.allSettled(activeVideos.map((video) => upsertVideoToDb(video)));

  console.log("[youtubeSync] 同期完了");
}

/**
 * 1件のYouTube動画情報をDBに反映する。
 * - Channelが存在しなければ動画のchannelTitleを元に新規作成する
 * - Streamはexternal Id(videoId)をキーにupsertする(存在すれば更新、無ければ作成)
 *
 * 個別のupsert失敗は例外を投げず、ログに残して処理を継続する
 * (syncYouTubeStreams側でPromise.allSettledされているため、ここで投げても他への影響はないが、
 * 呼び出し元でエラーハンドリングを分岐する必要をなくすため握りつぶしている)。
 */
async function upsertVideoToDb(video: LiveVideo): Promise<void> {
  try {
    let channel = await prisma.channel.findFirst({
      where: { name: video.channelTitle },
    });

    if (!channel) {
      console.log(`[youtubeSync] Channel作成: ${video.channelTitle}`);
      channel = await prisma.channel.create({
        data: {
          name: video.channelTitle,
          avatarUrl: video.channelIcon ?? null,
          bio: null,
        },
      });
    }

    await prisma.stream.upsert({
      where: { externalId: video.videoId },
      update: {
        title: video.title,
        description: video.description ?? null,
        thumbnail: video.thumbnail,
        channelId: channel.id,
      },
      create: {
        title: video.title,
        description: video.description ?? null,
        thumbnail: video.thumbnail,
        source: "YOUTUBE",
        externalId: video.videoId,
        channelId: channel.id,
        userId: null,
      },
    });

    console.log(`[youtubeSync] upsert完了: ${video.title}`);
  } catch (err) {
    console.error(`[youtubeSync] upsertエラー(${video.videoId}):`, err);
  }
}