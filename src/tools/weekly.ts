import { z } from "zod";
import type { Task } from "../domain/deadline.ts";
import { isPending } from "../domain/submission.ts";
import { listChanges } from "../repositories/changes.ts";
import { summarize } from "../services/task-service.ts";
import { buildPlan, estimate, preferencesSchema, prioritySchema, rank, type PlannedTask, type Preferences } from "../services/weekly-planner.ts";
import { customRange, weekRange } from "../utils/dates.ts";
import { toWeek, weekSchema } from "./deadlines.ts";
import { courseFilter, daySchema, summarySchema, taskItemSchema, toItem, type ToolRegistry } from "./shared.ts";

const plannedSchema = taskItemSchema.extend({ priority: prioritySchema });
const toPlanned = (t: PlannedTask) => ({ ...toItem(t), priority: t.priority });

/** Entradas opcionales: valen solo para esta consulta. set_study_preferences las guarda. */
const overrides = {
  availability: preferencesSchema.shape.availability.unwrap().optional().describe("Horas libres por día, p. ej. {\"monday\": 2}. Pregúntalas al estudiante; no las supongas"),
  hoursByActivity: preferencesSchema.shape.hoursByActivity.unwrap().optional().describe("Horas estimadas por activityId, dadas por el estudiante"),
  hoursByType: preferencesSchema.shape.hoursByType.unwrap().optional().describe("Horas estimadas por tipo (assign, quiz, forum), dadas por el estudiante"),
};
type Overrides = { [K in keyof typeof overrides]?: z.output<(typeof overrides)[K]> };

const mergePrefs = (p: Preferences, o: Overrides): Preferences => ({
  weekStart: p.weekStart,
  availability: o.availability ?? p.availability,
  hoursByActivity: { ...p.hoursByActivity, ...o.hoursByActivity },
  hoursByType: { ...p.hoursByType, ...o.hoursByType },
});

export function weeklySummary(t: ToolRegistry["core"], courseId?: string) {
  const tz = t.config.timezone;
  const range = weekRange(t.tasks.now(), tz, t.academic.preferences().weekStart);
  const p = t.tasks.period(range, { courseId });
  const prefs = t.academic.preferences();
  const open = t.tasks.snapshot(courseId).tasks;
  return {
    week: toWeek(range, tz),
    summary: p.summary,
    overdueFromBefore: p.overdueFromBefore.length,
    pendingWithoutDueDate: p.pendingWithoutDueDate.length,
    overall: summarize(open),
    tasks: p.tasks.map(toItem),
    topPriorities: rank(open, prefs).slice(0, 5).map(toPlanned),
  };
}

