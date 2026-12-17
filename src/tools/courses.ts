import { z } from "zod";
import { courseSchema } from "../domain/course.ts";
import { inferredSchema } from "../domain/provenance.ts";
import { guideSchema } from "../services/document-service.ts";
import { summarize } from "../services/task-service.ts";
import { idSchema, listShape, paginate, paging, summarySchema, type ToolRegistry } from "./shared.ts";

export function registerCourseTools(t: ToolRegistry): void {
  const { tasks, courses, activities, documents } = t.core;

  t.query("get_my_courses", {
    title: "Mis cursos",
    description: "Lista todos los cursos de Zajuna del estudiante con ficha, estado y un resumen de entregas por curso.",
    input: {},
    output: { total: z.number(), courses: z.array(courseSchema.extend({ summary: summarySchema })) },
    run: () => {
      const list = courses.list().map((c) => ({ ...c, summary: summarize(tasks.snapshot(c.id).tasks) }));
      return { total: list.length, courses: list };
    },
  });

  t.query("get_course_details", {
    title: "Detalle de un curso",
    description: "Información de un curso: ficha, fechas, fases y resumen de entregas.",
    input: { courseId: idSchema },
    output: {
      course: courseSchema,
      summary: summarySchema,
      notVisibleActivities: z.number().describe("Tareas en secciones que Zajuna todavía no muestra al aprendiz"),
      phases: z.array(z.object({ name: z.string(), summary: summarySchema })),
    },
    run: ({ courseId }) => {
      const course = tasks.requireCourse(courseId);
      const snap = tasks.snapshot(course.id);
      const names = [...new Set(snap.tasks.map((x) => x.projectPhase).filter((x) => x !== null))];
      return {
        course,
        summary: summarize(snap.tasks),
        notVisibleActivities: snap.notVisible.length,
        phases: names.map((name) => ({ name, summary: summarize(snap.tasks.filter((x) => x.projectPhase === name)) })),
      };
    },
  });

  t.query("get_course_activities", {
    title: "Actividades de un curso",
    description: "Actividades evaluables de un curso con su estado de entrega. Se puede filtrar por fase del proyecto (Análisis, Planeación, Ejecución, Evaluación).",
    input: { courseId: idSchema, projectPhase: z.enum(["Análisis", "Planeación", "Ejecución", "Evaluación"]).optional(), ...paging },
    output: listShape,
    run: ({ courseId, projectPhase, ...page }) =>
      paginate(tasks.snapshot(courseId).tasks.filter((x) => !projectPhase || x.projectPhase === projectPhase), page),
  });

  t.query("get_training_information", {
    title: "Información de formación",
    description: "Programa, ficha, fases, competencias y resultados de aprendizaje (RAP). Los nombres salen de las guías de aprendizaje oficiales enlazadas en el curso; la primera consulta puede tardar unos segundos.",
    input: { courseId: idSchema.optional() },
    output: {
      courses: z.array(z.object({
        courseId: z.string(),
        name: z.string(),
        programName: inferredSchema.nullable(),
        trainingGroup: inferredSchema.nullable(),
        phases: z.array(z.string()),
        competenceCodes: z.array(z.object({ code: z.string(), activities: z.number(), pending: z.number() })),
        learningOutcomes: z.array(inferredSchema),
        guides: z.array(guideSchema).describe("Competencias y resultados de aprendizaje que declara cada guía oficial visible"),
        warnings: z.array(z.string()),
      })),
      note: z.string(),
    },
    run: async ({ courseId }) => {
      const list = courseId ? [tasks.requireCourse(courseId)] : courses.list();
      return {
        courses: await Promise.all(list.map(async (c) => {
          const visible = activities.list(c.id).map((r) => r.activity).filter((a) => a.visibility !== "section_not_visible");
          const status = new Map(tasks.snapshot(c.id).tasks.map((x) => [x.activityId, x]));
          const codes = new Map<string, { activities: number; pending: number }>();
          for (const a of visible) {
            const task = status.get(a.id);
            if (!a.competence || !task) continue;
            const entry = codes.get(a.competence.value) ?? { activities: 0, pending: 0 };
            entry.activities++;
            if (summarize([task]).pending) entry.pending++;
            codes.set(a.competence.value, entry);
          }
          const outcomes = new Map(visible.flatMap((a) => (a.learningOutcome ? [[a.learningOutcome.value, a.learningOutcome] as const] : [])));
          return {
            courseId: c.id,
            name: c.name,
            programName: c.programName,
            trainingGroup: c.trainingGroup,
            phases: [...new Set(visible.flatMap((a) => (a.projectPhase ? [a.projectPhase.value] : [])))],
            competenceCodes: [...codes].map(([code, v]) => ({ code, ...v })),
            learningOutcomes: [...outcomes.values()],
            ...(await documents.guides(c.id)),
          };
        })),
        note: "Las competencias y resultados proceden de las guías visibles en el curso. No indican si ya fueron aprobados: ese juicio se consulta en SOFIA Plus.",
      };
    },
  });
}
