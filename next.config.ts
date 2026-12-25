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
  // The PDF receipt route reads the fonts and pdfkit data files at run time; keep them in the function bundle.
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: {
    "/api/receipts/[paymentId]/pdf": ["./src/lib/fonts/**", "./node_modules/pdfkit/js/data/**"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
      allowedOrigins: PREVIEW_ORIGINS,
    },
  },
};

export default nextConfig;