export function registerPlanningTools(t: ToolRegistry): void {
  const { tasks, academic, config, courses, db } = t.core;
  const tz = config.timezone;

  t.query("get_weekly_summary", {
    title: "Resumen semanal",
    description: "Resumen de la semana actual: qué vence, qué quedó vencido, qué no tiene fecha y las cinco prioridades principales.",
    input: { ...courseFilter },
    output: { week: weekSchema, summary: summarySchema, overdueFromBefore: z.number(), pendingWithoutDueDate: z.number(), overall: summarySchema, tasks: z.array(taskItemSchema), topPriorities: z.array(plannedSchema) },
    run: ({ courseId }) => weeklySummary(t.core, courseId),
  });

  t.query("generate_weekly_plan", {
    title: "Plan de estudio",
    description:
      "Ordena los pendientes por prioridad y los reparte en los días de la semana. Solo asigna horas si el estudiante indicó disponibilidad y estimaciones; lo que falte aparece en missingInputs. No inventes horas ni fechas.",
    input: { startDate: daySchema.optional(), endDate: daySchema.optional(), ...courseFilter, maxTasks: z.number().int().min(1).max(30).default(10), ...overrides },
    output: {
      week: weekSchema,
      tasks: z.array(plannedSchema),
      days: z.array(z.object({ date: z.string(), availableHours: z.number().nullable(), blocks: z.array(z.object({ activityId: z.string(), title: z.string(), hours: z.number().nullable(), dueDate: z.string().nullable() })) })),
      unscheduled: z.array(z.object({ activityId: z.string(), title: z.string(), reason: z.string() })),
      missingInputs: z.array(z.string()),
      notIncluded: z.number().describe("Pendientes que quedaron fuera por maxTasks"),
    },
    run: ({ startDate, endDate, courseId, maxTasks, ...o }) => {
      const prefs = mergePrefs(academic.preferences(), o);
      const range = customRange(tz, startDate, endDate, tasks.now(), prefs.weekStart);
      const all = rank(tasks.snapshot(courseId).tasks, prefs);
      const chosen = all.slice(0, maxTasks);
      return { week: toWeek(range, tz), tasks: chosen.map(toPlanned), ...buildPlan(chosen, range, tasks.now(), tz, prefs), notIncluded: all.length - chosen.length };
    },
  });

  t.query("get_next_priority", {
    title: "Qué hacer primero",
    description: "La actividad que conviene hacer primero, con el motivo, y las tres siguientes.",
    input: { ...courseFilter },
    output: { next: plannedSchema.nullable(), then: z.array(plannedSchema), unknownCount: z.number() },
    run: ({ courseId }) => {
      const all = tasks.snapshot(courseId).tasks;
      const [next, ...rest] = rank(all, academic.preferences()).slice(0, 4).map(toPlanned);
      return { next: next ?? null, then: rest, unknownCount: summarize(all).unknown };
    },
  });

  t.query("estimate_workload", {
    title: "Carga de trabajo",
    description: "Suma las horas estimadas por el estudiante para sus pendientes. Las actividades sin estimación se cuentan aparte: no les inventes una duración.",
    input: { ...courseFilter, hoursByActivity: overrides.hoursByActivity, hoursByType: overrides.hoursByType },
    output: { pendingTasks: z.number(), estimatedTasks: z.number(), estimatedHours: z.number().nullable(), withoutEstimate: z.array(z.object({ activityId: z.string(), title: z.string(), type: z.string() })), method: z.string() },
    run: ({ courseId, ...o }) => {
      const prefs = mergePrefs(academic.preferences(), o);
      const pending = tasks.snapshot(courseId).tasks.filter((x) => isPending(x.status));
      const known = pending.map((x) => estimate(x, prefs)).filter((x) => x !== null);
      return {
        pendingTasks: pending.length,
        estimatedTasks: known.length,
        estimatedHours: known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100 : null,
        withoutEstimate: pending.filter((x) => estimate(x, prefs) === null).map(({ activityId, title, type }) => ({ activityId, title, type })),
        method: "Suma de estimaciones del estudiante: primero por actividad y, si no hay, por tipo.",
      };
    },
  });

  const progressShape = z.object({ name: z.string(), summary: summarySchema });
  t.query("get_academic_progress", {
    title: "Progreso académico",
    description: "Progreso observable: entregas por curso y fase, y cambios recientes. No es una evaluación oficial; los juicios definitivos están en SOFIA Plus.",
    input: { ...courseFilter, changesSinceDays: z.number().int().min(1).max(90).default(14) },
    output: {
      overall: summarySchema,
      courses: z.array(progressShape.extend({ courseId: z.string(), platformProgressPercent: z.number().nullable(), phases: z.array(progressShape), notVisibleActivities: z.number() })),
      recentChanges: z.array(z.object({ title: z.string(), field: z.string(), oldValue: z.string().nullable(), newValue: z.string().nullable(), observedAt: z.string() })),
    },
    run: ({ courseId, changesSinceDays }) => {
      const list = courseId ? [tasks.requireCourse(courseId)] : courses.list();
      const all: Task[] = [];
      const perCourse = list.map((c) => {
        const { tasks: own, notVisible } = tasks.snapshot(c.id);
        all.push(...own);
        const phases = [...new Set(own.map((x) => x.projectPhase).filter((x) => x !== null))];
        return { courseId: c.id, name: c.name, summary: summarize(own), platformProgressPercent: c.progressPercent, notVisibleActivities: notVisible.length, phases: phases.map((name) => ({ name, summary: summarize(own.filter((x) => x.projectPhase === name)) })) };
      });
      const titles = new Map(all.map((x) => [x.activityId, x.title]));
      const since = new Date(tasks.now().getTime() - changesSinceDays * 86_400_000).toISOString();
      const first = db.sql.prepare("SELECT MIN(observed_at) AS at FROM changes").get() as { at: string | null };
      return {
        overall: summarize(all),
        courses: perCourse,
        // La primera sincronización «crea» todo: no es una novedad para el estudiante.
        recentChanges: listChanges(db, since, 500).filter((c) => titles.has(c.entityId) && !(c.field === "created" && first.at !== null && Date.parse(c.observedAt) - Date.parse(first.at) < 600_000))
          .slice(0, 50).map((c) => ({ title: titles.get(c.entityId)!, field: c.field, oldValue: c.oldValue, newValue: c.newValue, observedAt: c.observedAt })),
      };
    },
  });

  t.add("set_study_preferences", {
    title: "Preferencias de estudio",
    description: "Guarda en este equipo las horas disponibles por día, las estimaciones de tiempo y el primer día de la semana que indique el estudiante.",
    input: { weekStart: z.enum(["monday", "sunday"]).optional(), ...overrides },
    output: { preferences: preferencesSchema },
    local: "write",
    openWorld: false,
    run: async (patch) => ({ preferences: academic.savePreferences(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))) }),
  });
}
