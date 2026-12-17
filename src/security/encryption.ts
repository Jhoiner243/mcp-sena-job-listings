import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "../utils/errors.ts";

/** AES-256-GCM. `context` se autentica (AAD) para que un valor no pueda moverse a otro registro. */
export class Cipher {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32) throw new AppError("STORAGE", "La clave de cifrado local no es válida.");
  }

  encrypt(plain: string, context: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv).setAAD(Buffer.from(context));
    const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
  }

  decrypt(payload: string, context: string): string {
    try {
      if (!payload.startsWith("v1.")) throw new Error("versión desconocida");
      const raw = Buffer.from(payload.slice(3), "base64");
      const d = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from(context)).setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
    } catch (e) {
      throw new AppError("STORAGE", "No se pudieron leer los datos locales cifrados. Puede que la clave haya cambiado; cierra sesión y vuelve a entrar.", String(e));
    }
  }
}
