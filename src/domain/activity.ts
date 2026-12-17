import { z } from "zod";
import { inferredSchema, provenanceSchema } from "./provenance.ts";

export const activitySchema = z.object({
  id: z.string(),
  externalId: z.string().describe("Identificador del módulo en Zajuna (cmid)"),
  courseId: z.string(),
  title: z.string(),
  type: z.string().describe("Tipo de módulo: assign, quiz, forum…"),
  section: z.string().nullable(),
  description: z.string().nullable(),
  instructions: z.string().nullable(),
  attachments: z.array(z.string()).describe("Nombres de los archivos adjuntos a las instrucciones"),
  documents: z.array(z.object({ title: z.string(), url: z.string() })).describe("Documentos del SENA enlazados desde la actividad, p. ej. el instrumento de evaluación"),
  evidenceCode: inferredSchema.nullable(),
  competence: inferredSchema.nullable(),
  learningOutcome: inferredSchema.nullable(),
  projectPhase: inferredSchema.nullable(),
  visibility: z.enum(["visible", "section_not_visible", "unknown"])
    .describe("section_not_visible = cuelga de una sección que Zajuna no muestra al aprendiz en el curso; no se cuenta como pendiente"),
  availableFrom: z.string().nullable(),
  dueDate: z.string().nullable().describe("null = Zajuna no mostró fecha límite"),
  extendedDueDate: z.string().nullable().describe("Prórroga individual que muestra Zajuna, si existe"),
  url: z.string().nullable(),
  provenance: provenanceSchema,
});
export type Activity = z.infer<typeof activitySchema>;

/** Un módulo es una tarea si siempre se entrega (tarea, cuestionario) o si Zajuna le pone código, fecha o nota. */
export function isTask(a: Activity, graded: boolean | null): boolean {
  if (a.type === "assign" || a.type === "quiz") return true;
  return a.evidenceCode !== null || a.dueDate !== null || graded !== null;
}

/** La prórroga manda sobre la fecha general solo si es posterior. */
export const effectiveDueDate = (a: Activity): string | null =>
  a.dueDate && a.extendedDueDate && a.extendedDueDate > a.dueDate ? a.extendedDueDate : a.dueDate;
