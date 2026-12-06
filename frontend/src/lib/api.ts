/**
 * バックエンドAPIへのfetchラッパー。
 * credentials: "include" とJSON用Content-Typeを常に付与し、
 * 各呼び出し側での重複設定を防ぐ。
 *
 * @param path - リクエスト先のパス(またはURL)
 * @param options - fetchに渡す追加オプション(headersはデフォルトとマージされる)
 */
export async function apiFetch(path: string, options: RequestInit = {}) {
  console.log("[apiFetch]", path);

  return fetch(path, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}



/**
 * メールアドレス・パスワードでログインし、ログインユーザー情報を返す。
 * レスポンスが失敗(res.ok === false)の場合はエラー内容をログに出したうえで例外を投げる。
 *
 * @param email - ログインメールアドレス
 * @param password - パスワード
 * @returns ログインに成功したユーザー情報
 * @throws レスポンスが失敗ステータスの場合
 */
export async function login(email: string, password: string) {
  const res = await apiFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  console.log("[login] status:", res.status);

  if (!res.ok) {
    const text = await res.text();
    console.error("[login] error response:", text);
    throw new Error("Login failed");
  }

  const data = await res.json();
  return data.user;
}