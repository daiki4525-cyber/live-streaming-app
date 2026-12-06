"use client";

import { useState, useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { io, Socket } from "socket.io-client";

interface ChatMessage {
  id: string;
  userId: number;
  userName: string;
  message: string;
  createdAt: string;
}

interface ChatPanelProps {
  videoId?: string;
  streamId?: number;
  source?: "YOUTUBE" | "INTERNAL";
}

export function ChatPanel({ videoId, streamId, source = "YOUTUBE" }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // INTERNAL：Socket.ioでチャット接続
  useEffect(() => {
    if (source !== "INTERNAL" || !streamId) return;

    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3001", {
      withCredentials: true,
      transports: ["websocket"],
    });
    socketRef.current = socket;

    socket.emit("chat:join", { streamId });

    socket.on("chat:message", (msg: ChatMessage) => {
      setMessages((prev) => [...prev, msg]);
    });

    // 過去メッセージ取得
    socket.on("chat:history", (history: ChatMessage[]) => {
      setMessages(history);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [source, streamId]);

  // 最新メッセージに自動スクロール
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = () => {
    if (!input.trim() || !socketRef.current) return;
    socketRef.current.emit("chat:send", { streamId, message: input.trim() });
    setInput("");
  };

  // YouTubeチャット
  if (source === "YOUTUBE") {
    return (
      <div className="h-full flex flex-col w-full">
        <div className="pl-4 pr-2 py-3 border-b border-gray-800 flex-shrink-0">
          <h2>ライブチャット</h2>
        </div>
        <div className="flex-1 overflow-hidden">
          {videoId ? (
            <iframe
              src={`https://www.youtube.com/live_chat?v=${videoId}&embed_domain=localhost`}
              title="ライブチャット"
              className="w-full h-full border-0"
              allow="autoplay"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-gray-600 text-sm">
              チャットを読み込めませんでした
            </div>
          )}
        </div>
      </div>
    );
  }

  // INTERNALチャット
  return (
    <div className="h-full flex flex-col w-full">
      <div className="pl-4 pr-2 py-3 border-b border-gray-800 flex-shrink-0">
        <h2 className="text-white text-sm font-medium">ライブチャット</h2>
      </div>

      {/* メッセージ一覧 */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
        {messages.length === 0 ? (
          <p className="text-gray-600 text-sm text-center mt-8">まだコメントはありません</p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="text-sm">
              <span className="text-pink-400 font-medium mr-2">{msg.userName}</span>
              <span className="text-gray-300">{msg.message}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* 入力欄 */}
      <div className="flex-shrink-0 border-t border-gray-800 px-3 py-2 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder="コメントを入力..."
          className="flex-1 bg-gray-800 text-white text-sm rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-pink-500"
          maxLength={200}
        />
        <button
          onClick={handleSend}
          disabled={!input.trim()}
          className="w-9 h-9 flex items-center justify-center bg-pink-600 hover:bg-pink-700 disabled:opacity-40 rounded-lg transition"
        >
          <Send className="w-4 h-4 text-white" />
        </button>
      </div>
    </div>
  );
}