/**
 * @fileoverview Socket.IOサーバーの初期化。接続時のJWT認証、mediasoupの起動、SFUイベントハンドラの登録を行う。
 */

import { Server } from "socket.io";
import type { Server as HttpServer } from "http";
import { verifyToken } from "../lib/jwt";
import { initMediasoup } from "../mediasoup/worker";
import { registerSfuHandlers } from "./sfuHandler";
import type { ClientToServerEvents, ServerToClientEvents, SocketData } from "./types";

/**
 * Socket.IOサーバーのインスタンス(initSocket 実行後に設定される)
 * @type {Server}
 */
export let io: Server;

/**
 * Socket.IOサーバーを初期化し、認証ミドルウェアの設定・mediasoupの初期化・
 * SFU用イベントハンドラの登録までを行う。サーバー起動時に一度だけ呼ぶ想定。
 *
 * 認証は接続時のミドルウェア(io.use)で行い、トークンは以下の優先順で取得する:
 * 1. handshake.auth.token
 * 2. Authorizationヘッダー(Bearer)
 * 3. Cookieのtoken
 * 取得できない、または検証に失敗した場合は接続自体を拒否(next(Error)呼び出し)する。
 * 検証成功時はsocket.data.userIdに払い出したuserIdを保存し、以降のハンドラで参照できるようにする。
 *
 * @param httpServer - Socket.IOを紐付ける既存のHTTPサーバー
 */
export async function initSocket(httpServer: HttpServer): Promise<void> {
  io = new Server(httpServer, {
    cors: {
      origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
      credentials: true,
  },
});

  io.use((socket, next) => {

    console.log("[socket] 接続試行 cookie:", socket.handshake.headers.cookie); // ← 追加

    // auth.token → Authorizationヘッダー → Cookie の順で取得
    const cookieHeader = socket.handshake.headers.cookie ?? "";
    const tokenFromCookie = cookieHeader
      .split(";")
      .find((c) => c.trim().startsWith("token="))
      ?.split("=")[1];

    const token =
      socket.handshake.auth?.token ??
      socket.handshake.headers?.authorization?.replace("Bearer ", "") ??
      tokenFromCookie; //  Cookie認証を追加

    console.log("[socket] token:", token ? "あり" : "なし"); 
    console.log("[socket] userId after verify:", token ? "検証中..." : "なし"); 

    if (!token) return next(new Error("authentication required"));

    const payload = verifyToken(token);
    if (!payload) return next(new Error("invalid token"));

    socket.data.userId = payload.userId;
    next();
  });

  await initMediasoup();
  registerSfuHandlers(io as any);
  console.log("Socket.IO + mediasoup ready");
}