import { z } from "zod";

/**
 * Zentrale, validierte Konfiguration. Die Anwendung startet nicht, wenn Pflichtwerte fehlen
 * oder ungültig sind. Geheimnisse (Passwörter, Client-Secrets) werden nie geloggt.
 */
const bool = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL fehlt"),
  APP_URL: z.string().url().default("http://localhost:5173"),
  /** Kommagetrennte Liste erlaubter Origins (CORS + CSRF-Prüfung). */
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  /** Erlaubte Einbettung, z. B. "https://contoso.sharepoint.com" für ein SharePoint-Embed. */
  FRAME_ANCESTORS: z
    .string()
    .default("'none'")
    .transform((v) => (v.replace(/'/g, "").trim() === "none" ? "'none'" : v)),
  /** Optional: Pfad zum gebauten Frontend (apps/web/dist) – dann liefert die API auch die SPA aus. */
  WEB_DIST_DIR: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  SESSION_COOKIE_NAME: z.string().default("s9_session"),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(120),
  COOKIE_SECURE: bool.default(false),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),

  LOCAL_AUTH_ENABLED: bool.default(true),

  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default("Studio 9 <studio9@localhost>"),
  MAIL_ENABLED: bool.default(true),

  JOBS_ENABLED: bool.default(true),
  JOB_INTERVAL_SECONDS: z.coerce.number().int().positive().default(30),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // ── Microsoft 365 (optional – nur setzen, wenn vom Tenant-Admin bereitgestellt) ──
  ENTRA_TENANT_ID: z.string().optional(),
  ENTRA_CLIENT_ID: z.string().optional(),
  ENTRA_CLIENT_SECRET: z.string().optional(),
  ENTRA_REDIRECT_URI: z.string().url().optional(),
  ENTRA_ROLE_MAP: z.string().optional(), // z. B. "Studio9.Admin=STUDIO_ADMIN,Studio9.SysAdmin=SYSTEM_ADMIN"
  GRAPH_CALENDAR_MAILBOX: z.string().optional(), // Ressourcenpostfach des Studios
  TEAMS_WEBHOOK_URL: z.string().url().optional(),
  SHAREPOINT_SITE_ID: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  // Leere Werte (z. B. "ENTRA_TENANT_ID=") gelten als nicht gesetzt
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Ungültige Konfiguration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production" && !env.COOKIE_SECURE) {
    throw new Error("In Produktion muss COOKIE_SECURE=true gesetzt sein.");
  }
  if (env.COOKIE_SAMESITE === "none" && !env.COOKIE_SECURE) {
    throw new Error("COOKIE_SAMESITE=none erfordert COOKIE_SECURE=true.");
  }
  return env;
}

export const env = load();
export const corsOrigins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
