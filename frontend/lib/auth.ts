//C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\lib\auth.ts
import { jwtDecode } from "jwt-decode";

type JwtPayload = {
  userId: number;
  name: string;
  email: string;
  iat: number;
  exp: number;
};

/**
 * localStorageに保存された認証トークンを取得する。
 * SSR(サーバーサイド)では window が存在しないため null を返す。
 */
export function getToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("token");
}

/**
 * 保存されているトークンをデコードし、ユーザー情報を取得する。
 * トークンが無い、または不正な場合(期限切れ・改ざん等)はnullを返す。
 *
 * 注意: 署名検証はしていないため、あくまで表示用の情報取得に留める。
 * 認可判定はサーバー側の検証結果を正とすること。
 */
export function getUserFromToken() {
  const token = getToken();
  if (!token) return null;

  try {
    return jwtDecode<JwtPayload>(token);
  } catch {
    return null;
  }
}

/**
 * ログアウト処理。保存されているトークンを削除する。
 * リダイレクトなど画面遷移は呼び出し側の責務とする。
 */
export function logout() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("token");
}
