"use client";

import { useEffect, useRef } from "react";
import { useConsumer } from "@/src/hooks/useConsumer";

interface VideoPlayerProps {
  videoId?: string;
  isLive: boolean;
  source?: "YOUTUBE" | "INTERNAL";
}

export function VideoPlayer({ videoId, isLive, source = "YOUTUBE" }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const { remoteStream } = useConsumer({
    streamId: source === "INTERNAL" ? Number(videoId) : 0,
    enabled: source === "INTERNAL",
  });

  useEffect(() => {
    if (source !== "INTERNAL" || !videoRef.current || !remoteStream) return;
    videoRef.current.srcObject = remoteStream;
  }, [remoteStream, source]);

  return (
    <div className="relative bg-black w-full h-full">
      {source === "YOUTUBE" ? (
        videoId ? (
          <iframe
            src={`https://www.youtube.com/embed/${videoId}?autoplay=1&mute=0`}
            title="配信映像"
            className="absolute inset-0 w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
            映像を読み込めませんでした
          </div>
        )
      ) : (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-contain"
        />
      )}

      {isLive && (
        <div className="absolute top-4 left-4 z-10 pointer-events-none">
          <div className="flex items-center gap-2 bg-red-600 px-3 py-1 rounded">
            <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
            <span className="text-sm">ライブ</span>
          </div>
        </div>
      )}
    </div>
  );
}