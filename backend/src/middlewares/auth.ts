/**
 * @fileoverview 認証ミドルウェア(DB照会あり)。
 * CookieのJWTを検証し、DBから取得したユーザー情報を req.user に設定する。各APIルートで使用。
 */

import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";

const JWT_SECRET = process.env.JWT_SECRET!;

/** authMiddleware通過後、req.userにログインユーザー情報が付与されるRequest型 */
export interface AuthRequest extends Request {
  user?: {
    id: number;
    name: string;
    email: string;
  };
}

/**
 * Cookieに含まれるJWTを検証し、対応するユーザーをDBから取得してreq.userに詰めるミドルウェア。
 *
 * 以下のいずれかに該当する場合は401を返しnext()を呼ばずに処理を止める:
 * - Cookieにtokenが無い
 * - トークンの検証に失敗(署名不正・期限切れ等)
 * - トークンのuserIdに対応するユーザーがDBに存在しない
 */
export const authMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    //Cookie から読む
    const token = req.cookies?.token;

    if (!token) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const payload = jwt.verify(token, JWT_SECRET) as { userId: number };

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
};
