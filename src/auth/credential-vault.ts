import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppConfig } from "../config/env.ts";
import { AppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";

const SERVICE = "sena-mcp";

interface SecretsApi {
  get(o: { service: string; name: string }): Promise<string | null>;
  set(o: { service: string; name: string; value: string }): Promise<void>;
}

const decode = (v: string): Buffer => {
  const key = Buffer.from(v.trim(), "base64");
  if (key.length !== 32) throw new AppError("STORAGE", "La clave de cifrado local está dañada.");
  return key;
};

export interface VaultKey {
  key: Buffer;
  backend: "keychain" | "file";
}

/**
 * Guarda SOLO la clave que cifra los datos locales; nunca la contraseña de Zajuna.
 * Si ya existe un archivo de clave se respeta, para no dejar datos ilegibles al cambiar de backend.
 */
export async function loadVaultKey(config: AppConfig, logger: Logger): Promise<VaultKey> {
  ensurePrivateDir(config.profileDir);
  const file = join(config.profileDir, "key");
  const secrets = (globalThis as { Bun?: { secrets?: SecretsApi } }).Bun?.secrets;

  if (config.keyStore !== "keychain" && existsSync(file)) return { key: decode(readFileSync(file, "utf8")), backend: "file" };

  if (config.keyStore !== "file" && secrets) {
    // El directorio forma parte del nombre: dos instalaciones no comparten clave.
    const name = `${config.dataDir}#${config.profile}`;
    try {
      const existing = await secrets.get({ service: SERVICE, name });
      if (existing) return { key: decode(existing), backend: "keychain" };
      const key = randomBytes(32);
      await secrets.set({ service: SERVICE, name, value: key.toString("base64") });
      return { key, backend: "keychain" };
    } catch (e) {
      // Si ya hay datos cifrados, crear otra clave los volvería ilegibles: mejor fallar con claridad.
      if (config.keyStore === "keychain" || e instanceof AppError || existsSync(join(config.profileDir, "sena.db"))) {
        throw new AppError("STORAGE", "No se pudo acceder al llavero del sistema. Desbloquéalo e inténtalo de nuevo.", String(e));
      }
      logger.warn({ detail: String(e) }, "Llavero no disponible; la clave se guardará en un archivo con permisos restringidos");
    }
  } else if (config.keyStore === "keychain") {
    throw new AppError("CONFIG", "Este entorno no ofrece acceso al llavero del sistema. Usa SENA_KEY_STORE=file.");
  }

  // Con datos ya cifrados y sin su clave a la vista (p. ej. guardada en el llavero de Bun y ahora se abre con Node),
  // crear otra clave los volvería ilegibles.
  if (existsSync(join(config.profileDir, "sena.db"))) {
    throw new AppError("STORAGE", "Este perfil guardó su clave en el llavero del sistema, que este entorno no puede leer. Ábrelo con Bun o elige otro perfil con SENA_PROFILE.");
  }
  const key = randomBytes(32);
  writeFileSync(file, key.toString("base64"), { mode: 0o600, flag: "wx" });
  return { key, backend: "file" };
}

export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Windows no implementa permisos POSIX; allí protege el perfil de usuario del sistema.
  }
}
