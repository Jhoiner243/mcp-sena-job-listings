import { z } from "zod";
import { activitySchema, effectiveDueDate } from "../domain/activity.ts";
import { evidenceSchema } from "../domain/evidence.ts";
import { classify, isPending, submissionSchema, submissionStatusSchema } from "../domain/submission.ts";
import { courseSchema } from "../domain/course.ts";
import { isDetailModule } from "../services/synchronization-service.ts";
import { summarize } from "../services/task-service.ts";
import { localIso } from "../utils/dates.ts";
import { courseFilter, idSchema, listShape, paginate, paging, summarySchema, taskItemSchema, type ToolRegistry } from "./shared.ts";

export function registerActivityTools(t: ToolRegistry): void {
  const { tasks, activities, academic, config, documents } = t.core;

  t.query("get_all_activities", {
    title: "Todas mis actividades",
    description: "Todas las actividades evaluables de todos los cursos, con su estado. Para contar usa «summary», no la página de resultados.",
    input: { ...courseFilter, status: submissionStatusSchema.optional(), includeNotVisible: z.boolean().default(false).describe("Incluye tareas de secciones que Zajuna aún no muestra al aprendiz"), ...paging },
    output: { ...listShape, summary: summarySchema, notVisibleCount: z.number() },
    run: ({ courseId, status, includeNotVisible, ...page }) => {
      const snap = tasks.snapshot(courseId);
      const all = includeNotVisible ? [...snap.tasks, ...snap.notVisible] : snap.tasks;
      return { ...paginate(all.filter((x) => !status || x.status === status), page), summary: summarize(snap.tasks), notVisibleCount: snap.notVisible.length };
    },
  });

  t.query("get_pending_tasks", {
    title: "Mis pendientes",
    description:
      "Actividades realmente pendientes: no entregadas, en borrador, reabiertas o vencidas sin entregar. No incluye las de estado desconocido (se cuentan en unknownCount). Con includeInstructions=true añade las instrucciones de cada una (de la guía de aprendizaje si está disponible) para poder resumirlas.",
    input: { ...courseFilter, includeInstructions: z.boolean().default(false).describe("Abre cada actividad en Zajuna; máximo 10 por página"), ...paging },
    output: { ...listShape, tasks: z.array(taskItemSchema.extend({ instructions: z.string().nullable().optional(), warning: z.string().optional() })), withoutDueDate: z.number(), unknownCount: z.number(), notVisibleCount: z.number() },
    run: async ({ courseId, includeInstructions, limit, offset }) => {
      const snap = tasks.snapshot(courseId);
      const pending = snap.tasks.filter((x) => isPending(x.status));
      const page = paginate(pending, { limit: includeInstructions ? Math.min(limit, 10) : limit, offset });
      const extra = includeInstructions
        ? await Promise.all(page.tasks.map(async (x) => {
            const { record, warning } = await academic.detail(x.activityId);
            const guide = await documents.guideSection(record).catch(() => null);
            return { ...x, instructions: (guide?.text ?? record.activity.instructions)?.slice(0, 3_000) ?? null, ...(warning ? { warning } : {}) };
          }))
        : page.tasks;
      return {
        ...page,
        tasks: extra,
        withoutDueDate: pending.filter((x) => x.dueDate === null).length,
        unknownCount: snap.tasks.filter((x) => x.status === "unknown").length,
        notVisibleCount: snap.notVisible.length,
      };
    },
  });

  const byStatus = (name: string, title: string, description: string, accept: (s: z.infer<typeof submissionStatusSchema>) => boolean) =>
    t.query(name, {
      title,
      description,
      input: { ...courseFilter, ...paging },
      output: listShape,
      run: ({ courseId, ...page }) => paginate(tasks.snapshot(courseId).tasks.filter((x) => accept(x.status)), page),
    });

  byStatus("get_overdue_tasks", "Vencidas", "Actividades cuya fecha límite pasó y que Zajuna confirma como no entregadas. Vencida no significa que ya no se reciba: eso lo decide el instructor.", (s) => s === "overdue");
  byStatus("get_submitted_tasks", "Entregadas", "Actividades que Zajuna confirma como entregadas o calificadas.", (s) => s === "submitted" || s === "graded");
  byStatus("get_ungraded_tasks", "Entregadas sin calificación", "Actividades entregadas que no tienen una calificación visible en Zajuna.", (s) => s === "submitted");

  t.query("get_activity_details", {
    title: "Detalle de una actividad",
    description:
      "Descripción, fechas, estado, calificación y retroalimentación de una actividad, y por qué se clasificó así. Para las instrucciones completas usa get_evidence_instructions. Consulta la página en Zajuna, que lo registra como una visita. Si solo tienes el código de la evidencia, búscala antes con search_activities.",
    input: { activityId: idSchema },
    output: {
      activity: activitySchema,
      evidence: evidenceSchema.nullable(),
      submission: submissionSchema.nullable(),
      course: courseSchema.pick({ id: true, name: true, trainingGroup: true }),
      status: submissionStatusSchema,
      statusReason: z.string(),
      pastDue: z.boolean(),
      effectiveDueDate: z.string().nullable(),
      relatedMaterials: z.array(z.object({ title: z.string(), type: z.string(), url: z.string().nullable() })).describe("Guías y material de la misma sección o de su guía de aprendizaje"),
      warning: z.string().nullable(),
    },
    run: async ({ activityId }) => {
      const { record, warning } = await academic.detail(activityId);
      const { activity, submission } = record;
      const course = tasks.requireCourse(activity.courseId);
      const due = effectiveDueDate(activity);
      const c = classify(submission, due, tasks.now());
      const guide = /^GA(\d+)-/.exec(activity.evidenceCode?.value ?? "")?.[1];
      const related = activities.list(course.id).map((r) => r.activity).filter((a) =>
        a.id !== activity.id && !isDetailModule(a.type) && a.visibility === "visible" &&
        (a.section === activity.section || (guide !== undefined && new RegExp(`gu[ií]a de aprendizaje ${guide}\\b`, "i").test(`${a.section} ${a.title}`))));
      return {
        activity,
        evidence: activities.evidence(activity.id),
        submission,
        course: { id: course.id, name: course.name, trainingGroup: course.trainingGroup },
        status: c.status,
        statusReason: c.reason,
        pastDue: c.pastDue,
        effectiveDueDate: due ? localIso(new Date(due), config.timezone) : null,
        relatedMaterials: related.slice(0, 15).map((a) => ({ title: a.title, type: a.type, url: a.url })),
        warning: warning ?? (isDetailModule(activity.type) ? null : "El conector no lee las instrucciones de este tipo de actividad: ábrela en Zajuna."),
      };
    },
  });

  t.query("search_activities", {
    title: "Buscar actividades",
    description: "Busca por título, código de evidencia (p. ej. GA4-220501095-AA2), ficha, curso, fase o resultado de aprendizaje. Un código de actividad puede tener varias evidencias (EV01, EV02…).",
    input: { query: z.string().trim().min(2).max(200), ...courseFilter, ...paging },
    output: { ...listShape, tasks: z.array(taskItemSchema) },
    run: ({ query, courseId, ...page }) => paginate(tasks.search(query, courseId), page),
  });
}
