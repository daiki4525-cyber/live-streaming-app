/**
 * @fileoverview SFU(mediasoup)と視聴者数カウントのSocket.IOイベントハンドラ。
 * - 映像用ルーム: stream:{streamId}(Producer/Consumerのやり取り)
 * - 視聴者数用ルーム: viewers:{streamId}(人数の集計と通知)
 */

import type { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents, SocketData, AuthenticatedSocket } from "./types";
import { getRouter } from "../mediasoup/worker";
import prisma from "../lib/prisma";

/**
 * 配信ごとのProducer一覧
 * @type {Map<number, Map<string, any>>} streamId → (producerId → Producer)
 */
const rooms = new Map<number, Map<string, any>>();
/**
 * 配信者のソケットID一覧
 * @type {Map<number, Set<string>>} streamId → socket.id の集合
 */
const ownerSockets = new Map<number, Set<string>>(); // streamId -> 配信者のsocket.id集合
/**
 * 視聴者数から除外するソケットID一覧(配信者・詳細ページの閲覧者)
 * @type {Map<number, Set<string>>} streamId → socket.id の集合
 */
const excludedFromCount = new Map<number, Set<string>>(); // streamId -> カウント除外対象のsocket.id集合（配信者・詳細ページ閲覧者など）

/**
 * streamIdに対応するproducer格納用roomを取得(無ければ作成)する
 * @param {number} streamId - 配信ID
 * @returns {Map<string, any>} producerId → Producer
 */
function getOrCreateRoom(streamId: number) {
  if (!rooms.has(streamId)) rooms.set(streamId, new Map());
  return rooms.get(streamId)!;
}

/**
 * 視聴カウント専用ルーム名を返す(映像用ルーム stream:${id} とは別にする)
 * @param {number} streamId - 配信ID
 * @returns {string} "viewers:{streamId}"
 */
function viewerRoomName(streamId: number) {
  return `viewers:${streamId}`;
}

/**
 * 指定streamIdの現在の視聴者数を算出する。
 * 視聴用ルームの参加者数から、除外対象(配信者・カウント対象外の閲覧者)を差し引いて返す。
 * @param {Server} io - Socket.IOサーバー
 * @param {number} streamId - 配信ID
 * @returns {number} 視聴者数
 */
function getViewerCount(io: Server, streamId: number): number {
  const room = io.sockets.adapter.rooms.get(viewerRoomName(streamId));
  if (!room) return 0;
  const excluded = excludedFromCount.get(streamId);
  if (!excluded || excluded.size === 0) return room.size;
  let count = 0;
  for (const socketId of room) {
    if (!excluded.has(socketId)) count++;
  }
  return count;
}

/**
 * 現在の視聴者数を計算し、視聴者数ルームの全員に stream:viewerCount で通知する。
 * @param {Server} io - Socket.IOサーバー
 * @param {number} streamId - 配信ID
 */
function updateViewerCount(io: Server, streamId: number) {
  const count = getViewerCount(io, streamId);
  console.log(`[updateViewerCount] streamId=${streamId} count=${count} → viewers:${streamId}へ配信`);
  io.to(viewerRoomName(streamId)).emit("stream:viewerCount", { streamId, count });
}

/**
 * WebRTCの送受信用トランスポートを作成する。
 * 公開IPは環境変数 ANNOUNCED_IP(未設定なら 127.0.0.1)。UDP/TCPの両方を有効にする。
 * @returns {Promise<import("mediasoup").types.WebRtcTransport>}
 */
async function createTransport() {
  return getRouter().createWebRtcTransport({
    listenIps: [{ ip: "0.0.0.0", announcedIp: process.env.ANNOUNCED_IP ?? "127.0.0.1" }],
    enableUdp: true,
    enableTcp: true,
  });
}

/**
 * 接続ごとにSFU・視聴者数のイベントハンドラを登録する。
 * @param {Server} io - 認証ミドルウェア設定済みのSocket.IOサーバー
 */
