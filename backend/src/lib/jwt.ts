/**
 * @fileoverview JWTの発行・検証(Socket.IOの接続認証で使用)。
 * lib/auth.ts と異なり、検証失敗時は例外を投げずに null を返す。
 */

import jwt, { SignOptions } from "jsonwebtoken";

/**
 * 署名に使う秘密鍵(環境変数 JWT_SECRET)
 */
const JWT_SECRET = process.env.JWT_SECRET as string;

/**
 * JWTに含めるペイロード
 * @property {number} userId - ログインユーザーのID
 */
export interface TokenPayload {
  userId: number;
}

/**
 * ペイロードからJWTを署名・発行する。有効期限は1時間固定。
 *
 * @param payload - トークンに含めるユーザー情報(userId)
 * @returns 署名済みJWT文字列
 */
export function signToken(payload: TokenPayload): string {
  // jwt.sign の型にキャストして TypeScript エラー回避
  return jwt.sign(payload as jwt.JwtPayload, JWT_SECRET, {
    expiresIn: "1h",
  } as SignOptions);
}

/**
 * JWTを検証し、有効であればペイロードを返す。
 * 署名不正・期限切れなど検証に失敗した場合はnullを返す(例外は投げない)。
 *
 * @param token - 検証対象のJWT文字列
 * @returns 検証成功時はペイロード、失敗時はnull
 */
export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;
    return decoded;
  } catch {
    return null;
  }
}
