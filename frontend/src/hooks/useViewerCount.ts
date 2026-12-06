// C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\src\hooks\useViewerCount.ts
"use client";

import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

interface UseViewerCountOptions {
  streamId?: number;
  enabled?: boolean;
  countAsViewer?: boolean; // trueなら実際の視聴者数としてカウントされる
}

interface UseViewerCountReturn {
  viewerCount: number;
}


/**
 * 指定した配信のリアルタイム視聴者数をSocket.io経由で購読するフック。
 *
 * 接続時にルームへ参加し初期カウントを取得したのち、
 * サーバーからの"stream:viewerCount"イベントで数値を随時更新する。
 *
 * @param streamId - 視聴者数を取得する配信ID(未指定の場合は接続しない)
 * @param enabled - falseの場合は接続処理を行わずviewerCountを0にする
 * @param countAsViewer - trueの場合、自分自身も視聴者数としてカウントされる(配信者側の閲覧などではfalseにする想定)
 */
export function useViewerCount({
  streamId,
  enabled = true,
  countAsViewer = true,
}: UseViewerCountOptions): UseViewerCountReturn {
  const [viewerCount, setViewerCount] = useState(0);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!enabled || !streamId) {
      setViewerCount(0);
      return;
    }

    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3001", {
      withCredentials: true,
      transports: ["websocket"],
    });
    socketRef.current = socket;


    // 接続確立後、対象配信のルームに参加し初期の視聴者数を取得する
    socket.on("connect", () => {
      socket.emit(
        "stream:joinRoom",
        { streamId, countAsViewer },
        (ack: { streamId: number; count: number }) => {
          // 別streamIdへ切り替わった後に届いたackは無視する
          if (ack && Number(ack.streamId) === Number(streamId)) {
            setViewerCount(ack.count);
          }
        }
      );
    });

    socket.on("connect_error", (err) => {
      console.error("[useViewerCount] connect_error:", err.message);
    });

    // 視聴者数が変動するたびにサーバーから届くイベント
    socket.on("stream:viewerCount", (data: { streamId: number; count: number }) => {
      if (Number(data.streamId) === Number(streamId)) {
        setViewerCount(data.count);
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [streamId, enabled, countAsViewer]);

  return { viewerCount };
}