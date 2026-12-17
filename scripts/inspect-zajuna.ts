/**
 * Inspección de solo lectura de la estructura de Zajuna con la sesión del propietario.
 * Guarda HTML en ~/.sena-mcp/profiles/<perfil>/inspection (privado, fuera del repositorio)
 * e imprime únicamente estructura: funciones, claves y marcadores, sin valores personales.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCore } from "../src/app.ts";
import { loadConfig } from "../src/config/env.ts";
import { readPageConfig } from "../src/connectors/zajuna/page-config.ts";
import { toAppError } from "../src/utils/errors.ts";
import { createLogger } from "../src/utils/logger.ts";

const shape = (v: unknown, d = 0): unknown => {
  if (Array.isArray(v)) return v.length ? [`×${v.length}`, shape(v[0], d + 1)] : [];
  if (v && typeof v === "object") return d > 5 ? "{…}" : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x, d + 1)]));
  return v === null ? "null" : typeof v;
};

const config = loadConfig();
const core = await createCore(config, createLogger("warn"));
const out = join(config.profileDir, "inspection");
if (process.argv.includes("--clean")) {
  rmSync(out, { recursive: true, force: true });
  console.log("Inspección eliminada.");
  process.exit(0);
}
mkdirSync(out, { recursive: true, mode: 0o700 });
const save = (name: string, data: string) => writeFileSync(join(out, name), data, { mode: 0o600 });

try {
  const my = await core.http.getHtml("/my/");
  save("my.html", my);
  const { sesskey, userId } = readPageConfig(my);
  console.log("sesskey:", Boolean(sesskey), "userId:", Boolean(userId));
  if (!sesskey) throw new Error("Sin sesskey");
  const now = Math.floor(Date.now() / 1000);
  const calls: [string, unknown][] = [
    ["core_course_get_enrolled_courses_by_timeline_classification", { offset: 0, limit: 0, classification: "all", sort: "fullname", customfieldname: "", customfieldvalue: "" }],
    ["core_calendar_get_action_events_by_timesort", { limitnum: 50, timesortfrom: now - 180 * 86400, limittononsuspendedevents: true }],
    ["core_session_time_remaining", {}],
  ];
  const run = async (name: string, args: unknown, file = name) => {
    try {
      const r = await core.http.postAjax(name, sesskey, args);
      save(`${file}.json`, JSON.stringify(r, null, 1));
      console.log(`\n## ${file}\n${JSON.stringify(shape(r))}`);
      return (r as { error?: unknown; data?: unknown }[])[0];
    } catch (e) {
      const err = toAppError(e);
      console.log(`\n## ${file}: ${err.code} ${err.detail ?? err.message}`);
    }
  };
  let courseIds: number[] = [];
  for (const [n, a] of calls) {
    const r = await run(n, a);
    if (n.includes("enrolled")) courseIds = ((r?.data as { courses?: { id: number }[] })?.courses ?? []).map((c) => c.id);
  }
  console.log("\ncursos:", courseIds.length);
  for (const [i, id] of courseIds.slice(0, 3).entries()) {
    await run("core_courseformat_get_state", { courseid: id }, `state-${i}`);
    for (const [label, path] of [["course", `/course/view.php?id=${id}`], ["assign-index", `/mod/assign/index.php?id=${id}`], ["grades", `/grade/report/user/index.php?id=${id}`]] as const) {
      try {
        const html = await core.http.getHtml(path);
        save(`${label}-${i}.html`, html);
        console.log(`${label}-${i}: ${html.length} bytes`);
      } catch (e) {
        const err = toAppError(e);
        console.log(`${label}-${i}: ${err.code} ${err.detail ?? ""}`);
      }
    }
  }
  console.log(`\nGuardado en ${out}. Bórralo con: bun run inspect:zajuna --clean`);
} catch (e) {
  const err = toAppError(e);
  console.error(`✗ ${err.message}`, err.detail ?? "");
  process.exitCode = 1;
}
core.db.close();
