import { z } from "zod";
import type { Inferred } from "./provenance.ts";

export const evidenceSchema = z.object({
  id: z.string(),
  activityId: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  evidenceType: z.string().nullable(),
});
export type Evidence = z.infer<typeof evidenceSchema>;

const CODE = /\bGA\s?(\d{1,2})\s?-\s?(\d{6,12})\s?-\s?AA\s?(\d{1,2})(?:\s?-\s?EV\s?(\d{1,2}))?/i;

export interface AcademicCode {
  code: string;
  competenceCode: string | null;
}

export function parseEvidenceCode(text: string): AcademicCode | null {
  const m = CODE.exec(text);
  if (!m) {
    // En la inducción las evidencias solo llevan «AA1-EV01».
    const short = /\bAA\s?(\d{1,2})\s?-\s?EV\s?(\d{1,2})\b/i.exec(text);
    return short ? { code: `AA${short[1]}-EV${short[2]}`, competenceCode: null } : null;
  }
  return { code: `GA${m[1]}-${m[2]}-AA${m[3]}${m[4] ? `-EV${m[4]}` : ""}`, competenceCode: m[2]! };
}

export function inferEvidenceType(title: string): string | null {
  return /evidencia\s+(?:de\s+)?(conocimiento|desempeño|producto)/i.exec(title)?.[1]?.toLowerCase() ?? null;
}

const PHASES: readonly [RegExp, string][] = [
  [/\ban[aá]lisis\b/i, "Análisis"],
  [/\bplaneaci[oó]n\b/i, "Planeación"],
  [/\bejecuci[oó]n\b/i, "Ejecución"],
  [/\bevaluaci[oó]n\b/i, "Evaluación"],
];

/** La fase sale de la sección que contiene la actividad («Fase 2. Planeación»), nunca del título suelto. */
export function inferPhase(sectionPath: readonly string[]): Inferred | null {
  for (const title of sectionPath) {
    if (!/^\s*fase\b/i.test(title)) continue;
    const name = PHASES.find(([re]) => re.test(title.replace(/[\u0300-\u036f]/g, "")))?.[1];
    if (name) return { value: name, confidence: "inferred", evidence: title };
  }
  return null;
}
