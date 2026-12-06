//C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\src\hooks\useProducer.ts
"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import * as mediasoupClient from "mediasoup-client";

type ProducerState = "idle" | "connecting" | "live" | "error" | "ended";

interface UseProducerOptions {
  streamId: number;
  streamKey: string;
}

interface UseProducerReturn {
  state: ProducerState;
  localStream: MediaStream | null;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * カメラ・マイクを取得し、mediasoup経由でSFUにvideo/audioを配信(produce)するフック。
 *
 * カメラ/マイク取得 → Socket.io接続 → mediasoup Device初期化 → SendTransport作成
 * → video/audioトラックのproduce、という流れで配信を開始する。
 * stop()を呼ぶとサーバーに配信終了を通知し、確保していたリソースを全て解放する。
 *
 * @param streamId - 配信対象のID(stop時のAPI呼び出しに使用)
 * @param streamKey - SFU側でproducerを識別するための配信キー
 */

export function useProducer({ streamId, streamKey }: UseProducerOptions): UseProducerReturn {
  const [state, setState] = useState<ProducerState>("idle");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const deviceRef = useRef<mediasoupClient.Device | null>(null);
  const transportRef = useRef<mediasoupClient.types.Transport | null>(null);
  const producersRef = useRef<mediasoupClient.types.Producer[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);
  // start()の多重実行を防ぐためのフラグ(StrictModeの二重effect等でも安全にするため)
  const startedRef = useRef(false);

  /**
   * producer・transport・socket・カメラ/マイクトラックなど、
   * 配信に使ったリソースをすべて解放する。エラー時・停止時・アンマウント時に呼ばれる。
   */
  const cleanup = useCallback(() => {
    console.log("[useProducer] cleanup呼び出し"); 
    startedRef.current = false; 
    producersRef.current.forEach((p) => p.close());
    producersRef.current = [];
    transportRef.current?.close();
    transportRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    socketRef.current?.disconnect();
    socketRef.current = null;
  }, []);

  // アンマウント時に必ずリソースを解放する
  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  /**
   * 配信を開始する。
   * カメラ/マイク取得からSFUへのproduceまでを一通り実行し、
   * 成功すればstateを"live"に、失敗すれば"error"にしてcleanupする。
   */
  const start = useCallback(async () => {
    if (startedRef.current) return;
    startedRef.current = true; // 多重起動防止

    console.log("[useProducer] start呼び出し");
    setState("connecting");
    setError(null);

    try {
      // カメラ・マイク取得
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      console.log("[useProducer] カメラ取得成功");
      localStreamRef.current = stream;
      setLocalStream(stream);
      console.log("[useProducer] setLocalStream呼び出し", stream); 

      // Socket.io接続
      const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3001", {
        withCredentials: true,
        transports: ["websocket"],
        reconnection: false,
      });
      console.log("[useProducer] socket作成");
      socketRef.current = socket;

      await new Promise<void>((resolve, reject) => {
        socket.once("connect", () => {
          console.log("[useProducer] socket接続成功");
          resolve();
        });
        socket.once("connect_error", (err) => reject(new Error(err.message)));
      });

      // mediasoup Deviceをサーバーのrouter capabilitiesでロード
      const rtpCapabilities = await new Promise<mediasoupClient.types.RtpCapabilities>(
        (resolve, reject) => {
          socket.emit("sfu:getCapabilities", (caps: unknown) => {
            console.log("[useProducer] rtpCapabilities取得:", caps ? "成功" : "失敗");
            if (!caps) return reject(new Error("Failed to get capabilities"));
            resolve(caps as mediasoupClient.types.RtpCapabilities);
          });
        }
      );

      const device = new mediasoupClient.Device();
      await device.load({ routerRtpCapabilities: rtpCapabilities });
      console.log("[useProducer] device初期化成功");
      deviceRef.current = device;

      // 送信専用のSendTransportをサーバーと合わせて作成
      const transportParams = await new Promise<any>((resolve, reject) => {
        socket.emit("sfu:createTransport", (params: unknown) => {
          console.log("[useProducer] transport作成:", params ? "成功" : "失敗");
          if (!params) return reject(new Error("Failed to create transport"));
          resolve(params);
        });
      });

      const transport = device.createSendTransport(transportParams);
      transportRef.current = transport;

      // DTLSハンドシェイク完了をサーバーに通知
      transport.on("connect", ({ dtlsParameters }, callback) => {
        socket.emit("sfu:connectTransport", { transportId: transport.id, dtlsParameters });
        callback();
      });

      // transport.produce()実行時、実際にサーバー側producerを作らせてIDを受け取る
      transport.on("produce", ({ kind, rtpParameters }, callback, errback) => {
        socket.emit(
          "sfu:produce",
          { kind, rtpParameters, streamKey },
          (res: { producerId?: string; error?: string }) => {
            console.log("[useProducer] produce結果:", res);
            if (res.error) return errback(new Error(res.error));
            callback({ id: res.producerId! });
          }
        );
      });

      // video・audioトラックをそれぞれproduce
      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];

      if (videoTrack) {
        console.log("[useProducer] video produce開始");
        const videoProducer = await transport.produce({ track: videoTrack });
        producersRef.current.push(videoProducer);
        console.log("[useProducer] video produce成功");
      }

      if (audioTrack) {
        console.log("[useProducer] audio produce開始");
        const audioProducer = await transport.produce({ track: audioTrack });
        producersRef.current.push(audioProducer);
        console.log("[useProducer] audio produce成功");
      }

      console.log("[useProducer] 配信開始成功");
      setState("live");
    } catch (err: any) {
      console.error("[useProducer] error:", err);
      setError(err.message ?? "配信の開始に失敗しました");
      setState("error");
      cleanup();
    }
  }, [streamKey, cleanup]);


  /**
   * 配信を終了する。
   * サーバーに配信終了を通知(失敗してもcleanupは必ず実行する)したうえで、
   * ローカルのリソースを解放しstateを"ended"にする。
   */
  const stop = useCallback(async () => {
    try {
      await fetch(`/api/streams/${streamId}/end`, {
        method: "POST",
        credentials: "include",
      });
    } catch (err) {
      console.error("[useProducer] stop error:", err);
    } finally {
      cleanup();
      setState("ended");
    }
  }, [streamId, cleanup]);

  return { state, localStream, error, start, stop };
}