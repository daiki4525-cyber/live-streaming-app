import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: false, // ✅ StrictModeを無効
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://127.0.0.1:3001/api/:path*",
      },
      {
        source: "/auth/:path*",
        destination: "http://127.0.0.1:3001/auth/:path*",
      },
      {
        source: "/users/:path*",
        destination: "http://127.0.0.1:3001/users/:path*",
      },
      {
        source: "/uploads/:path*",
        destination: "http://127.0.0.1:3001/uploads/:path*",
      },
    ];
  },
};

export default nextConfig;