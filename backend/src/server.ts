/**
 * @fileoverview バックエンドサーバーのエントリーポイント。
 * - Expressのミドルウェアとルートを登録する
 * - 同じHTTPサーバー上にSocket.IOとmediasoup(SFU)を起動する
 * - 起動後、YouTubeの配信情報をDBへ同期し、以降3分ごとに定期同期する
 */

import express from "express";
import cors from "cors";
import { createServer } from "http";
import cookieParser from "cookie-parser";
import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import streamsRouter from "./routes/streams";
import channelRoutes from "./routes/channels";
import { syncYouTubeStreams } from "./services/youtubeSync";
import { initSocket } from "./socket";
import dotenv from "dotenv";
dotenv.config();

/**
 * Expressアプリケーション本体
 */
const app = express();
/**
 * Express と Socket.IO で共有するHTTPサーバー
 */
const httpServer = createServer(app);

// ── middleware ────────────────────────────────
app.use(cookieParser());
app.use(express.json());
// ✅ 修正
app.use(cors({
  origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
  credentials: true,
}));
app.use("/uploads", express.static("uploads"));

// ── routes ────────────────────────────────────
app.use("/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/streams", streamsRouter);
app.use("/api/channels", channelRoutes);

// ── Socket.IO + mediasoup ─────────────────────
initSocket(httpServer);

// ── サーバー起動 ──────────────────────────────
/**
 * YouTube同期の間隔(分)を返す。
 * 環境変数 YOUTUBE_SYNC_INTERVAL_MINUTES が1以上の数値ならその値、それ以外は3分。
 * @returns {number} 同期間隔(分)
 */
function getSyncIntervalMinutes(): number {
  const value = Number(process.env.YOUTUBE_SYNC_INTERVAL_MINUTES);
  return Number.isFinite(value) && value >= 1 ? value : 3;
}

/**
 * 待ち受けポート番号(環境変数 PORT、未設定なら 3001)
 */
const PORT = process.env.PORT ?? 3001;

/**
 * サーバーを起動する。
 * 起動後の処理:
 * - USE_MOCK=true の場合はYouTube同期をスキップする
 * - YOUTUBE_CHANNEL_IDS(カンマ区切り)が未設定の場合もスキップする
 * - それ以外は即時に1回同期し、以降 YOUTUBE_SYNC_INTERVAL_MINUTES 分ごと(既定3分)に syncYouTubeStreams を実行する
 *
 * YouTube APIの利用量は「チャンネル数 × 2ユニット × 1日の同期回数」。
 * 例: 3分間隔なら1チャンネルあたり1日約960ユニット(無料枠は1日10,000ユニット)。
 */
httpServer.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`);

  // YouTube定期同期
  if (process.env.USE_MOCK === "true") {
    console.log("[sync] SKIP（USE_MOCK=true）");
    return;
  }

  const channelIds = process.env.YOUTUBE_CHANNEL_IDS?.split(",").map(id => id.trim()) ?? [];
  if (channelIds.length === 0) {
    console.warn("[sync] YOUTUBE_CHANNEL_IDS is not set, skipping.");
    return;
  }

  const intervalMinutes = getSyncIntervalMinutes();
  console.log(`[sync] 対象チャンネル数: ${channelIds.length} / 同期間隔: ${intervalMinutes}分`);
  await syncYouTubeStreams(channelIds);

  setInterval(() => syncYouTubeStreams(channelIds), intervalMinutes * 60 * 1000);
});

export default app;