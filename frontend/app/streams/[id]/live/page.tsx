"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAuthGuard } from "@/src/hooks/useAuthGuard";
import { useProducer } from "@/src/hooks/useProducer";
import { useViewerCount } from "@/src/hooks/useViewerCount";
import { VideoPlayer } from "@/components/VideoPlayer";
import { ChatPanel } from "@/components/ChatPanel";
import { ViewerStats } from "@/components/ViewerStats";
import { Mic, MicOff, Video, VideoOff, Radio, StopCircle, Loader2, AlertCircle } from "lucide-react";

export default function StreamLivePage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading } = useAuthGuard();

  const streamKey = searchParams.get("streamKey") ?? "";

  const [stream, setStream] = useState<any>(null);
  const [headerHeight, setHeaderHeight] = useState(57);
  const [fetchError, setFetchError] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (headerRef.current) setHeaderHeight(headerRef.current.offsetHeight);
  }, []);

  useEffect(() => {
    if (loading || !user || !id) return;

    async function fetchStream() {
      try {
        const res = await fetch(`/api/streams/${id}`, { credentials: "include" });
        if (!res.ok) { setFetchError(true); return; }
        const data = await res.json();
        setStream(data);
      } catch (err) {
        console.error("[StreamLivePage] fetch error:", err);
        setFetchError(true);
      }
    }

    fetchStream();
  }, [id, user, loading]);

  // INTERNAL配信のみ、専用ソケットでリアルタイムの接続数を取得する
  const { viewerCount } = useViewerCount({
    streamId: stream?.source === "INTERNAL" ? stream.id : undefined,
    enabled: !!stream && stream.source === "INTERNAL",
    countAsViewer: true, 
  });

  const isOwner = !!stream && !!user && stream.userId === user.id;
  const isInternal = stream?.source === "INTERNAL";
  console.log("[StreamLivePage] render viewerCount=", viewerCount, "isOwner=", isOwner, "isInternal=", isInternal);


  if (loading || !stream) {
    return (
      <div className="h-dvh bg-black text-white flex items-center justify-center">
        {fetchError ? (
          <div className="text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
            <p className="text-gray-400 text-sm">配信情報の取得に失敗しました</p>
            <button onClick={() => router.back()} className="px-4 py-2 bg-gray-800 rounded-xl text-sm hover:bg-gray-700 transition">
              戻る
            </button>
          </div>
        ) : (
          <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
        )}
      </div>
    );
  }

  // 配信者モード
  if (isInternal && isOwner) {
    return (
      <BroadcasterView
        stream={stream}
        streamKey={streamKey}
        viewerCount={viewerCount}
        onEnd={() => router.replace("/")}
        onInvalidKey={() => router.replace("/StreamSetup")}
      />
    );
  }

  // 視聴者モード
  return (
    <div className="h-dvh bg-black text-white flex flex-col overflow-hidden">
      <header ref={headerRef} className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex-shrink-0">
        <div className="max-w-screen-2xl mx-auto flex items-center justify-between">
          <button onClick={() => router.push(`/streams/${id}`)} className="text-gray-400 hover:text-white text-sm transition">
            ← 詳細に戻る
          </button>
          <ViewerStats viewerCount={viewerCount} isLive={stream.isLive === 1} />
        </div>
      </header>

      <div className="flex-1 w-full overflow-hidden">
        <div className="flex flex-col lg:flex-row h-full w-full">
          <div className="relative z-20 lg:flex-shrink-0">
            <div className="hidden lg:block" style={{ height: `calc(100vh - ${headerHeight}px)`, width: `calc((100vh - ${headerHeight}px) * 16 / 9)` }}>
              <VideoPlayer videoId={stream.id} isLive={stream.isLive === 1} source={stream.source} />
            </div>
            <div className="lg:hidden w-full aspect-video">
              <VideoPlayer videoId={stream.id} isLive={stream.isLive === 1} source={stream.source} />
            </div>
          </div>
          <div className="hidden lg:flex flex-1 flex-col bg-black border-l border-gray-800 overflow-hidden relative z-10">
            <ChatPanel videoId={stream.source === "YOUTUBE" ? stream.id : undefined} streamId={stream.source === "INTERNAL" ? stream.id : undefined} source={stream.source} />
          </div>
          <div className="flex lg:hidden flex-1 flex-col bg-black border-t border-gray-800 overflow-hidden relative z-10">
            <ChatPanel videoId={stream.source === "YOUTUBE" ? stream.id : undefined} streamId={stream.source === "INTERNAL" ? stream.id : undefined} source={stream.source} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 配信者ビュー（視聴者UIと統一）
// ============================================================
function BroadcasterView({
  stream,
  streamKey,
  viewerCount,
  onEnd,
  onInvalidKey,
}: {
  stream: any;
  streamKey: string;
  viewerCount: number;
  onEnd: () => void;
  onInvalidKey: () => void;
}) {
  // PC用・モバイル用でrefを分離（同一refを2つのvideo要素に渡すと
  // Reactが後にレンダーされた要素で上書きしてしまうため、片方にしか
  // srcObjectがセットされない不具合が発生する）
  const videoRefDesktop = useRef<HTMLVideoElement>(null);
  const videoRefMobile = useRef<HTMLVideoElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const controlBarRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(57);
  const [controlBarHeight, setControlBarHeight] = useState(64);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [showStopConfirm, setShowStopConfirm] = useState(false);

  const { state, localStream, error: producerError, start, stop } = useProducer({
    streamId: stream.id,
    streamKey,
  });

  useEffect(() => {
    if (!streamKey) { onInvalidKey(); return; }
    start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (headerRef.current) setHeaderHeight(headerRef.current.offsetHeight);
    if (controlBarRef.current) setControlBarHeight(controlBarRef.current.offsetHeight);
  }, []);

  // localStreamが取得できたら、PC用・モバイル用どちらのvideo要素にもセットする
  useEffect(() => {
    if (localStream) {
      if (videoRefDesktop.current) videoRefDesktop.current.srcObject = localStream;
      if (videoRefMobile.current) videoRefMobile.current.srcObject = localStream;
    }
  }, [localStream, state]);

  useEffect(() => {
    if (state !== "live") return;
    const interval = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(interval);
  }, [state]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      navigator.sendBeacon(`/api/streams/${stream.id}/end`);
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [stream.id]);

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
        <p className="text-gray-400 text-sm">{producerError}</p>
        <button onClick={onEnd} className="mt-4 px-6 py-2 bg-gray-800 rounded-xl text-sm hover:bg-gray-700 transition">
          設定に戻る
        </button>
      </div>
    );
  }

  return (
    <div className="h-dvh bg-black text-white flex flex-col overflow-hidden">

      {/* ヘッダー（視聴者と同じ構造） */}
      <header ref={headerRef} className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex-shrink-0">
        <div className="max-w-screen-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            {state === "live" && (
              <span className="flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-2.5 py-1 rounded-full">
                <Radio className="w-3 h-3" />
                LIVE
              </span>
            )}
            <span className="text-gray-300 text-sm font-mono">{formatElapsed(elapsed)}</span>
            <span className="text-gray-500 text-sm hidden sm:block truncate max-w-xs">{stream.title}</span>
          </div>
          <ViewerStats viewerCount={viewerCount} isLive={state === "live"} />
        </div>
      </header>

      {/* メインエリア（視聴者と同じ構造） */}
      <div className="flex-1 w-full overflow-hidden">
        <div className="flex flex-col lg:flex-row h-full w-full">

          {/* 映像エリア */}
          <div className="relative z-20 lg:flex-shrink-0">
            {/* PC用 */}
            <div
              className="hidden lg:block relative"
              style={{
                height: `calc(100vh - ${headerHeight}px - ${controlBarHeight}px)`,
                width: `calc((100vh - ${headerHeight}px - ${controlBarHeight}px) * 16 / 9)`,
              }}
            >
              <video
                ref={videoRefDesktop}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-contain bg-black transition-opacity ${camEnabled ? "opacity-100" : "opacity-0"}`}
              />
              {!camEnabled && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-24 h-24 rounded-full bg-gray-800 flex items-center justify-center">
                    <VideoOff className="w-10 h-10 text-gray-500" />
                  </div>
                </div>
              )}
            </div>

            {/* モバイル用 */}
            <div className="lg:hidden w-full aspect-video relative">
              <video
                ref={videoRefMobile}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-contain bg-black transition-opacity ${camEnabled ? "opacity-100" : "opacity-0"}`}
              />
              {!camEnabled && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-16 h-16 rounded-full bg-gray-800 flex items-center justify-center">
                    <VideoOff className="w-8 h-8 text-gray-500" />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* チャット（PC） */}
          <div className="hidden lg:flex flex-1 flex-col bg-black border-l border-gray-800 overflow-hidden relative z-10">
            <ChatPanel streamId={stream.id} source="INTERNAL" />
          </div>

          {/* チャット（モバイル） */}
          <div className="flex lg:hidden flex-1 flex-col bg-black border-t border-gray-800 overflow-hidden relative z-10">
            <ChatPanel streamId={stream.id} source="INTERNAL" />
          </div>
        </div>
      </div>

      {/* 配信者コントロールバー */}
      <div ref={controlBarRef} className="flex-shrink-0 bg-gray-900 border-t border-gray-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={toggleMic}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${micEnabled ? "bg-gray-700 hover:bg-gray-600 text-white" : "bg-red-600 hover:bg-red-700 text-white"}`}
          >
            {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{micEnabled ? "マイクON" : "マイクOFF"}</span>
          </button>
          <button
            onClick={toggleCam}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${camEnabled ? "bg-gray-700 hover:bg-gray-600 text-white" : "bg-red-600 hover:bg-red-700 text-white"}`}
          >
            {camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{camEnabled ? "カメラON" : "カメラOFF"}</span>
          </button>
        </div>
        <button
          onClick={() => setShowStopConfirm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition"
        >
          <StopCircle className="w-4 h-4" />
          配信を終了
        </button>
      </div>

      {/* 終了確認モーダル */}
      {showStopConfirm && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-8 w-full max-w-sm text-center space-y-4">
            <StopCircle className="w-12 h-12 text-red-400 mx-auto" />
            <h2 className="text-xl font-semibold">配信を終了しますか？</h2>
            <p className="text-gray-400 text-sm">終了すると視聴者が切断されます</p>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowStopConfirm(false)} className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 rounded-xl text-sm transition">
                キャンセル
              </button>
              <button onClick={handleStop} className="flex-1 py-3 bg-red-600 hover:bg-red-700 rounded-xl text-sm font-medium transition">
                終了する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}