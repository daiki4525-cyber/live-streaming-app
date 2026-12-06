/**
 * @fileoverview mediasoup(SFU)のWorkerとRouterの初期化・取得。WebRTCの映像・音声を中継する土台となる。
 */

import * as mediasoup from "mediasoup";
import type { types } from "mediasoup";

/**
 * mediasoupのWorker(メディア処理を行う子プロセス)
 */
let worker: types.Worker;
/**
 * 映像・音声の中継を行うRouter(全配信で共有)
 */
let router: types.Router;

/**
 * mediasoup Worker/Routerを初期化する。サーバー起動時に一度だけ呼ぶ想定。
 *
 * Workerが予期せず終了(died)した場合は、2秒後に自身を再帰的に呼び出して
 * 自動再起動を試みる。
 *
 * サポートコーデック: audio(Opus), video(VP8)
 */
export async function initMediasoup(): Promise<void> {
  worker = await mediasoup.createWorker({
    logLevel: "warn",
    rtcMinPort: 10000,
    rtcMaxPort: 10100,
  });

  worker.on("died", () => {
    console.error("mediasoup worker died, restarting...");
    setTimeout(() => initMediasoup(), 2000);
  });

  router = await worker.createRouter({
    mediaCodecs: [
      { kind: "audio", mimeType: "audio/opus", clockRate: 48000, channels: 2 },
      { kind: "video", mimeType: "video/VP8", clockRate: 90000 },
    ],
  });
}

/**
 * 初期化済みのRouterを取得する。
 *
 * @throws initMediasoup()が未実行(routerが初期化されていない)場合
 */
export function getRouter(): types.Router {
  if (!router) throw new Error("mediasoup router not initialized");
  return router;
}