/**
 * @fileoverview ヘルスチェックAPI。サーバーが稼働しているかを確認する。※ 現在 server.ts には登録されていない。
 */

import { Router } from "express";

const router = Router();

/**
 * GET /
 * サーバーの稼働確認。常に { status: "ok" } を返す。
 */
router.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

export default router;
