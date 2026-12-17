import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Core } from "../app.ts";
import { isPending } from "../domain/submission.ts";
import { UNTRUSTED_NOTICE } from "../security/untrusted.ts";
import { summarize } from "../services/task-service.ts";
import { paginate, toItem } from "../tools/shared.ts";
import { weeklySummary } from "../tools/weekly.ts";
import { toAppError } from "../utils/errors.ts";

/** Mismas consultas que las herramientas, del único perfil con el que arrancó el servidor. */
export function registerResources(server: McpServer, core: Core): void {
  const { tasks, courses, academic, db, config } = core;

  const read = async (uri: URL, build: () => object) => {
    try {
      const dataStatus = await academic.ensureFresh();
      const body = { ...build(), dataStatus, notice: UNTRUSTED_NOTICE };
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(body) }] };
    } catch (e) {
      const err = toAppError(e);
      core.logger.error({ resource: uri.href, code: err.code, detail: err.detail }, err.message);
      throw new Error(err.message);
    }
  };
  const add = (name: string, uri: string, title: string, description: string, build: () => object) =>
    server.registerResource(name, uri, { title, description, mimeType: "application/json" }, (u) => read(u, build));

  server.registerResource("student-profile", "sena://student/profile", { title: "Perfil", description: "Perfil local y última sincronización, sin datos personales.", mimeType: "application/json" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ profile: config.profile, linked: db.getBoundUserId() !== null, lastSyncAt: core.sync.lastSuccessAt(), timezone: config.timezone, preferences: academic.preferences() }) }],
  }));
  add("courses", "sena://courses", "Cursos", "Cursos del estudiante.", () => ({ courses: courses.list() }));
  add("activities", "sena://activities", "Actividades", "Primeras 100 actividades evaluables y resumen.", () => {
    const all = tasks.snapshot().tasks;
    return { summary: summarize(all), ...paginate(all, { limit: 100, offset: 0 }) };
  });
  add("tasks-pending", "sena://tasks/pending", "Pendientes", "Actividades pendientes confirmadas.", () => ({ tasks: tasks.snapshot().tasks.filter((x) => isPending(x.status)).map(toItem) }));
  add("tasks-overdue", "sena://tasks/overdue", "Vencidas", "Actividades vencidas sin entregar.", () => ({ tasks: tasks.snapshot().tasks.filter((x) => x.status === "overdue").map(toItem) }));
  add("calendar-week", "sena://calendar/current-week", "Semana actual", "Entregas de la semana actual y prioridades.", () => weeklySummary(core));
  add("academic-summary", "sena://academic/summary", "Resumen académico", "Totales por curso.", () => ({
    overall: summarize(tasks.snapshot().tasks),
    courses: courses.list().map((c) => ({ id: c.id, name: c.name, summary: summarize(tasks.snapshot(c.id).tasks) })),
  }));

  server.registerResource(
    "course",
    new ResourceTemplate("sena://courses/{courseId}", {
      list: async () => ({ resources: courses.list().map((c) => ({ uri: `sena://courses/${c.externalId}`, name: c.name, mimeType: "application/json" })) }),
    }),
    { title: "Curso", description: "Un curso y sus actividades.", mimeType: "application/json" },
    (uri, { courseId }) => read(uri, () => {
      const course = tasks.requireCourse(decodeURIComponent(String(courseId)));
      return { course, ...paginate(tasks.snapshot(course.id).tasks, { limit: 100, offset: 0 }) };
    }),
  );
}
