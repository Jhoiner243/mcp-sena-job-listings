/**
 * Prueba E2E contra Zajuna real por STDIO, con la sesión ya iniciada del propietario de la cuenta.
 * No forma parte de «bun run test». Imprime recuentos y tamaños, nunca contenido académico.
 *   bun run tests/e2e/real-account.ts
 *   SENA_E2E_CLI=/ruta/a/dist/cli.js bun run tests/e2e/real-account.ts   (prueba el paquete compilado con Node)
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cli = process.env.SENA_E2E_CLI;
const transport = new StdioClientTransport({ command: cli ? "node" : process.execPath, args: cli ? [cli] : ["run", "src/cli.ts"], env: { ...process.env, SENA_LOG_LEVEL: "warn" } as Record<string, string> });
const client = new Client({ name: "sena-e2e", version: "1.0.0" });
let failures = 0;
const check = (ok: boolean, label: string, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${label} ${extra}`);
};
await client.connect(transport);
const { tools } = await client.listTools();
check(tools.length === 28, "herramientas publicadas", String(tools.length));

type Any = Record<string, any>;
const call = async (name: string, args: Any = {}): Promise<Any> => {
  const t0 = performance.now();
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 });
  const text = (r.content as { text: string }[])[0]!.text;
  check(!r.isError, name, `${Math.round(performance.now() - t0)} ms, ${text.length} bytes${r.isError ? ` ${text}` : ""}`);
  return (r.structuredContent ?? {}) as Any;
};

const status = await call("zajuna_auth_status");
if (status.state !== "active") {
  console.error(`Se necesita una sesión activa (estado: ${status.state}). Ejecuta «sena-mcp auth».`);
  process.exit(1);
}
await call("zajuna_refresh_session");
await call("sync_now");
const courses = await call("get_my_courses");
check(courses.total > 0, "detecta cursos", String(courses.total));
const courseId = courses.courses[0].id as string;
await call("get_course_details", { courseId });
await call("get_course_activities", { courseId });
const training = await call("get_training_information");
check(training.courses[0].guides.some((g: Any) => g.learningOutcomes.length > 0), "resultados de aprendizaje", JSON.stringify(training.courses[0].guides.map((g: Any) => [g.title, g.competences.length, g.learningOutcomes.length])) + " " + training.courses[0].warnings.length + " avisos");
const all = await call("get_all_activities", { limit: 100 });
const pending = await call("get_pending_tasks");
const overdue = await call("get_overdue_tasks");
const submitted = await call("get_submitted_tasks");
await call("get_ungraded_tasks");
const s = all.summary;
check(s.pending + s.submitted + s.unknown === s.total, "los estados suman el total", JSON.stringify(s));
check(pending.total === s.pending && overdue.total === s.overdue && submitted.total === s.submitted, "los listados coinciden con el resumen");
const withCode = all.tasks.find((t: Any) => /^GA\d/.test(t.evidenceCode ?? "") && t.type === "assign");
const detail = await call("get_activity_details", { activityId: withCode.activityId });
check(Boolean(detail.activity?.instructions), "extrae instrucciones");
const full = await call("get_evidence_instructions", { activityId: withCode.activityId });
check(Boolean(full.guide?.text) && full.documents.some((d: Any) => d.text), "lee guía e instrumento", `${full.guide?.text?.length} + ${full.documents[0]?.text?.length} caracteres`);
const found = await call("search_activities", { query: withCode.evidenceCode });
check(found.tasks.some((t: Any) => t.activityId === withCode.activityId), "búsqueda por código de evidencia");
const week = await call("get_weekly_tasks");
check(Boolean(week.week?.start), "semana actual", JSON.stringify(week.week));
await call("get_upcoming_deadlines");
await call("get_today_tasks");
await call("get_task_calendar");
await call("get_weekly_summary");
const plan = await call("generate_weekly_plan");
check(plan.missingInputs?.length > 0 || plan.tasks?.length === 0, "el plan declara lo que falta en lugar de inventarlo", JSON.stringify(plan.missingInputs));
await call("get_next_priority");
await call("estimate_workload");
await call("get_academic_progress");
await call("run_diagnostics");
await call("get_pending_tasks", { includeInstructions: true, limit: 10 });
for (const { uri } of (await client.listResources()).resources) {
  const r = await client.readResource({ uri });
  check(r.contents.length === 1, uri);
}
check((await client.getPrompt({ name: "asistente_academico", arguments: {} })).messages.length === 1, "prompt");
await client.close();
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo correcto");
process.exit(failures ? 1 : 0);
