//C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\src\hooks\useStreams.ts
import { useEffect, useState } from "react";
import { getStreams, StreamData } from "@/lib/api";

/**
 * 配信一覧を取得し、ライブ中/開始予定に分類して返すフック。
 *
 * マウント時に一覧を取得したのち、バックエンドのキャッシュTTLに合わせて
 * 3分間隔でポーリングし続ける。
 */
export function useStreams() {
  const [streams, setStreams] = useState<StreamData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // 配信一覧を取得しstateへ反映する。ポーリングからも呼ばれる想定。
    async function fetchStreams() {
      try {
        setLoading(true);
        const data = await getStreams();
        if (!cancelled) setStreams(data);
      } catch (err) {
        if (!cancelled) setError("配信一覧の取得に失敗しました");
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchStreams();

    // 3分ごとに自動更新（バックエンドのキャッシュTTLに合わせる）
    const timer = setInterval(fetchStreams, 3 * 60 * 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // isLive: 1 = 配信中, 0 = 開始予定(未配信)
  const liveStreams = streams.filter((s) => s.isLive === 1);
  const upcomingStreams = streams.filter((s) => s.isLive === 0); 

  return { streams, liveStreams, upcomingStreams, loading, error };
}