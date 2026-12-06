/**
 * @fileoverview JWTの発行・検証(認証ルート /auth で使用)。
 * ※ JWT_SECRET が未設定の場合は開発用の固定値にフォールバックする。
 */

// jsonwebtoken ライブラリを読み込み
// jwt → 実際にトークンを作成・検証するための本体
// SignOptions → sign() に渡すオプションの型
import jwt, { SignOptions } from "jsonwebtoken";

/**
 * JWT_SECRET
 * 
 * ・JWTの署名に使う「秘密鍵」
 * ・process.env.JWT_SECRET があればそれを使用
 * ・なければ開発用として "your_secret" を使用
 */
export const JWT_SECRET = process.env.JWT_SECRET || "your_secret";

/**
 * ペイロードからJWTを発行する(有効期限1時間)。
 * @param {object} payload - トークンに含める情報(例: { userId })
 * @returns {string} 署名済みのJWT
 */
export function signToken(payload: object) {
  // トークンのオプション設定
  // expiresIn: 有効期限（1時間）
  const options: SignOptions = { expiresIn: "1h" };

  // jwt.sign(ペイロード, 秘密鍵, オプション)
  // JWT_SECRET を string 型として明示キャスト
  return jwt.sign(payload, JWT_SECRET as string, options);
}

/**
 * JWTを検証してペイロードを返す。
 * @param {string} token - 検証するJWT
 * @returns {string | import("jsonwebtoken").JwtPayload} デコードしたペイロード
 * @throws {import("jsonwebtoken").JsonWebTokenError} 署名不正・期限切れの場合
 */
export function verifyToken(token: string) {
  return jwt.verify(token, JWT_SECRET as string);
}
