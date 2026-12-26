import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build standalone hanya untuk paket aplikasi Windows lokal.
  ...(process.env.BUILD_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
};

export default nextConfig;
