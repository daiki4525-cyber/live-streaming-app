/**
 * @fileoverview 配信API(/api/streams)。配信の一覧・詳細取得、作成・開始・終了・削除、YouTube配信の手動同期を提供する。
 */

import { Router, Request, Response } from "express";
import { getActiveStreams, getStreamById } from "../services/streamService";
import { syncYouTubeStreams } from "../services/youtubeSync";
import { authMiddleware, AuthRequest } from "../middlewares/auth";
import prisma from "../lib/prisma";
import { randomUUID, timingSafeEqual } from "crypto";

const router = Router();

/**
 * GET /api/streams
 * 配信一覧を取得する。クエリパラメータでsource/isLiveによる絞り込みが可能。
 * - source: "YOUTUBE" | "INTERNAL"
 * - isLive: "1"(配信中) | "2"(該当ステータス。値の意味はスキーマ定義に依存)
 */
router.get("/", async (req: Request, res: Response) => {
  try {
    let streams = await getActiveStreams();
    if (req.query.source === "YOUTUBE" || req.query.source === "INTERNAL") {
      streams = streams.filter((s) => s.source === req.query.source);
    }
    if (req.query.isLive === "1" || req.query.isLive === "2") {
      const targetStatus = parseInt(req.query.isLive as string) as 1 | 2;
      streams = streams.filter((s) => s.isLive === targetStatus);
    }
    return res.json({ streams });
  } catch (err) {
    console.error("[GET /api/streams]", err);
    return res.status(500).json({ error: "配信一覧の取得に失敗しました" });
  }
});

/**
 * GET /api/streams/:id
 * 指定IDの配信情報を1件取得する。存在しなければ404。
 */
router.get("/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    const stream = await getStreamById(id);
    if (!stream) {
      return res.status(404).json({ error: "配信が見つかりません" });
    }
    return res.json(stream);
  } catch (err) {
    console.error(`[GET /api/streams/${id}]`, err);
    return res.status(500).json({ error: "配信情報の取得に失敗しました" });
  }
});

/**
 * APIキーを比較する。処理時間の差からキーを推測されないよう timingSafeEqual を使う。
 * @param {string} a - リクエストで受け取ったキー
 * @param {string} b - 環境変数に設定されたキー
 * @returns {boolean} 一致すれば true
 */
function isSameKey(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * POST /api/streams/sync/youtube
 * 指定されたYouTubeチャンネルID群の配信情報を取得し、DBと同期する。
 * バッチ処理・cron等からの呼び出しを想定し、x-api-key ヘッダーに環境変数 SYNC_API_KEY と同じ値が必要。
 * (サーバー内部の3分ごとの自動同期は関数を直接呼ぶため、この認証の影響を受けない)
 *
 * 失敗パターン:
 * - SYNC_API_KEY が未設定 → 503
 * - x-api-key が無い・不一致 → 401
 * - channelIds が配列でない・空 → 400
 */
router.post("/sync/youtube", async (req: Request, res: Response) => {
  // 管理用キー(x-api-key ヘッダー)で保護する。未設定の場合は常に拒否する
  const expectedKey = process.env.SYNC_API_KEY;
  const providedKey = req.header("x-api-key");
  if (!expectedKey) {
    return res.status(503).json({ error: "同期APIは無効です（SYNC_API_KEY が未設定）" });
  }
  if (!providedKey || !isSameKey(providedKey, expectedKey)) {
    return res.status(401).json({ error: "APIキーが不正です" });
  }
  const { channelIds } = req.body as { channelIds?: string[] };
  if (!Array.isArray(channelIds) || channelIds.length === 0) {
    return res.status(400).json({ error: "channelIds（配列）が必要です" });
  }
  try {
    await syncYouTubeStreams(channelIds);
    return res.json({ message: "同期が完了しました", channelIds });
  } catch (err) {
    console.error("[POST /api/streams/sync/youtube]", err);
    return res.status(500).json({ error: "同期に失敗しました" });
  }
});

/**
 * POST /api/streams
 * ログイン中ユーザーが自分の所有するチャンネルに新規配信(INTERNAL)を作成する。
 * 作成時点ではisLive: 0(未配信)固定。配信開始は別途 /:id/start で行う。
 *
 * 失敗パターン:
 * - title/channelId未指定 → 400
 * - 指定channelIdが自分の所有チャンネルでない → 403
 */
router.post("/", authMiddleware, async (req: AuthRequest, res: Response) => {
  const { title, description, thumbnail, channelId } = req.body;
  if (!title) return res.status(400).json({ error: "タイトルは必須です" });
  if (!channelId) return res.status(400).json({ error: "channelIdは必須です" });
  try {
    const channel = await prisma.channel.findFirst({
      where: { id: Number(channelId), userId: req.user!.id },
    });
    if (!channel) {
      return res.status(403).json({ error: "チャンネルへのアクセス権がありません" });
    }
    const stream = await prisma.stream.create({
      data: {
        title, description, thumbnail,
        source: "INTERNAL",
        channelId: Number(channelId),
        userId: req.user!.id,
        isLive: 0,
      },
    });
    return res.status(201).json({ stream });
  } catch (err) {
    console.error("[POST /api/streams]", err);
    return res.status(500).json({ error: "配信の作成に失敗しました" });
  }
});

/**
 * POST /api/streams/:id/start
 * 自分の所有する配信(INTERNAL)を開始する。
 * isLiveを1(配信中)にし、startedAtを記録、視聴用のstreamKeyを新規発行する。
 *
 * 失敗パターン:
 * - 対象配信が存在しない(または他人の配信/INTERNAL以外) → 404
 * - 既に配信中 → 400
 */
router.post("/:id/start", authMiddleware, async (req: AuthRequest, res: Response) => {
  const streamId = Number(req.params.id);
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: streamId, userId: req.user!.id, source: "INTERNAL" },
    });
    if (!stream) return res.status(404).json({ error: "配信が見つかりません" });
    if (stream.isLive === 1) return res.status(400).json({ error: "すでに配信中です" });
    const updated = await prisma.stream.update({
      where: { id: streamId },
      data: { isLive: 1, startedAt: new Date(), endedAt: null, streamKey: randomUUID() },
    });
    return res.json({ streamKey: updated.streamKey });
  } catch (err) {
    console.error(`[POST /api/streams/${streamId}/start]`, err);
    return res.status(500).json({ error: "配信開始に失敗しました" });
  }
});

