/**
 * @fileoverview 認証ミドルウェア(軽量版・DB照会なし)。
 * ※ 現在どのルートからも使われていない。middlewares/auth.ts を使用すること。
 */

import { Request, Response, NextFunction } from "express";
import { verifyToken } from "../lib/auth";

/** 
 * authMiddleware通過後、req.userにトークンのペイロード(userIdのみ)が付与されるRequest型 
 */
export interface AuthRequest extends Request {
  user?: {
    userId: number;
  };
}

/**
 * Cookieに含まれるJWTを検証し、ペイロードのuserIdをreq.userに詰めるミドルウェア。
 * DBへの問い合わせは行わず、トークンの検証結果のみを信頼する軽量版。
 *
 * 以下のいずれかに該当する場合は401を返しnext()を呼ばずに処理を止める:
 * - Cookieにtokenが無い
 * - トークンの検証に失敗(署名不正・期限切れ等、verifyTokenがnullを返す/例外を投げる)
 */
export const authMiddleware = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const token = req.cookies?.token;

    if (!token) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const payload = verifyToken(token) as { userId: number };

    req.user = {
      userId: payload.userId,
    };

    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
};
