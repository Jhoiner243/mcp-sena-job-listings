import { z } from "zod";
import { toAppError } from "../utils/errors.ts";
import { idSchema, type ToolRegistry } from "./shared.ts";

export function registerDocumentTools(t: ToolRegistry): void {
  const { academic, documents } = t.core;

  t.query("get_evidence_instructions", {
    title: "Instrucciones completas de una evidencia",
    description:
      "Instrucciones detalladas de una evidencia: el apartado de la guía de aprendizaje oficial (qué entregar, formato, extensión) y el instrumento de evaluación (criterios y resultado de aprendizaje). Úsala cuando pregunten cómo hacer una evidencia o qué pide. Si solo tienes el código, búscala antes con search_activities.",
    input: { activityId: idSchema },
    output: {
      title: z.string(),
      evidenceCode: z.string().nullable(),
      platformDescription: z.string().nullable().describe("Texto breve que aparece en la página de la actividad"),
      guide: z.object({ text: z.string(), title: z.string(), url: z.string() }).nullable().describe("null = la guía no contiene un apartado para esta evidencia"),
      documents: z.array(z.object({ title: z.string(), url: z.string(), text: z.string().nullable() })),
      missing: z.array(z.string()).describe("Lo que no se pudo obtener; no lo completes con suposiciones"),
    },
    run: async ({ activityId }) => {
      const { record, warning } = await academic.detail(activityId);
      const missing = warning ? [warning] : [];
      const guide = await documents.guideSection(record).catch((e) => {
        missing.push(`Guía de aprendizaje: ${toAppError(e).message}`);
        return null;
      });
      const docs = await documents.linked(record);
      if (!guide && !missing.length) missing.push("No se encontró un apartado para esta evidencia en las guías visibles del curso.");
      if (docs.length === 0) missing.push("La actividad no enlaza un instrumento de evaluación legible.");
      for (const d of docs) if (d.text === null) missing.push(`No se pudo leer «${d.title}»; ábrelo desde su enlace.`);
      return { title: record.activity.title, evidenceCode: record.activity.evidenceCode?.value ?? null, platformDescription: record.activity.instructions, guide, documents: docs, missing };
    },
  });
}
