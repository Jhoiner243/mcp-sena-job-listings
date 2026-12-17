import { z } from "zod";
import { diagnose } from "../services/diagnostics-service.ts";
import { dataStatusSchema, type ToolRegistry } from "./shared.ts";

const MIN_FORCED_INTERVAL_MS = 60_000;

export function registerDiagnosticTools(t: ToolRegistry): void {
  const { academic, sync } = t.core;

  t.add("sync_now", {
    title: "Actualizar ahora",
    description: "Vuelve a leer cursos, fechas, entregas y notas en Zajuna. Úsala si el estudiante pide datos actualizados o acaba de entregar algo. Se limita a una vez por minuto.",
    input: {},
    output: { performed: z.boolean(), outcome: z.enum(["ok", "partial", "failed"]).nullable(), coursesChecked: z.number(), dataStatus: dataStatusSchema },
    run: async () => {
      const last = sync.lastReport();
      const recent = last?.outcome === "ok" && Date.now() - Date.parse(last.finishedAt) < MIN_FORCED_INTERVAL_MS;
      const dataStatus = recent ? academic.status(["Los datos se actualizaron hace menos de un minuto."]) : await academic.ensureFresh(true);
      const report = sync.lastReport();
      return { performed: !recent && report !== null && report.startedAt !== last?.startedAt, outcome: report?.outcome ?? null, coursesChecked: report?.coursesChecked ?? 0, dataStatus };
    },
  });

  t.add("run_diagnostics", {
    title: "Diagnóstico",
    description: "Revisa instalación, sesión y lectura de Zajuna, y explica en lenguaje sencillo qué falla. Úsala cuando otra herramienta devuelva un error.",
    input: {},
    output: { healthy: z.boolean(), checks: z.array(z.object({ name: z.string(), status: z.enum(["ok", "warning", "error"]), message: z.string() })) },
    run: async () => {
      const checks = await diagnose(t.core);
      return { healthy: checks.every((c) => c.status !== "error"), checks };
    },
  });
}
