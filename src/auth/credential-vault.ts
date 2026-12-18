import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppConfig } from "../config/env.ts";
import { AppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";

const SERVICE = "sena-mcp";

/** Llavero del sistema (macOS Keychain, Credential Manager de Windows, Secret Service en Linux). */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
}

interface BunSecrets {
  get(o: { service: string; name: string }): Promise<string | null>;
  set(o: { service: string; name: string; value: string }): Promise<void>;
}

/**
 * @napi-rs/keyring funciona igual en Node y en Bun y lee las mismas entradas que crea Bun.secrets
 * (comprobado en macOS), así un perfil se abre con cualquiera de los dos. Bun.secrets queda de respaldo
 * si el binario nativo no está disponible en la plataforma.
 */
export async function systemSecretStore(): Promise<SecretStore | null> {
  try {
    const { AsyncEntry } = await import("@napi-rs/keyring");
    return {
      get: (name) => new AsyncEntry(SERVICE, name).getPassword(),
      set: (name, value) => new AsyncEntry(SERVICE, name).setPassword(value),
    };
  } catch {
    const secrets = (globalThis as { Bun?: { secrets?: BunSecrets } }).Bun?.secrets;
    if (!secrets) return null;
    return { get: (name) => secrets.get({ service: SERVICE, name }), set: (name, value) => secrets.set({ service: SERVICE, name, value }) };
  }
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
export async function loadVaultKey(config: AppConfig, logger: Logger, store?: SecretStore | null): Promise<VaultKey> {
  ensurePrivateDir(config.profileDir);
  const file = join(config.profileDir, "key");
  const hasData = existsSync(join(config.profileDir, "sena.db"));

  if (config.keyStore !== "keychain" && existsSync(file)) return { key: decode(readFileSync(file, "utf8")), backend: "file" };

  const secrets = config.keyStore === "file" ? null : store === undefined ? await systemSecretStore() : store;
  if (secrets) {
    // El directorio forma parte del nombre: dos instalaciones no comparten clave.
    const name = `${config.dataDir}#${config.profile}`;
    try {
      const existing = await secrets.get(name);
      if (existing) return { key: decode(existing), backend: "keychain" };
      // Hay datos cifrados pero el llavero no tiene su clave: crear otra los volvería ilegibles.
      if (hasData) throw new AppError("STORAGE", "Los datos de este perfil existen, pero su clave no está en el llavero del sistema. Elige otro perfil con SENA_PROFILE o borra la carpeta del perfil para empezar de cero.");
      const key = randomBytes(32);
      await secrets.set(name, key.toString("base64"));
      return { key, backend: "keychain" };
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (config.keyStore === "keychain" || hasData) {
        throw new AppError("STORAGE", "No se pudo acceder al llavero del sistema. Desbloquéalo (o permite el acceso si el sistema lo pregunta) e inténtalo de nuevo.", String(e));
      }
      logger.warn({ detail: String(e) }, "Llavero no disponible; la clave se guardará en un archivo con permisos restringidos");
    }
  } else if (config.keyStore === "keychain") {
    throw new AppError("CONFIG", "Este entorno no ofrece acceso al llavero del sistema. Usa SENA_KEY_STORE=file.");
  }

  // Con datos ya cifrados y sin su clave a la vista, crear otra clave los volvería ilegibles.
  if (hasData) {
    throw new AppError("STORAGE", "No se encontró la clave de este perfil: no está en el llavero ni en un archivo. Elige otro perfil con SENA_PROFILE o borra la carpeta del perfil para empezar de cero.");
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
