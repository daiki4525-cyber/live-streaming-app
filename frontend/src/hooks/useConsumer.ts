//C:\Users\User\Desktop\portfolio\live-streaming-app\frontend\src\hooks\useConsumer.ts
"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import * as mediasoupClient from "mediasoup-client";

interface UseConsumerOptions {
  streamId: number;
  enabled?: boolean; 
}

interface UseConsumerReturn {
  remoteStream: MediaStream | null;
  error: string | null;
}

/**
 * 指定したstreamIdの配信をmediasoup経由で購読(consume)し、
 * 受信した映像・音声トラックをMediaStreamとして返すフック。
 *
 * サーバーとSocket.io接続 → mediasoup Deviceの初期化 → RecvTransport作成
 * → 既存producerの購読 → 新規producer追加の監視、という流れで処理する。
 *
 * @param streamId - 購読対象の配信ID
 * @param enabled - falseの場合は接続処理自体を行わない(デフォルトtrue)
 */
export function useConsumer({ streamId, enabled = true }: UseConsumerOptions): UseConsumerReturn {
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null); 
  const [error, setError] = useState<string | null>(null); 

  const socketRef = useRef<Socket | null>(null); 
  const deviceRef = useRef<mediasoupClient.Device | null>(null); 
  const transportRef = useRef<mediasoupClient.types.Transport | null>(null); 
  // 複数producerのトラックを蓄積していく実体。setRemoteStreamにはこのコピーを渡す。
  const mediaStreamRef = useRef<MediaStream>(new MediaStream()); 

  useEffect(() => {
    let cancelled = false;

    if (!enabled || !streamId) return;

    async function start() {
      try {
        //  Socket.io接続
        const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3001", {
          withCredentials: true,
          transports: ["websocket"],
          reconnection: false,
        });
        socketRef.current = socket;

        await new Promise<void>((resolve, reject) => {
          socket.once("connect", resolve);
          socket.once("connect_error", (err) => reject(new Error(err.message)));
        });

        if (cancelled) return;

        // mediasoup Deviceをサーバーのrouter capabilitiesでロード
        const rtpCapabilities = await new Promise<mediasoupClient.types.RtpCapabilities>(
          (resolve, reject) => {
            socket.emit("sfu:getCapabilities", (caps: unknown) => {
              if (!caps) return reject(new Error("Failed to get capabilities"));
              resolve(caps as mediasoupClient.types.RtpCapabilities);
            });
          }
        );

        const device = new mediasoupClient.Device();
        await device.load({ routerRtpCapabilities: rtpCapabilities });
        deviceRef.current = device;

        // 受信専用のRecvTransportをサーバーと合わせて作成
        const transportParams = await new Promise<any>((resolve, reject) => {
          socket.emit("sfu:createTransport", (params: unknown) => {
            if (!params) return reject(new Error("Failed to create transport"));
            resolve(params);
          });
        });

        const transport = device.createRecvTransport(transportParams);
        transportRef.current = transport;

        // DTLSハンドシェイク完了をサーバーに通知
        transport.on("connect", ({ dtlsParameters }, callback) => {
          socket.emit("sfu:connectTransport", { transportId: transport.id, dtlsParameters });
          callback();
        });

        // 配信中の既存producer一覧を取得し、それぞれをconsume
        const producerIds = await new Promise<string[]>((resolve) => {
          socket.emit("sfu:getProducers", { streamId }, (ids: string[]) => {
            resolve(ids);
          });
        });

        if (cancelled) return;

        for (const producerId of producerIds) {
          await consumeProducer(socket, device, transport, producerId, streamId);
        }

        // 配信開始後に追加されたproducerも自動でconsumeする
        socket.on("sfu:newProducer", async ({ producerId, streamId: sid }: { producerId: string; streamId: number }) => {
          if (sid !== streamId || cancelled) return;
          await consumeProducer(socket, device, transport, producerId, streamId);
        });

        if (!cancelled) setRemoteStream(mediaStreamRef.current);

      } catch (err: any) {
        if (!cancelled) {
          console.error("[useConsumer] error:", err);
          setError(err.message ?? "映像の受信に失敗しました");
        }
      }
    }


    /**
     * 指定producerに対応するconsumerを作成し、
     * 受信トラックをmediaStreamRefへ追加してstateを更新する。
     */
    async function consumeProducer(
      socket: Socket,
      device: mediasoupClient.Device,
      transport: mediasoupClient.types.Transport,
      producerId: string,
      streamId: number
    ) {
      const result = await new Promise<any>((resolve) => {
        socket.emit(
          "sfu:consume",
          { producerId, rtpCapabilities: device.rtpCapabilities, streamId },
          (res: unknown) => resolve(res)
        );
      });

      if (!result || result.error) return;

      const consumer = await transport.consume({
        id: result.consumerId,
        producerId,
        kind: result.kind,
        rtpParameters: result.rtpParameters,
      });

      mediaStreamRef.current.addTrack(consumer.track);
      // 新しいMediaStreamインスタンスを渡してReactの再レンダリングを確実に発火させる
      setRemoteStream(new MediaStream(mediaStreamRef.current.getTracks()));
    }

    start();

    return () => {
      cancelled = true;
      transportRef.current?.close();
      socketRef.current?.disconnect();
    };
  }, [streamId, enabled]);

  return { remoteStream, error };
}