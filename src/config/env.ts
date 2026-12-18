import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { DEFAULT_TIMEZONE, MOODLE_PATH, ZAJUNA_ORIGIN } from "./constants.ts";
import { AppError } from "../utils/errors.ts";

const schema = z.object({
  SENA_PROFILE: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "solo minúsculas, números, guion y guion bajo (máximo 40)")
    .default("default"),
  SENA_DATA_DIR: z.string().min(1).optional(),
  SENA_TIMEZONE: z.string().default(DEFAULT_TIMEZONE).refine((tz) => {
    try {
      new Intl.DateTimeFormat("es-CO", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "zona horaria IANA no válida"),
  SENA_CACHE_TTL_MINUTES: z.coerce.number().int().min(1).max(10_080).default(30),
  SENA_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  SENA_MIN_REQUEST_INTERVAL_MS: z.coerce.number().int().min(100).max(10_000).default(350),
  SENA_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(30_000),
  SENA_LOGIN_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(30).default(10),
  SENA_RETENTION_DAYS: z.coerce.number().int().min(1).max(3_650).default(365),
  SENA_BROWSER: z.string().min(1).default("auto"),
  SENA_KEY_STORE: z.enum(["auto", "keychain", "file"]).default("auto"),
  SENA_LOG_LEVEL: z.enum(["silent", "error", "warn", "info", "debug"]).default("info"),
});

export interface AppConfig {
  profile: string;
  dataDir: string;
  profileDir: string;
  timezone: string;
  cacheTtlMs: number;
  maxConcurrency: number;
  minRequestIntervalMs: number;
  requestTimeoutMs: number;
  loginTimeoutMs: number;
  retentionDays: number;
  browser: string;
  keyStore: "auto" | "keychain" | "file";
  logLevel: "silent" | "error" | "warn" | "info" | "debug";
  origin: string;
  baseUrl: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // Un cliente MCP puede enviar variables vacías; se tratan como ausentes.
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new AppError("CONFIG", `La configuración no es válida. ${detail}`);
  }
  const e = parsed.data;
  const dir = e.SENA_DATA_DIR ?? join(homedir(), ".sena-mcp");
  const dataDir = isAbsolute(dir) ? dir : resolve(dir);
  return {
    profile: e.SENA_PROFILE,
    dataDir,
    profileDir: join(dataDir, "profiles", e.SENA_PROFILE),
    timezone: e.SENA_TIMEZONE,
    cacheTtlMs: e.SENA_CACHE_TTL_MINUTES * 60_000,
    maxConcurrency: e.SENA_MAX_CONCURRENCY,
    minRequestIntervalMs: e.SENA_MIN_REQUEST_INTERVAL_MS,
    requestTimeoutMs: e.SENA_REQUEST_TIMEOUT_MS,
    loginTimeoutMs: e.SENA_LOGIN_TIMEOUT_MINUTES * 60_000,
    retentionDays: e.SENA_RETENTION_DAYS,
    browser: e.SENA_BROWSER,
    keyStore: e.SENA_KEY_STORE,
    logLevel: e.SENA_LOG_LEVEL,
    origin: ZAJUNA_ORIGIN,
    baseUrl: ZAJUNA_ORIGIN + MOODLE_PATH,
  };
}
