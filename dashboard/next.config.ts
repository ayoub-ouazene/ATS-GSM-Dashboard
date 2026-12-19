import type { NextConfig } from "next";

const backend = process.env.SIGNAL_ATLAS_API_ORIGIN || "http://127.0.0.1:8050";
const hostedExport = process.env.SIGNAL_ATLAS_HOSTED_EXPORT === "1";

const nextConfig: NextConfig = {
  turbopack: { root: process.cwd() },
  allowedDevOrigins: ["127.0.0.1"],
  ...(hostedExport ? { output: "export" } : {
    async rewrites() {
      return [
        { source: "/api/:path*", destination: `${backend}/api/:path*` },
        { source: "/methodology", destination: `${backend}/methodology` },
        { source: "/run-guide", destination: `${backend}/run-guide` },
      ];
    },
  }),
};

export default nextConfig;
