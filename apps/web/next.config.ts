import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@demonian/clone-core", "@demonian/templates"],
};

export default nextConfig;
