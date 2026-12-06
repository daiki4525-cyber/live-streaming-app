import { getUserFromToken } from "@/lib/auth";


/**
 * 認証トークン付きでfetchを実行するラッパー。
 * localStorageのtokenをAuthorizationヘッダーに付与し、
 * 401(未認証)を検知した場合はトークンを破棄して強制的にログイン画面へ遷移させる。
 *
 * @param input - fetchの第一引数(URLまたはRequest)
 * @param init - fetchに渡す追加オプション(headersはAuthorization/Content-Typeとマージされる)
 * @throws レスポンスが401の場合(リダイレクト後に例外を投げて以降の処理を止める)
 */
export async function authFetch(
  input: RequestInfo,
  init: RequestInit = {}
) {
  const token = localStorage.getItem("token");

  const headers = {
    ...(init.headers || {}),
    Authorization: token ? `Bearer ${token}` : "",
    "Content-Type": "application/json",
  };

  const res = await fetch(input, {
    ...init,
    headers,
  });

  //401 = 強制ログアウト
  if (res.status === 401) {
    console.warn("[authFetch] 401 Unauthorized → logout");

    localStorage.removeItem("token");

    // useRouter が使えないので直リダイレクト
    window.location.href = "/login";
    throw new Error("Unauthorized");
  }

  return res;
}