/**
 * POST /api/streams/:id/end
 * 自分の所有する配信を終了する。
 * isLiveを2にし、endedAtを記録、streamKeyを無効化(null)する。
 *
 * 失敗パターン: 対象配信が存在しない(または他人の配信) → 404
 */
router.post("/:id/end", authMiddleware, async (req: AuthRequest, res: Response) => {
  const streamId = Number(req.params.id);
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: streamId, userId: req.user!.id },
    });
    if (!stream) return res.status(404).json({ error: "配信が見つかりません" });
    await prisma.stream.update({
      where: { id: streamId },
      data: { isLive: 2, endedAt: new Date(), streamKey: null },
    });
    return res.json({ message: "配信を終了しました" });
  } catch (err) {
    console.error(`[POST /api/streams/${streamId}/end]`, err);
    return res.status(500).json({ error: "配信終了に失敗しました" });
  }
});

/**
 * DELETE /api/streams/:id
 * 自分の所有する配信を削除する。
 * 失敗パターン: 対象配信が存在しない(または他人の配信) → 404
 */
router.delete("/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
  const streamId = Number(req.params.id);
  try {
    const stream = await prisma.stream.findFirst({
      where: { id: streamId, userId: req.user!.id },
    });
    if (!stream) return res.status(404).json({ error: "配信が見つかりません" });

    await prisma.stream.delete({ where: { id: streamId } });
    return res.json({ message: "配信を削除しました" });
  } catch (err) {
    console.error(`[DELETE /api/streams/${streamId}]`, err);
    return res.status(500).json({ error: "削除に失敗しました" });
  }
});

/**
 * GET /api/streams/live/internal
 * 現在配信中(isLive: 1)のINTERNAL配信一覧を、開始時刻の新しい順に取得する。
 * チャンネル情報(channel)も併せて取得する。認証不要。
 */
router.get("/live/internal", async (_req: Request, res: Response) => {
  try {
    const streams = await prisma.stream.findMany({
      where: { isLive: 1, source: "INTERNAL" },
      include: { channel: true },
      orderBy: { startedAt: "desc" },
    });
    return res.json({ streams });
  } catch (err) {
    console.error("[GET /api/streams/live/internal]", err);
    return res.status(500).json({ error: "配信一覧の取得に失敗しました" });
  }
});

export default router;