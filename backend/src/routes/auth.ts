/**
 * @fileoverview 認証API(/auth)。会員登録・ログイン・ログアウト・ログインユーザー取得を提供する。
 * ログイン成功時はJWTを httpOnly Cookie(token)に保存する。
 */

import { Router } from "express";
import bcrypt from "bcrypt";
import prisma from "../lib/prisma";
import { signToken, verifyToken } from "../lib/auth";

const router = Router();

/**
 * 認証Cookieの共通オプション。
 * clearCookie 時も同じオプションを使わないと削除が効かないため一か所で管理する。
 * ※ secure は開発環境のため false(本番では true にする)
 */
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: false,   // 本番環境では true に変更
  sameSite: "lax" as const,
  path: "/",
};


/**
 * POST /login
 * メールアドレス・パスワードで認証し、成功すればJWTをhttpOnly Cookieにセットする。
 * パスワード自体はレスポンスに含めない(safeUserとして除外して返す)。
 *
 * 失敗パターン:
 * - email/passwordが空 → 400
 * - ユーザーが存在しない、またはパスワード不一致 → 401(どちらも同一メッセージで返しユーザー存在の推測を防ぐ)
 */
router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ message: "Missing fields" });

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.status(401).json({ message: "Invalid email or password" });

  const isValid = await bcrypt.compare(password, user.password);
  if (!isValid) return res.status(401).json({ message: "Invalid email or password" });

  const token = signToken({ userId: user.id });

  res.cookie("token", token, {
    ...COOKIE_OPTIONS,
    maxAge: 60 * 60 * 1000, // 1時間（maxAge は clearCookie に不要なので分離）
  });

  const { password: _, ...safeUser } = user;
  res.json({ user: safeUser });
});

/**
 * POST /register
 * 新規ユーザーを作成する。パスワードはbcryptでハッシュ化して保存する。
 * 登録のみでログイン(Cookie発行)はしない点に注意。
 *
 * 失敗パターン:
 * - 必須フィールド不足 → 400
 * - emailが既に登録済み → 409
 */
router.post("/register", async (req, res) => {
  const { name, username, email, password } = req.body;
  if (!name || !username || !email || !password)
    return res.status(400).json({ message: "Missing fields" });

  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) return res.status(409).json({ message: "Email already exists" });

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { name, username, email, password: hashedPassword },
  });

  const { password: _, ...safeUser } = user;
  res.status(201).json(safeUser);
});

/**
 * POST /logout
 * 認証Cookie(token)を削除する。
 * clearCookie時にはlogin時と同じCOOKIE_OPTIONS(maxAge以外)を渡す必要がある
 * (オプションが一致しないとブラウザ側で削除が効かないため)。
 */
router.post("/logout", (req, res) => {
  console.log("cookies:", req.cookies);
  console.log("headers:", req.headers.cookie);
  res.clearCookie("token", COOKIE_OPTIONS);
  res.json({ message: "Logged out" });
});

/**
 * GET /me
 * Cookieのtokenを検証し、ログイン中のユーザー情報を返す。
 * 未ログイン・トークン不正・ユーザーが存在しない場合はいずれも
 * 401 { user: null } を返す(フロント側で分岐しやすいよう統一)。
 */
router.get("/me", async (req, res) => {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ user: null });

  try {
    const payload: any = verifyToken(token);
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user) return res.status(401).json({ user: null });

    const { password: _, ...safeUser } = user;
    res.json({ user: safeUser });
  } catch {
    res.status(401).json({ user: null });
  }
});

export default router;