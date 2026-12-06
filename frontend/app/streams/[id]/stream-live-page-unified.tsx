"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAuthGuard } from "@/src/hooks/useAuthGuard";
import { useProducer } from "@/src/hooks/useProducer";
import { VideoPlayer } from "@/components/VideoPlayer";
import { ChatPanel } from "@/components/ChatPanel";
import { ViewerStats } from "@/components/ViewerStats";
import {
  Mic, MicOff, Video, VideoOff,
  Radio, StopCircle, Loader2, AlertCircle,
} from "lucide-react";

export default function StreamLivePage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading } = useAuthGuard();

  const streamKey = searchParams.get("streamKey") ?? "";

  const [stream, setStream] = useState<any>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(57);
  const [fetchError, setFetchError] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  // ヘッダー高さ計測
  useEffect(() => {
    if (headerRef.current) setHeaderHeight(headerRef.current.offsetHeight);
  }, []);

  // stream情報取得
  useEffect(() => {
    if (loading || !user || !id) return;

    async function fetchStream() {
      try {
        const res = await fetch(`/api/streams/${id}`, { credentials: "include" });
        if (!res.ok) { setFetchError(true); return; }
        const data = await res.json();
        setStream(data);
        setViewerCount(data.viewerCount ?? 0);
      } catch (err) {
        console.error("[StreamLivePage] fetch error:", err);
        setFetchError(true);
      }
    }

    fetchStream();
  }, [id, user, loading]);

  // 視聴者数ダミー更新（INTERNAL配信でisLive=1のとき）
  useEffect(() => {
    if (!stream || stream.isLive !== 1 || stream.source !== "INTERNAL") return;
    const interval = setInterval(() => {
      setViewerCount((prev) => Math.max(0, prev + Math.floor(Math.random() * 6) - 3));
    }, 3000);
    return () => clearInterval(interval);
  }, [stream?.isLive, stream?.source]);

  // 自分が配信者かどうか
  const isOwner = !!stream && !!user && stream.userId === user.id;
  const isInternal = stream?.source === "INTERNAL";

  // ローディング
  if (loading || !stream) {
    return (
      <div className="h-dvh bg-black text-white flex items-center justify-center">
        {fetchError ? (
          <div className="text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
            <p className="text-gray-400 text-sm">配信情報の取得に失敗しました</p>
            <button
              onClick={() => router.back()}
              className="px-4 py-2 bg-gray-800 rounded-xl text-sm hover:bg-gray-700 transition"
            >
              戻る
            </button>
          </div>
        ) : (
          <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
        )}
      </div>
    );
  }

  // 配信者モード（INTERNAL かつ自分が配信者）
  if (isInternal && isOwner) {
    return <BroadcasterView stream={stream} streamKey={streamKey} onEnd={() => router.replace("/")} />;
  }

  // 視聴者モード（YouTube or INTERNAL視聴）
  return (
    <div className="h-dvh bg-black text-white flex flex-col overflow-hidden">
      <header ref={headerRef} className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex-shrink-0">
        <div className="max-w-screen-2xl mx-auto flex items-center justify-between">
          <button
            onClick={() => router.push(`/streams/${id}`)}
            className="text-gray-400 hover:text-white text-sm transition"
          >
            ← 詳細に戻る
          </button>
          <ViewerStats viewerCount={viewerCount} isLive={stream.isLive === 1} />
        </div>
      </header>

      <div className="flex-1 w-full overflow-hidden">
        <div className="flex flex-col lg:flex-row h-full w-full">
          <div className="relative z-20 lg:flex-shrink-0">
            <div
              className="hidden lg:block"
              style={{
                height: `calc(100vh - ${headerHeight}px)`,
                width: `calc((100vh - ${headerHeight}px) * 16 / 9)`,
              }}
            >
              <VideoPlayer videoId={stream.id} isLive={stream.isLive === 1} />
            </div>
            <div className="lg:hidden w-full aspect-video">
              <VideoPlayer videoId={stream.id} isLive={stream.isLive === 1} />
            </div>
          </div>

          <div className="hidden lg:flex flex-1 flex-col bg-black border-l border-gray-800 overflow-hidden relative z-10">
            <ChatPanel videoId={stream.id} />
          </div>
          <div className="flex lg:hidden flex-1 flex-col bg-black border-t border-gray-800 overflow-hidden relative z-10">
            <ChatPanel videoId={stream.id} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 配信者ビュー（INTERNAL配信者専用）
// ============================================================
function BroadcasterView({
  stream,
  streamKey,
  onEnd,
}: {
  stream: any;
  streamKey: string;
  onEnd: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [showStopConfirm, setShowStopConfirm] = useState(false);

  const { state, localStream, error, start, stop } = useProducer({
    streamId: stream.id,
    streamKey,
  });

  // マウント時に配信開始
  useEffect(() => {
    if (streamKey) start();
  }, []);

  // ローカル映像をvideoタグにセット
  useEffect(() => {
    if (videoRef.current && localStream) {
      videoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  // 経過時間カウント
  useEffect(() => {
    if (state !== "live") return;
    const interval = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(interval);
  }, [state]);

  const toggleMic = () => {
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !t.enabled; });
    setMicEnabled((v) => !v);
  };

  const toggleCam = () => {
    localStream?.getVideoTracks().forEach((t) => { t.enabled = !t.enabled; });
    setCamEnabled((v) => !v);
  };

  const formatElapsed = (sec: number) => {
    const h = Math.floor(sec / 3600).toString().padStart(2, "0");
    const m = Math.floor((sec % 3600) / 60).toString().padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  };

  const handleStop = async () => {
    await stop();
    onEnd();
  };

  if (state === "connecting") {
    return (
      <div className="h-dvh bg-black text-white flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-pink-400" />
        <p className="text-gray-400 text-sm">配信を準備しています...</p>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="h-dvh bg-black text-white flex flex-col items-center justify-center gap-4">
        <AlertCircle className="w-10 h-10 text-red-400" />
        <p className="text-white font-medium">配信の開始に失敗しました</p>
        <p className="text-gray-400 text-sm">{error}</p>
        <button
          onClick={onEnd}
          className="mt-4 px-6 py-2 bg-gray-800 rounded-xl text-sm hover:bg-gray-700 transition"
        >
          設定に戻る
        </button>
      </div>
    );
  }

  return (
    <div className="h-dvh bg-black text-white flex flex-col overflow-hidden">
      {/* ヘッダー */}
      <header className="flex-shrink-0 bg-gray-900 border-b border-gray-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {state === "live" && (
            <span className="flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-2.5 py-1 rounded-full">
              <Radio className="w-3 h-3" />
              LIVE
            </span>
          )}
          <span className="text-gray-300 text-sm font-mono">{formatElapsed(elapsed)}</span>
          <span className="text-gray-500 text-sm hidden sm:block">{stream.title}</span>
        </div>
        <button
          onClick={() => setShowStopConfirm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-xl transition"
        >
          <StopCircle className="w-4 h-4" />
          配信を終了
        </button>
      </header>

      {/* 映像エリア */}
      <div className="flex-1 relative bg-black flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-contain transition-opacity ${camEnabled ? "opacity-100" : "opacity-0"}`}
        />
        {!camEnabled && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-24 h-24 rounded-full bg-gray-800 flex items-center justify-center">
              <VideoOff className="w-10 h-10 text-gray-500" />
            </div>
          </div>
        )}

        {/* マイク・カメラコントロール */}
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-4">
          <button
            onClick={toggleMic}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
              micEnabled ? "bg-gray-700 hover:bg-gray-600" : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </button>
          <button
            onClick={toggleCam}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
              camEnabled ? "bg-gray-700 hover:bg-gray-600" : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* 終了確認モーダル */}
      {showStopConfirm && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-8 w-full max-w-sm text-center space-y-4">
            <StopCircle className="w-12 h-12 text-red-400 mx-auto" />
            <h2 className="text-xl font-semibold">配信を終了しますか？</h2>
            <p className="text-gray-400 text-sm">終了すると視聴者が切断されます</p>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowStopConfirm(false)}
                className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 rounded-xl text-sm transition"
              >
                キャンセル
              </button>
              <button
                onClick={handleStop}
                className="flex-1 py-3 bg-red-600 hover:bg-red-700 rounded-xl text-sm font-medium transition"
              >
                終了する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
