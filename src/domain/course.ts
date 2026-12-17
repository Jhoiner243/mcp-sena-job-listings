import { z } from "zod";
import { inferredSchema, provenanceSchema } from "./provenance.ts";

export const courseSchema = z.object({
  id: z.string(),
  externalId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  category: z.string().nullable(),
  programName: inferredSchema.nullable(),
  trainingGroup: inferredSchema.nullable().describe("Número de ficha"),
  instructorName: z.string().nullable(),
  status: z.enum(["active", "completed", "inactive", "unknown"]),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  progressPercent: z.number().nullable().describe("Progreso que publica Zajuna; null si no lo muestra"),
  url: z.string(),
  provenance: provenanceSchema,
});
export type Course = z.infer<typeof courseSchema>;

export function courseStatus(start: string | null, end: string | null, now: Date, hidden = false): Course["status"] {
  if (hidden) return "inactive";
  const t = now.toISOString();
  if (end && end < t) return "completed";
  if (start && start > t) return "inactive";
  return start ? "active" : "unknown";
}

/** La ficha del SENA tiene 7 u 8 dígitos; se acepta con la palabra «ficha» o entre paréntesis en el nombre. */
export function inferTrainingGroup(...texts: (string | null)[]) {
  for (const text of texts) {
    if (!text) continue;
    const m = /ficha\D{0,6}(\d{6,8})(?!\d)/i.exec(text) ?? /\((\d{7,8})\)/.exec(text) ?? /(?<!\d)(\d{7})(?!\d)/.exec(text);
    if (m) return { value: m[1]!, confidence: "inferred" as const, evidence: text.slice(0, 200) };
  }
  return null;
}
