import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadVaultKey, type SecretStore, withTimeout } from "../../src/auth/credential-vault.ts";
import { loadConfig } from "../../src/config/env.ts";
import { silentLogger } from "../../src/utils/logger.ts";

const memoryStore = (initial: Record<string, string> = {}): SecretStore & { data: Record<string, string> } => {
  const data = { ...initial };
  return { data, get: async (n) => data[n] ?? null, set: async (n, v) => void (data[n] = v) };
};
const failingStore: SecretStore = { get: async () => { throw new Error("locked"); }, set: async () => { throw new Error("locked"); } };
const setup = (keyStore = "auto") => {
  const dir = mkdtempSync(join(tmpdir(), "sena-vault-"));
  return loadConfig({ SENA_DATA_DIR: dir, SENA_KEY_STORE: keyStore });
};
const name = (c: ReturnType<typeof loadConfig>) => `${c.dataDir}#${c.profile}`;
const withData = (c: ReturnType<typeof loadConfig>) => writeFileSync(join(c.profileDir, "sena.db"), "");

describe("clave local", () => {
  it("crea la clave en el llavero y la reutiliza", async () => {
    const c = setup(); const store = memoryStore();
    const first = await loadVaultKey(c, silentLogger, store);
    expect(first.backend).toBe("keychain");
    expect(existsSync(join(c.profileDir, "key"))).toBe(false);
    expect((await loadVaultKey(c, silentLogger, store)).key.equals(first.key)).toBe(true);
  });

  it("abre un perfil existente con la clave ya guardada en el llavero", async () => {
    const c = setup(); const key = Buffer.alloc(32, 7);
    const store = memoryStore({ [name(c)]: key.toString("base64") });
    await loadVaultKey(c, silentLogger, store).then(() => withData(c));
    expect((await loadVaultKey(c, silentLogger, store)).key.equals(key)).toBe(true);
  });

  it("nunca crea otra clave si hay datos cifrados y la suya no aparece", async () => {
    const c = setup(); await loadVaultKey(c, silentLogger, memoryStore()); withData(c);
    await expect(loadVaultKey(c, silentLogger, memoryStore())).rejects.toMatchObject({ code: "STORAGE" });
    await expect(loadVaultKey(c, silentLogger, null)).rejects.toMatchObject({ code: "STORAGE" });
    await expect(loadVaultKey(c, silentLogger, failingStore)).rejects.toMatchObject({ code: "STORAGE" });
    expect(existsSync(join(c.profileDir, "key"))).toBe(false);
  });

  it("sin llavero y sin datos, usa un archivo privado", async () => {
    const c = setup();
    expect((await loadVaultKey(c, silentLogger, failingStore)).backend).toBe("file");
    expect((await loadVaultKey(c, silentLogger, null)).backend).toBe("file");
  });

  it("si el sistema espera un permiso, falla con un mensaje claro en vez de colgarse", async () => {
    const c = setup(); await loadVaultKey(c, silentLogger, memoryStore()); withData(c);
    const waiting: SecretStore = { get: () => withTimeout(new Promise<string>(() => {}), 20), set: async () => {} };
    await expect(loadVaultKey(c, silentLogger, waiting)).rejects.toMatchObject({ code: "STORAGE", message: expect.stringContaining("Permitir siempre") });
  });

  it("SENA_KEY_STORE=keychain exige el llavero", async () => {
    await expect(loadVaultKey(setup("keychain"), silentLogger, null)).rejects.toMatchObject({ code: "CONFIG" });
    await expect(loadVaultKey(setup("keychain"), silentLogger, failingStore)).rejects.toMatchObject({ code: "STORAGE" });
  });
});
