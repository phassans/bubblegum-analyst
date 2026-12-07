import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
  // The Teams state adapter owns its chat_state_* tables: never diff, rename or drop them.
  // drizzle-kit does not filter sequences, so a push still proposes dropping chat_state_*_seq_seq;
  // Postgres refuses (the adapter's tables depend on them) after every other statement has run.
  tablesFilter: ["!chat_state_*"],
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://app:app@localhost:5433/analyst" },
});
