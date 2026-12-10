import type { NextConfig } from "next";

// On Vercel, /api/* is routed to the Python API service before it reaches Next.js
// (see deploy/vercel/vercel.json). Locally, Next.js proxies /api/* to the API on API_URL.
const API_URL = process.env.API_URL ?? (process.env.VERCEL ? null : "http://127.0.0.1:8000");

const nextConfig: NextConfig = {
  agentRules: false,
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async rewrites() {
    return API_URL ? [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }] : [];
  },
};

export default nextConfig;
