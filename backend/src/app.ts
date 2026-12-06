/**
 * @fileoverview Expressアプリケーションの定義。
 * ミドルウェア(Cookie解析・JSON解析・CORS・静的ファイル配信)とAPIルートを登録する。
 * ※ 実際の起動は server.ts が行い、server.ts でも同じ設定を個別に行っている(このファイルはテスト等での利用を想定)。
 */

import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";

import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import streamsRouter from "./routes/streams";
import channelRoutes from "./routes/channels";

/**
 * Expressアプリケーション本体。
 * @type {import("express").Express}
 */
const app = express();

app.use(cookieParser());
app.use(express.json());
app.use(cors({
  origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
  credentials: true,
}));
app.use("/uploads", express.static("uploads"));

app.use("/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/streams", streamsRouter);
app.use("/api/channels", channelRoutes);

export default app;