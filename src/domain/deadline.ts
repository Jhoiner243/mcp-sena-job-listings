import { z } from "zod";
import { provenanceSchema } from "./provenance.ts";
import { submissionStatusSchema } from "./submission.ts";

/** Vista que combina actividad, curso y estado calculado. Es lo que ven las herramientas. */
export const taskSchema = z.object({
  activityId: z.string(),
  title: z.string(),
  type: z.string(),
  evidenceCode: z.string().nullable(),
  courseId: z.string(),
  course: z.string(),
  trainingGroup: z.string().nullable(),
  section: z.string().nullable(),
  projectPhase: z.string().nullable(),
  learningOutcome: z.string().nullable(),
  status: submissionStatusSchema,
  statusReason: z.string().describe("Por qué se clasificó así"),
  pastDue: z.boolean(),
  dueDate: z.string().nullable().describe("Fecha límite con zona horaria local; null = sin fecha confirmada"),
  daysUntilDue: z.number().int().nullable(),
  submittedAt: z.string().nullable(),
  grade: z.string().nullable(),
  url: z.string().nullable(),
  provenance: provenanceSchema,
});
export type Task = z.infer<typeof taskSchema>;
