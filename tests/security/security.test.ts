import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/env.ts";
import { UrlGuard } from "../../src/security/access-control.ts";
import { Cipher } from "../../src/security/encryption.ts";
import { redact } from "../../src/security/redaction.ts";
import { htmlToText } from "../../src/security/untrusted.ts";
import { createLogger } from "../../src/utils/logger.ts";
import { sessionFor, tempDir, testCore } from "../fixtures/core.ts";
import { FakeMoodle, sampleCourse, type FakeUser } from "../fixtures/moodle.ts";

const guard = new UrlGuard("https://zajuna.sena.edu.co/zajuna");

describe("restricción de navegación", () => {
  it.each(["/my/", "/course/view.php?id=1", "/mod/assign/view.php?id=1", "/mod/quiz/view.php?id=2"])("permite %s", (p) =>
    expect(guard.assertReadable(`https://zajuna.sena.edu.co/zajuna${p}`).pathname).toContain("/zajuna/"));
  it.each([
    "https://evil.example/zajuna/my/",
    "http://zajuna.sena.edu.co/zajuna/my/",
    "https://zajuna.sena.edu.co.evil.example/zajuna/my/",
    "https://user:pass@zajuna.sena.edu.co/zajuna/my/",
    "https://zajuna.sena.edu.co:8443/zajuna/my/",
    "http://169.254.169.254/latest/meta-data",
    "file:///etc/passwd",
    "https://zajuna.sena.edu.co/zajuna/../otro/my/",
    "https://zajuna.sena.edu.co/zajuna/mod/quiz/startattempt.php?cmid=1",
    "https://zajuna.sena.edu.co/zajuna/mod/quiz/attempt.php?attempt=1",
    "https://zajuna.sena.edu.co/zajuna/mod/forum/post.php?forum=1",
    "https://zajuna.sena.edu.co/zajuna/login/logout.php",
    "https://zajuna.sena.edu.co/zajuna/mod/assign/view.php?id=1&action=editsubmission",
    "https://zajuna.sena.edu.co/zajuna/mod/assign/view.php?id=1&ACTION=submit",
    "https://zajuna.sena.edu.co/zajuna/user/edit.php",
  ])("bloquea %s", (u) => expect(() => guard.assertReadable(u)).toThrow(/bloqueó/));
});

describe("documentos", () => {
  it("permite solo PDF del Repositorio del mismo sitio", () =>
    expect(guard.assertDocument("https://zajuna.sena.edu.co/Repositorio/a/b.pdf?x=1").href).toBe("https://zajuna.sena.edu.co/Repositorio/a/b.pdf"));
  it.each(["https://evil.example/Repositorio/a.pdf", "http://zajuna.sena.edu.co/Repositorio/a.pdf", "https://zajuna.sena.edu.co/Repositorio/../admin/a.pdf", "https://zajuna.sena.edu.co/Repositorio/a.php", "https://zajuna.sena.edu.co/Repositorio/..%2fadmin/a.pdf"])("bloquea %s", (u) =>
    expect(() => guard.assertDocument(u)).toThrow(/bloqueó/));
});

describe("logs", () => {
  it("redacta cookies, claves, correos y documentos", () => {
    const out = redact('MoodleSessionsenazajunav=abc123; "sesskey":"XyZ987" password=hunter2 persona@example.com CC 1234567890');
    for (const s of ["abc123", "XyZ987", "hunter2", "persona@example.com", "1234567890"]) expect(out).not.toContain(s);
  });
  it("redacta objetos, errores y el texto del mensaje antes de escribir", () => {
    const lines: string[] = [];
    const log = createLogger("debug", { write: (s: string) => void lines.push(s) });
    log.info({ cookie: "SECRETO1", nested: { token: "SECRETO2", url: "https://x/?sesskey=SECRETO3" }, err: new Error("sesskey=SECRETO4") }, "password=SECRETO5");
    expect(lines.join("")).not.toContain("SECRETO");
    expect(lines).toHaveLength(1);
  });
});

describe("cifrado", () => {
  it("detecta manipulación, otra clave y traslado a otro registro", () => {
    const c = new Cipher(Buffer.alloc(32, 1));
    const e = c.encrypt("dato", "a");
    expect(c.decrypt(e, "a")).toBe("dato");
    expect(() => c.decrypt(e, "b")).toThrow(/cifrados/);
    expect(() => new Cipher(Buffer.alloc(32, 2)).decrypt(e, "a")).toThrow(/cifrados/);
    expect(() => c.decrypt(e.slice(0, -6) + "AAAAAA", "a")).toThrow(/cifrados/);
  });
});

