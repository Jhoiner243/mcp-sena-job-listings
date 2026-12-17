import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore, type CoreOptions } from "../../src/app.ts";
import { loadConfig } from "../../src/config/env.ts";
import { silentLogger, type Logger } from "../../src/utils/logger.ts";
import type { FakeMoodle, FakeUser } from "./moodle.ts";

/** Jueves 17 de diciembre de 2026, 12:00 en Bogotá. */
export const NOW = new Date("2026-12-17T17:00:00.000Z");

export const sessionFor = (u: FakeUser) => ({
  cookies: [{ name: "MoodleSessionfake", value: u.session, path: "/zajuna/" }],
  userAgent: "Prueba/1.0",
  userId: String(u.id),
  createdAt: NOW.toISOString(),
  lastVerifiedAt: NOW.toISOString(),
});

export function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "sena-test-"));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function testCore(moodle: FakeMoodle, dataDir: string, options: CoreOptions & { profile?: string; user?: FakeUser; logger?: Logger } = {}) {
  const config = { ...loadConfig({ SENA_DATA_DIR: dataDir, SENA_PROFILE: options.profile ?? "default", SENA_KEY_STORE: "file" }), baseUrl: moodle.baseUrl, origin: new URL(moodle.baseUrl).origin, minRequestIntervalMs: 0, requestTimeoutMs: 2_000 };
  const core = await createCore(config, options.logger ?? silentLogger, { clock: () => NOW, ...options, http: { sleep: async () => {}, ...options.http } });
  if (options.user) core.sessions.save(sessionFor(options.user));
  return core;
}