export function registerSfuHandlers(io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>): void {
  io.on("connection", (socket) => {
    const s = socket as AuthenticatedSocket;
    const { userId } = socket.data;

    // ------------------------------------------------------------
    // 視聴カウント専用: 専用ルームにjoinし、現在数をackで即返す
    // 配信者もルームにはjoinする（リアルタイム通知を受け取るため）が、
    // カウント計算からは ownerSockets を使って除外する
    // ------------------------------------------------------------
    /**
     * stream:joinRoom - 視聴者数ルームに参加し、現在の人数をackで返して全員に通知する。
     * 配信者本人と countAsViewer=false の接続は人数から除外する。
     */
    s.on("stream:joinRoom", async (
      { streamId: rawStreamId, countAsViewer = true }: { streamId: number; countAsViewer?: boolean },
      ack?: (data: { streamId: number; count: number }) => void
    ) => {
      const streamId = Number(rawStreamId);
      if (Number.isNaN(streamId)) {
        console.error(`[joinRoom] 不正なstreamId受信:`, rawStreamId);
        return;
      }

      const stream = await prisma.stream.findUnique({ where: { id: streamId } });
      const isOwner = String(stream?.userId) === String(userId);

      // ✅ 配信者、または countAsViewer=false（詳細ページ等）はカウント対象から除外
      const shouldExclude = isOwner || !countAsViewer;

      console.log(
        `[joinRoom] socket=${s.id} streamId=${streamId} isOwner=${isOwner} countAsViewer=${countAsViewer} shouldExclude=${shouldExclude}`
      );

      s.join(viewerRoomName(streamId));
      s.data.viewerStreamId = streamId;

      if (shouldExclude) {
        if (!excludedFromCount.has(streamId)) excludedFromCount.set(streamId, new Set());
        excludedFromCount.get(streamId)!.add(s.id);
      }

      const count = getViewerCount(io, streamId);
      const payload = { streamId, count };

      if (typeof ack === "function") ack(payload);
      io.to(viewerRoomName(streamId)).emit("stream:viewerCount", payload);
    });

    // ------------------------------------------------------------
    // 切断処理
    // ------------------------------------------------------------
    /**
     * disconnect - 切断時の後処理。
     * 視聴者数を再通知し、切断したのが配信者なら配信を終了(isLive=2)してProducerを閉じ、視聴者に sfu:producerClosed を通知する。
     */
    s.on("disconnect", async () => {
      console.log(`[sfuHandler] disconnect: userId=${userId}`);

      // 視聴カウント: このソケットが入っていたルームから減算して通知
      const viewerStreamId = s.data.viewerStreamId;
      if (viewerStreamId !== undefined) {
        // 配信者のsocket除外登録もクリーンアップ
        const excluded = excludedFromCount.get(viewerStreamId);
        if (excluded) {
          excluded.delete(s.id);
          if (excluded.size === 0) ownerSockets.delete(viewerStreamId);
        }
        // socket.io は disconnect イベント時点で自動的に全ルームから抜けているため、
        // ここでは「抜けた後」のカウントをそのままbroadcastすればよい
        updateViewerCount(io, viewerStreamId);
      }

      // 配信者の場合：配信中のstreamを終了
      const stream = await prisma.stream.findFirst({
        where: { userId, isLive: 1 },
      });
      if (!stream) return;

      await prisma.stream.update({
        where: { id: stream.id },
        data: { isLive: 2, endedAt: new Date(), streamKey: null },
      });

      // roomのproducerをクリーンアップ
      const room = rooms.get(stream.id);
      if (room) {
        room.forEach((producer) => producer.close());
        rooms.delete(stream.id);
      }

      io.to(`stream:${stream.id}`).emit("sfu:producerClosed", {
        producerId: "",
        streamId: stream.id,
      });
      console.log(`[sfuHandler] 配信終了: streamId=${stream.id}`);
    });

    /**
     * sfu:getCapabilities - Routerの対応コーデック(rtpCapabilities)を返す
     */
    s.on("sfu:getCapabilities", (cb) => {
      cb(getRouter().rtpCapabilities);
    });

    /**
     * sfu:createTransport - WebRTCトランスポートを作成して接続情報を返す。
     * 作成したトランスポートに対する connectTransport / produce / consume のハンドラもここで登録する。
     */
    s.on("sfu:createTransport", async (cb) => {
      const transport = await createTransport();
      cb({
        id: transport.id,
        iceParameters: transport.iceParameters,
        iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      });

      /**
       * sfu:connectTransport - DTLSパラメータを受け取り、トランスポートを接続する
       */
      s.on("sfu:connectTransport", async ({ transportId, dtlsParameters }) => {
        if (transport.id === transportId) {
          await transport.connect({ dtlsParameters: dtlsParameters as any });
        }
      });

      /**
       * sfu:produce - 配信者の映像・音声を受け付けてProducerを作成する。
       * ストリームキーが本人の配信中の配信と一致しない場合は { error: "invalid streamKey" } を返す。
       * 成功時は映像用ルームに sfu:newProducer を通知する。
       */
      s.on("sfu:produce", async ({ kind, rtpParameters, streamKey }, cb) => {
        const stream = await prisma.stream.findFirst({
          where: { streamKey, userId, isLive: 1 },
        });
        if (!stream) return cb({ error: "invalid streamKey" });
        const producer = await transport.produce({ kind: kind as any, rtpParameters: rtpParameters as any });
        const room = getOrCreateRoom(stream.id);
        room.set(producer.id, producer);
        s.data.streamId = stream.id;
        s.join(`stream:${stream.id}`); // 配信者もルームに入れる（映像用ルーム。視聴カウント用ルームとは別）

        io.to(`stream:${stream.id}`).emit("sfu:newProducer", {
          producerId: producer.id,
          streamId: stream.id,
        });
        cb({ producerId: producer.id });

        producer.on("transportclose", () => room.delete(producer.id));
      });

      // ------------------------------------------------------------
      // 映像の受信登録のみ。視聴カウントはここでは操作しない
      // （joinRoomで作った viewers:${streamId} ルームが唯一の真実）
      // ------------------------------------------------------------
      /**
       * sfu:consume - 視聴者がProducerの映像・音声を受信するConsumerを作成する。
       * 受信できないコーデックの場合は { error: "cannot consume" } を返す。視聴者数はここでは操作しない。
       */
      s.on("sfu:consume", async ({ producerId, rtpCapabilities, streamId: rawStreamId }, cb) => {
        const router = getRouter();
        const streamId = Number(rawStreamId);

        console.log(`[sfu:consume] socket=${socket.id} streamId=${streamId}(型:${typeof streamId})`);
        if (!router.canConsume({ producerId, rtpCapabilities: rtpCapabilities as any })) {
          return cb({ error: "cannot consume" });
        }
        const consumer = await transport.consume({
          producerId,
          rtpCapabilities: rtpCapabilities as any,
          paused: true,
        });
        cb({ consumerId: consumer.id, kind: consumer.kind, rtpParameters: consumer.rtpParameters });
        await consumer.resume();
        // ※ ここで viewers.add() や updateViewerCount() は呼ばない
        //    視聴カウントは stream:joinRoom / disconnect のみで管理する
      });
    });

    /**
     * sfu:getProducers - 指定配信のProducer ID一覧を返し、映像用ルームに参加させる
     */
    s.on("sfu:getProducers", ({ streamId }, cb) => {
      const room = rooms.get(streamId);
      cb(room ? [...room.keys()] : []);
      s.join(`stream:${streamId}`);
    });
  });
}