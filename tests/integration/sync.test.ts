import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FetchFn } from "../../src/connectors/zajuna/client.ts";
import { listChanges } from "../../src/repositories/changes.ts";
import { testCore, tempDir } from "../fixtures/core.ts";
import { FakeMoodle, sampleCourse, type FakeUser } from "../fixtures/moodle.ts";

let moodle: FakeMoodle;
let tmp: ReturnType<typeof tempDir>;
let user: FakeUser;
beforeEach(async () => {
  moodle = new FakeMoodle();
  await moodle.start();
  tmp = tempDir();
  user = { id: 7, session: "abc", sesskey: "k1", courses: [sampleCourse()] };
  moodle.users = [user];
});
afterEach(async () => {
  await moodle.stop();
  tmp.remove();
});
const statuses = (core: Awaited<ReturnType<typeof testCore>>) => Object.fromEntries(core.tasks.snapshot().tasks.map((t) => [t.activityId.slice(9), t.status]));

describe("sincronización", () => {
  it("lee cursos, estados, notas y fechas, y separa lo que Zajuna no muestra", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    expect(await core.sync.syncAll()).toMatchObject({ outcome: "ok", issues: [], coursesChecked: 1 });
    expect(statuses(core)).toEqual({
      1001: "graded", 1002: "overdue", 1003: "not_submitted", 1004: "not_submitted", 1005: "draft", 1006: "reopened",
      1007: "submitted", 1008: "not_submitted", 1009: "graded", 1010: "unknown",
    });
    const { notVisible } = core.tasks.snapshot();
    expect(notVisible.map((t) => t.activityId)).toEqual(["activity:1013"]);
    expect(core.courses.list()[0]).toMatchObject({ trainingGroup: { value: "1234567" }, programName: { value: "PROGRAMA DE PRUEBA" }, status: "active" });
    expect(core.activities.get("1003")?.activity).toMatchObject({ dueDate: "2026-12-19T04:59:00.000Z", projectPhase: { value: "Planeación" }, competence: { value: "220501095" } });
    expect(core.activities.get("1001")?.submission?.feedback).toBe("Buen trabajo");
    expect(core.activities.evidence("activity:1001")?.code).toBe("GA1-220501092-AA1-EV01");
  });

  it("solo usa GET en páginas de consulta y POST al servicio AJAX de lectura", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll();
    await core.academic.detail("activity:1003");
    for (const r of moodle.requests) {
      if (r.method === "POST") expect(r.path).toBe("/lib/ajax/service.php");
      else expect(r.path).toMatch(/^\/(my\/|course\/view\.php|grade\/report\/user\/index\.php|mod\/\w+\/(view|index)\.php)$/);
    }
  });

  it("repetir no duplica ni registra cambios falsos; los reales quedan en el historial", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll(true);
    const created = listChanges(core.db, "2000", 500).length;
    await core.sync.syncAll(true);
    expect(listChanges(core.db, "2000", 500)).toHaveLength(created);
    const mods = user.courses[0]!.modules;
    Object.assign(mods.find((m) => m.id === 1003)!, { due: "lunes, 21 de diciembre de 2026, 23:59", status: "Enviado para calificar" });
    mods.splice(mods.findIndex((m) => m.id === 1004), 1);
    mods.push({ id: 2000, module: "assign", section: 4, name: "Nueva. GA4-220501095-AA2-EV07." });
    await core.sync.syncAll(true);
    const fresh = listChanges(core.db, "2000", 500).slice(0, -created).map((c) => `${c.entityId} ${c.field} ${c.newValue}`);
    expect(fresh.sort()).toEqual(["activity:1003 dueDate 2026-12-22T04:59:00.000Z", "activity:1003 status submitted", "activity:1004 removed null", "activity:2000 created null"]);
    expect(statuses(core)).not.toHaveProperty("1004");
  });

  it("la prórroga individual se conserva entre sincronizaciones", async () => {
    Object.assign(user.courses[0]!.modules.find((m) => m.id === 1002)!, { extension: "domingo, 20 de diciembre de 2026, 23:59" });
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll();
    expect(statuses(core)["1002"]).toBe("overdue");
    await core.academic.detail("1002");
    await core.sync.syncAll(true);
    expect(statuses(core)["1002"]).toBe("not_submitted");
  });

  it("usa la fecha del calendario si la página no la muestra", async () => {
    user.events = [{ cmid: 1004, module: "assign", time: 1797825540 }, { cmid: 1010, module: "forum", time: 1, type: "open" }];
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll();
    expect(core.activities.get("1004")?.activity.dueDate).toBe(new Date(1797825540_000).toISOString());
  });

  it("pagina cursos y eventos", async () => {
    user.courses = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, fullname: `Curso ${i}`, idnumber: "", sections: [], modules: [] }));
    user.events = Array.from({ length: 101 }, (_, i) => ({ cmid: i + 1, module: "assign", time: 1797825540 }));
    const core = await testCore(moodle, tmp.dir, { user });
    expect(await core.sync.syncCourses()).toHaveLength(120);
    expect(await core.api.listDeadlineEvents(new Date(0))).toHaveLength(101);
  });

  it("un curso que falla no oculta los demás y se informa", async () => {
    user.courses.push({ ...sampleCourse(), id: 502, modules: [{ id: 3001, module: "assign", section: 2, name: "Otra" }] });
    moodle.intercept = (_q, res, url) => url.pathname.endsWith("/mod/assign/index.php") && url.searchParams.get("id") === "501" ? (res.end('<div id="region-main">Rediseño</div>'), true) : false;
    const core = await testCore(moodle, tmp.dir, { user });
    const report = await core.sync.syncAll();
    expect(report).toMatchObject({ outcome: "partial", issues: [{ code: "PARSER_DRIFT", courseId: "course:501" }] });
    expect(statuses(core)).toMatchObject({ 1002: "unknown", 3001: "not_submitted" });
    const before = moodle.requests.length;
    expect((await core.academic.ensureFresh()).warnings.join(" ")).toContain("no debe interpretarse como ausencia de pendientes");
    expect(moodle.requests.length, "no repite todo de inmediato").toBe(before);
  });

  it("reintenta errores temporales y se detiene ante un bloqueo", async () => {
    let hits = 0;
    moodle.intercept = (_q, res, url) => url.pathname.endsWith("/course/view.php") && ++hits < 3 ? (res.writeHead(503).end(), true) : false;
    const core = await testCore(moodle, tmp.dir, { user });
    expect((await core.sync.syncAll()).outcome).toBe("ok");
    expect(hits).toBe(3);
    moodle.intercept = (_q, res) => (res.writeHead(403).end(), true);
    const before = moodle.requests.length;
    expect((await core.sync.syncAll(true)).outcome).toBe("failed");
    expect(moodle.requests.length - before).toBe(1);
  });

  it("las llamadas simultáneas comparten una sola sincronización", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    const [a, b] = await Promise.all([core.sync.syncAll(), core.sync.syncAll()]);
    expect(a).toBe(b);
    expect(moodle.requests.filter((r) => r.path === "/course/view.php")).toHaveLength(1);
  });

  it("respeta la concurrencia máxima", async () => {
    let active = 0;
    let peak = 0;
    const slow: FetchFn = async (i, o) => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      try { return await fetch(i, o); } finally { active--; }
    };
    const core = await testCore(moodle, tmp.dir, { user, http: { fetch: slow } });
    await Promise.all(Array.from({ length: 10 }, () => core.http.getHtml("/my/")));
    expect(peak).toBe(2);
  });

  it("mantiene datos de otro curso cuando el listado deja de incluirlo", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll();
    user.courses = [];
    await core.sync.syncAll(true);
    expect(core.courses.list()).toEqual([]);
    expect(core.db.sql.prepare("SELECT COUNT(*) n FROM courses WHERE removed_at IS NOT NULL").get()).toMatchObject({ n: 1 });
  });
});

describe("sesión", () => {
  it("persiste cifrada al reiniciar", async () => {
    const first = await testCore(moodle, tmp.dir, { user });
    first.db.close();
    const second = await testCore(moodle, tmp.dir);
    expect((await second.auth.status()).state).toBe("active");
  });

  it("al expirar conserva los datos y avisa", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    await core.sync.syncAll();
    user.session = "otra";
    expect((await core.auth.status()).state).toBe("expired");
    const status = await core.academic.ensureFresh(true);
    expect(status.warnings.join(" ")).toMatch(/sesión de Zajuna expiró/);
    expect(core.tasks.snapshot().tasks).toHaveLength(10);
  });

  it("expirada y sin datos es un error, no «cero pendientes»", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    user.session = "otra";
    await expect(core.academic.ensureFresh()).rejects.toMatchObject({ code: "SESSION_EXPIRED" });
  });

  it("recupera un sesskey que cambió tras volver a entrar", async () => {
    const core = await testCore(moodle, tmp.dir, { user });
    await core.api.listCourses();
    user.sesskey = "k2";
    await expect(core.api.listCourses()).resolves.toHaveLength(1);
  });
});
