import type { NextConfig } from "next";

const PREVIEW_ORIGINS = [
  "*.freebuff.site",
  "*.agent37.app",
  "*.style.dev",
  "localhost:3000",
  "127.0.0.1:3000",
  "pv-db95df99bd1f-a37l-c3bf5bcd-949f-4b8b-9947-b30be0b0ff36.freebuff.site",
  "fsyj05birj-3000.agent37.app",
];

const nextConfig: NextConfig = {
  allowedDevOrigins: PREVIEW_ORIGINS,
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
      allowedOrigins: PREVIEW_ORIGINS,
    },
  },
};

export default nextConfig;
