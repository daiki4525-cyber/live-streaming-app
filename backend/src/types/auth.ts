/**
 * @fileoverview 認証関連の型定義。※ 現在どのファイルからも使われていない(middlewares/auth.ts の AuthRequest を使用)。
 */

import { Request } from "express";

/**
 * 認証済みリクエストの型
 * @property {number} [userId] - ログインユーザーのID
 * @property {{id: number, name: string, email: string, bio?: string|null, avatarUrl?: string|null}} [user] - ログインユーザーの情報
 */
export interface AuthRequest extends Request {
  userId?: number;
  user?: {
    id: number;
    name: string;
    email: string;
    bio?: string | null;
    avatarUrl?: string | null;
  };
}
