import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Monorepo: trace server files from the repo root so core and native deps are bundled.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@bubblegum/core"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  // Native or gRPC packages must stay as Node requires, not be bundled.
  serverExternalPackages: [
    "@duckdb/node-api",
    "@duckdb/node-bindings",
    "@temporalio/client",
    "@chat-adapter/teams",
    "@chat-adapter/state-pg",
    "postgres",
  ],
};

export default nextConfig;
