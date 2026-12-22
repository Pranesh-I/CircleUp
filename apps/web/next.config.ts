import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // The app is self-contained; do not let Next look for a workspace root above it.
  turbopack: { root: path.resolve(import.meta.dirname) },
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
