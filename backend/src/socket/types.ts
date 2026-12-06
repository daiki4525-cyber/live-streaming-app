/**
 * @fileoverview Socket.IOのイベントとソケットデータの型定義(クライアント⇔サーバー)。
 */

import type { Socket } from "socket.io";

/**
 * 各Socket接続ごとにひも付くカスタムデータ。
 * 認証ミドルウェア(socket/index.ts)でuserIdが設定され、
 * 以降の各種ハンドラ(sfuHandler.ts)でstreamId等が書き込まれる。
 */
export interface SocketData {
  userId: number;
  streamId?: number;
  streamKey?: string;
  viewerStreamId?: number; // ← 追加

}
/** クライアント→サーバー方向のSocket.IOイベント定義(SFU関連 + 視聴カウント関連) */
export interface ClientToServerEvents {
  "sfu:getCapabilities": (cb: (caps: unknown) => void) => void;
  "sfu:createTransport": (cb: (params: unknown) => void) => void;
  "sfu:connectTransport": (data: { transportId: string; dtlsParameters: unknown }) => void;
  "stream:joinRoom": (data: { streamId: number }, ack?: (data: { streamId: number; count: number }) => void ) => void;  "sfu:produce": (
    data: { kind: string; rtpParameters: unknown; streamKey: string },
    cb: (res: { producerId?: string; error?: string }) => void
  ) => void;
  "sfu:consume": (
    data: { producerId: string; rtpCapabilities: unknown; streamId: number },
    cb: (res: unknown) => void
  ) => void;
  "sfu:getProducers": (data: { streamId: number }, cb: (ids: string[]) => void) => void;
}

/** サーバー→クライアント方向のSocket.IOイベント定義 */
export interface ServerToClientEvents {
  "sfu:newProducer": (data: { producerId: string; streamId: number }) => void;
  "sfu:producerClosed": (data: { producerId: string; streamId: number }) => void;
  "stream:viewerCount": (data: { streamId: number; count: number }) => void;
}

/** 認証済み(socket.data.userIdが設定済み)であることを表すSocket型 */
export type AuthenticatedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;