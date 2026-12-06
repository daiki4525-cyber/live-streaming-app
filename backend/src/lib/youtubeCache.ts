/**
 * @fileoverview YouTube APIの結果を一時保存するTTL付きインメモリキャッシュと、キャッシュ期間の定数。
 */


/**
 * キャッシュの1エントリ
 * @template T
 * @property {T} data - 保存した値
 * @property {number} expiresAt - 有効期限(UNIXミリ秒)
 */
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

/**
 * YouTube Data APIのレスポンスをメモリ上にキャッシュするための
 * シンプルなTTL付きインメモリキャッシュ。
 *
 * APIクォータ消費を抑える目的で、getLiveFromChannel等から利用される。
 * プロセスを跨いだ永続化はされない(サーバー再起動でクリアされる)。
 */
class YouTubeCache {
  private store = new Map<string, CacheEntry<unknown>>();

  /**
   * 値を保存する。ttlMs経過後は自動的に無効(取得時にnull)扱いになる。
   * @template T
   * @param {string} key - キャッシュキー(例: "live_list:<channelId>")
   * @param {T} data - 保存する値
   * @param {number} ttlMs - 有効期間(ミリ秒)
   */
  set<T>(key: string, data: T, ttlMs: number): void {
    this.store.set(key, {
      data,
      expiresAt: Date.now() + ttlMs,
    });
  }

  /**
   * 値を取得する。存在しない、または期限切れの場合はnullを返す。
   * 期限切れの場合はエントリ自体もstoreから削除する。
   * @template T
   * @param {string} key - キャッシュキー
   * @returns {T | null} 保存した値。なければ null
   */
  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }

    return entry.data as T;
  }
  
  /** 指定キーのキャッシュを削除する */
  delete(key: string): void {
    this.store.delete(key);
  }

  /** キャッシュを全件削除する */
  clear(): void {
    this.store.clear();
  }
}

/**
 * アプリ全体で共有するキャッシュのインスタンス(シングルトン)
 */
export const youtubeCache = new YouTubeCache();

/**
 * キャッシュの有効期間(ミリ秒)。変更しやすいよう一か所にまとめている。
 * @property {number} LIVE_LIST - ライブ一覧: 3分
 * @property {number} VIDEO_DETAIL - 動画の詳細: 5分
 * @property {number} CHANNEL_INFO - チャンネル情報: 1時間
 * @property {number} LIVE_CHAT_ID - ライブチャットID: 30分
 */
export const TTL = {
  LIVE_LIST: 3 * 60 * 1000,      // 3分  ← ライブ一覧（頻繁に変わる）
  VIDEO_DETAIL: 5 * 60 * 1000,   // 5分  ← タイトル・サムネイル
  CHANNEL_INFO: 60 * 60 * 1000,  // 1時間 ← チャンネル名・アイコン
  LIVE_CHAT_ID: 30 * 60 * 1000,  // 30分 ← liveChatId（配信中は不変）
};