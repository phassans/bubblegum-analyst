import { z } from "zod";

/**
 * All runtime configuration in one validated place. Parsed lazily so that
 * importing a module never crashes a build step that has no secrets.
 */
const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),

  /** Vercel Blob in production; local disk otherwise. */
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  LOCAL_DATA_DIR: z.string().default(".data"),

  /** Models are routed through the Vercel AI Gateway (AI_GATEWAY_API_KEY or Vercel OIDC). */
  CHAT_MODEL: z.string().default("anthropic/claude-sonnet-5.5"),
  FAST_MODEL: z.string().default("anthropic/claude-haiku-5.5"),

  TEMPORAL_ADDRESS: z.string().default("localhost:7233"),
  TEMPORAL_NAMESPACE: z.string().default("default"),
  TEMPORAL_API_KEY: z.string().optional(),
  TEMPORAL_TASK_QUEUE: z.string().default("analyst"),

  TEAMS_APP_ID: z.string().optional(),
  TEAMS_APP_PASSWORD: z.string().optional(),
  TEAMS_APP_TENANT_ID: z.string().optional(),

  /** Email delivery via Resend (https://resend.com). Unset = email option hidden. */
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("BubbleGum Analyst <onboarding@resend.dev>"),

  DEFAULT_TIMEZONE: z.string().default("America/Los_Angeles"),

  /** Automatic patrol: daily at PATROL_DAILY_CRON (DEFAULT_TIMEZONE) and shortly after new data is uploaded. */
  PATROL_AUTO: z.enum(["on", "off"]).default("on"),
  PATROL_DAILY_CRON: z.string().default("0 7 * * *"),
  APP_URL: z.string().default("http://localhost:3000"),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

export function env(): Env {
  cached ??= EnvSchema.parse(process.env);
  return cached;
}

export function isEmailConfigured(): boolean {
  return Boolean(env().RESEND_API_KEY);
}

export function isTeamsConfigured(): boolean {
  const e = env();
  return Boolean(e.TEAMS_APP_ID && e.TEAMS_APP_PASSWORD);
}
