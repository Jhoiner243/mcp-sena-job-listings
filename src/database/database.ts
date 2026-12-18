import { chmodSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { AccountBinding } from "../auth/auth-manager.ts";
import { ensurePrivateDir } from "../auth/credential-vault.ts";
import { AppError } from "../utils/errors.ts";
import { MIGRATIONS } from "./migrations.ts";

/** Una base por perfil: el aislamiento entre estudiantes es físico, no un filtro en las consultas. */
export class Database implements AccountBinding {
  readonly sql: DatabaseSync;

  constructor(path: string) {
    // Carga diferida: así el CLI alcanza a filtrar el aviso «SQLite is experimental» antes de que Node lo emita.
    const { DatabaseSync: Sqlite } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
    this.sql = new Sqlite(path);
    this.sql.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;");
    this.migrate();
  }

  static open(profileDir: string): Database {
    ensurePrivateDir(profileDir);
    const file = join(profileDir, "sena.db");
    const db = new Database(file);
    try {
      chmodSync(file, 0o600);
    } catch {
      // Windows: sin permisos POSIX.
    }
    return db;
  }

  private migrate(): void {
    this.transaction(() => {
      const { user_version } = this.sql.prepare("PRAGMA user_version").get() as { user_version: number };
      if (user_version > MIGRATIONS.length) {
        throw new AppError("STORAGE", "Los datos locales fueron creados por una versión más reciente de SENA MCP. Actualiza el programa.");
      }
      for (const migration of MIGRATIONS.slice(user_version)) this.sql.exec(migration);
      this.sql.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    });
  }

  transaction<T>(fn: () => T): T {
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.sql.exec("COMMIT");
      return result;
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
  }

  getMeta(key: string): string | null {
    return (this.sql.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.sql.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  getBoundUserId(): string | null {
    return this.getMeta("bound_user_id");
  }

  bindUserId(userId: string): void {
    this.setMeta("bound_user_id", userId);
  }

  audit(action: string, outcome: string): void {
    this.sql.prepare("INSERT INTO audit (at, action, outcome) VALUES (?, ?, ?)").run(new Date().toISOString(), action, outcome);
  }

  getJson<T>(key: string): T | null {
    const raw = this.getMeta(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  /** Borra todo lo académico y la vinculación con la cuenta. */
  purge(): void {
    this.transaction(() => {
      for (const t of ["submissions", "evidences", "activities", "courses", "changes", "sync_runs", "audit", "meta"]) {
        this.sql.exec(`DELETE FROM ${t}`);
      }
    });
    this.sql.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  applyRetention(days: number, now = new Date()): void {
    const limit = new Date(now.getTime() - days * 86_400_000).toISOString();
    this.transaction(() => {
      this.sql.prepare("DELETE FROM changes WHERE observed_at < ?").run(limit);
      this.sql.prepare("DELETE FROM sync_runs WHERE started_at < ?").run(limit);
      this.sql.prepare("DELETE FROM audit WHERE at < ?").run(limit);
      this.sql.prepare("DELETE FROM activities WHERE removed_at < ?").run(limit);
      this.sql.prepare("DELETE FROM courses WHERE removed_at < ?").run(limit);
    });
  }

  close(): void {
    this.sql.close();
  }
}
