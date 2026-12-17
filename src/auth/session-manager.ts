import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Cipher } from "../security/encryption.ts";
import { ensurePrivateDir } from "./credential-vault.ts";

const sessionSchema = z.object({
  cookies: z.array(z.object({ name: z.string(), value: z.string(), path: z.string() })),
  userAgent: z.string(),
  userId: z.string(),
  createdAt: z.string(),
  lastVerifiedAt: z.string(),
});
export type StoredSession = z.infer<typeof sessionSchema>;

const CONTEXT = "session";

/** Sesión cifrada de un único perfil. La contraseña nunca llega a este módulo. */
export class SessionManager {
  private readonly file: string;
  constructor(private readonly profileDir: string, private readonly cipher: Cipher) {
    this.file = join(profileDir, "session.enc");
  }

  load(): StoredSession | null {
    if (!existsSync(this.file)) return null;
    return sessionSchema.parse(JSON.parse(this.cipher.decrypt(readFileSync(this.file, "utf8"), CONTEXT)));
  }

  save(session: StoredSession): void {
    ensurePrivateDir(this.profileDir);
    // Nombre por proceso + rename: otra instancia nunca lee un archivo a medio escribir.
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, this.cipher.encrypt(JSON.stringify(session), CONTEXT), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  clear(): boolean {
    const existed = existsSync(this.file);
    rmSync(this.file, { force: true });
    return existed;
  }
}
