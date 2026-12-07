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
  // Native or gRPC packages must stay as Node requires, not be bundled. The Teams adapter is
  // bundled on purpose: its jwks-rsa dependency require()s the ESM-only jose, which fails at runtime.
  serverExternalPackages: [
    "@duckdb/node-api",
    "@duckdb/node-bindings",
    "@temporalio/client",
    "@chat-adapter/state-pg",
    "postgres",
  ],
  // DuckDB's native addon loads libduckdb.so from its own folder at runtime; file tracing
  // only follows the .node file, so ship the whole platform package with every route.
  outputFileTracingIncludes: {
    "/**": ["../../node_modules/.pnpm/@duckdb+node-bindings-linux-x64@*/node_modules/@duckdb/node-bindings-linux-x64/**"],
    // Patrol's reviewed default rules, read at runtime by the Rules page.
    "/api/patrol/**": ["../../packages/core/rules/*.yaml"],
  },
};

export default nextConfig;
