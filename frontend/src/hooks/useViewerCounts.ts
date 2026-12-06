//C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\src\hooks\useViewerCounts.ts
"use client";

import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

interface UseViewerCountsOptions {
  streamIds: number[];
  enabled?: boolean;
}

interface UseViewerCountsReturn {
  counts: Record<number, number>;
}


/**
 * 複数配信の視聴者数をまとめてSocket.io経由で購読するフック(一覧画面向け)。
 *
 * 単一配信を扱う useViewerCount とは異なり、streamIdごとの視聴者数を
 * Record<streamId, count>の形でまとめて返す。自分自身は視聴者数として
 * カウントしない(countAsViewer: false)点が useViewerCount との違い。
 *
 * @param streamIds - 視聴者数を取得したい配信IDの配列
 * @param enabled - falseの場合は接続処理を行わない
 */
export function useViewerCounts({
  streamIds,
  enabled = true,
}: UseViewerCountsOptions): UseViewerCountsReturn {
  const [counts, setCounts] = useState<Record<number, number>>({});
  const socketRef = useRef<Socket | null>(null);

  // 配列の中身が同じでも参照が変わるとeffectが再実行されてしまうため、
  // 文字列化した値をdeps代わりに使い不要な再接続を防ぐ
  const idsKey = streamIds.join(",");

  useEffect(() => {
    if (!enabled || streamIds.length === 0) return;

    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3001", {
      withCredentials: true,
      transports: ["websocket"],
    });
    socketRef.current = socket;


    // 接続確立後、対象の全streamIdのルームに参加し初期の視聴者数を取得する
    socket.on("connect", () => {
      streamIds.forEach((streamId) => {
        socket.emit(
          "stream:joinRoom",
          { streamId, countAsViewer: false },
          (ack: { streamId: number; count: number }) => {
            if (ack) {
              setCounts((prev) => ({ ...prev, [Number(ack.streamId)]: ack.count }));
            }
          }
        );
      });
    });

    // いずれかの配信で視聴者数が変動するたびにサーバーから届くイベント
    socket.on("stream:viewerCount", (data: { streamId: number; count: number }) => {
      setCounts((prev) => ({ ...prev, [Number(data.streamId)]: data.count }));
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [idsKey, enabled]);

  return { counts };
}