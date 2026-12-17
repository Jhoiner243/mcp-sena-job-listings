import { z } from "zod";
import { provenanceSchema } from "./provenance.ts";

export const submissionStatusSchema = z.enum(["not_submitted", "draft", "submitted", "graded", "reopened", "overdue", "unknown"]);
export type SubmissionStatus = z.infer<typeof submissionStatusSchema>;

/** Lo que la plataforma muestra, sin interpretar. Es lo que se persiste. */
export const submissionSchema = z.object({
  attempt: z.number().int().min(1),
  attemptsAllowed: z.number().int().nullable(),
  platformStatus: z.enum(["none", "draft", "submitted", "reopened", "unknown"]),
  graded: z.boolean().nullable().describe("null = Zajuna no muestra si hay calificación"),
  grade: z.string().nullable().describe("Calificación tal como la muestra Zajuna (número o juicio A/D)"),
  feedback: z.string().nullable(),
  submittedAt: z.string().nullable(),
  lastUpdatedAt: z.string().nullable(),
  provenance: provenanceSchema,
});
export type Submission = z.infer<typeof submissionSchema>;

export interface Classification {
  status: SubmissionStatus;
  pastDue: boolean;
  reason: string;
}

/**
 * Única regla de estados del sistema. El vencimiento se calcula al consultar (depende de la hora),
 * y solo se afirma cuando la plataforma confirmó que la entrega no se completó.
 */
export function classify(submission: Submission | null, dueDate: string | null, now: Date): Classification {
  const pastDue = dueDate !== null && new Date(dueDate) < now;
  const result = (status: SubmissionStatus, reason: string): Classification => ({ status, pastDue, reason });

  if (!submission) return result("unknown", "Todavía no se ha consultado el estado de entrega en Zajuna.");
  const seen = submission.provenance.evidence ? ` Zajuna muestra: «${submission.provenance.evidence}».` : "";

  if (submission.platformStatus === "reopened") {
    const kept = submission.graded ? ` Conserva una calificación registrada (${submission.grade}): confirma con tu instructor si debes volver a entregar.` : "";
    return result("reopened", `La entrega fue reabierta y admite un nuevo intento.${kept}${seen}`);
  }
  if (submission.graded) {
    const note = submission.platformStatus === "none" ? " aunque no consta un envío" : submission.platformStatus === "draft" ? " aunque la entrega sigue en borrador" : "";
    return result("graded", `Hay una calificación registrada${note}.${seen}`);
  }
  switch (submission.platformStatus) {
    case "submitted":
      return result("submitted", `Zajuna confirma el envío.${seen}`);
    case "draft":
      return pastDue
        ? result("overdue", `Hay un borrador sin enviar y la fecha límite ya pasó.${seen}`)
        : result("draft", `Hay un borrador sin enviar.${seen}`);
    case "none":
      return pastDue
        ? result("overdue", `No hay entrega registrada y la fecha límite ya pasó. Esto no implica que ya no se pueda entregar.${seen}`)
        : result("not_submitted", dueDate ? `No hay entrega registrada.${seen}` : `No hay entrega registrada y Zajuna no muestra fecha límite.${seen}`);
    default:
      return result("unknown", `Zajuna no muestra información suficiente para confirmar el estado.${seen}`);
  }
}

const PENDING: ReadonlySet<SubmissionStatus> = new Set(["not_submitted", "draft", "reopened", "overdue"]);
export const isPending = (s: SubmissionStatus): boolean => PENDING.has(s);
export const isCompleted = (s: SubmissionStatus): boolean => s === "submitted" || s === "graded";