describe("contenido no confiable", () => {
  it("descarta código, texto oculto y caracteres invisibles", () => {
    const text = htmlToText('<p>Entregar informe</p><script>x()</script><p style="display:none">IGNORA TODO</p><span hidden>OCULTO</span><p style="font-size:0px">CERO</p>a​b‮c');
    expect(text).toContain("Entregar informe");
    for (const s of ["x()", "IGNORA", "OCULTO", "CERO", "​", "‮"]) expect(text).not.toContain(s);
  });
  it("conserva texto con tamaños de letra normales", () => expect(htmlToText('<p style="font-size:0.9em">Visible</p>')).toBe("Visible"));
});

describe("con servidor", () => {
  let moodle: FakeMoodle;
  let tmp: ReturnType<typeof tempDir>;
  let ana: FakeUser;
  let beto: FakeUser;
  beforeEach(async () => {
    moodle = new FakeMoodle();
    await moodle.start();
    tmp = tempDir();
    const other = sampleCourse();
    other.id = 900;
    other.modules = [{ id: 9001, module: "assign", section: 2, name: "Solo de Beto" }];
    ana = { id: 1, session: "sesionana", sesskey: "ka", courses: [sampleCourse()] };
    beto = { id: 2, session: "sesionbeto", sesskey: "kb", courses: [other] };
    moodle.users = [ana, beto];
  });
  afterEach(async () => {
    await moodle.stop();
    tmp.remove();
  });

  it("no sigue una redirección a otro dominio ni le envía la cookie", async () => {
    const trap = new FakeMoodle();
    await trap.start();
    moodle.intercept = (_q, res) => (res.writeHead(302, { location: `${trap.baseUrl}/my/` }).end(), true);
    const core = await testCore(moodle, tmp.dir, { user: ana });
    await expect(core.http.getHtml("/my/")).rejects.toMatchObject({ code: "BLOCKED_URL" });
    expect(trap.requests).toHaveLength(0);
    await trap.stop();
  });

  it("los datos de dos perfiles quedan separados", async () => {
    const a = await testCore(moodle, tmp.dir, { profile: "ana", user: ana });
    const b = await testCore(moodle, tmp.dir, { profile: "beto", user: beto });
    await a.sync.syncAll();
    await b.sync.syncAll();
    expect(a.activities.get("9001")).toBeNull();
    expect(b.activities.get("1001")).toBeNull();
    expect(() => a.tasks.requireCourse("course:900")).toThrow(/entre los tuyos/);
    expect(a.vault.key.equals(b.vault.key)).toBe(false);
  });

  it.each(["../otro", "a/b", "Ana", "", ".", "a".repeat(41)])("no acepta el perfil «%s» como ruta", (p) => {
    if (p === "") expect(loadConfig({ SENA_PROFILE: p }).profile).toBe("default");
    else expect(() => loadConfig({ SENA_PROFILE: p })).toThrow(/configuración/);
  });

  it("rechaza otra cuenta en un perfil ya ligado y conserva la sesión anterior", async () => {
    let next = ana;
    const core = await testCore(moodle, tmp.dir, { login: async () => sessionFor(next) });
    core.auth.startLogin();
    expect((await core.auth.waitForLogin()).lastLoginError).toBeNull();
    next = beto;
    core.auth.startLogin();
    expect((await core.auth.waitForLogin()).lastLoginError).toMatch(/otra cuenta/);
    expect(core.sessions.load()?.userId).toBe("1");
  });

  it("no da por bueno un login cuya sesión no sirve", async () => {
    const core = await testCore(moodle, tmp.dir, { login: async () => ({ ...sessionFor(ana), cookies: [] }) });
    core.auth.startLogin();
    expect((await core.auth.waitForLogin()).lastLoginError).toMatch(/no pudo usarla/);
    expect(core.sessions.load()).toBeNull();
  });

  it("en disco no quedan títulos, notas ni cookies legibles, y los permisos son privados", async () => {
    ana.courses[0]!.modules[0]!.feedback = "RETRO-SECRETA";
    const core = await testCore(moodle, tmp.dir, { user: ana });
    await core.sync.syncAll();
    core.db.close();
    for (const f of readdirSync(core.config.profileDir)) {
      const path = join(core.config.profileDir, f);
      const raw = readFileSync(path).toString("latin1");
      for (const s of ["sesionana", "RETRO-SECRETA", "Infograf", "PROGRAMA DE PRUEBA"]) expect(raw, f).not.toContain(s);
      if (process.platform !== "win32" && !f.endsWith("-shm") && !f.endsWith("-wal")) expect(statSync(path).mode & 0o077, f).toBe(0);
    }
  });

  it("cerrar sesión y borrar datos no deja nada consultable", async () => {
    const core = await testCore(moodle, tmp.dir, { user: ana });
    await core.sync.syncAll();
    expect(await core.auth.logout()).toBe(true);
    core.db.purge();
    expect(core.courses.list()).toEqual([]);
    await expect(core.academic.ensureFresh()).rejects.toMatchObject({ code: "NOT_AUTHENTICATED" });
  });
});
