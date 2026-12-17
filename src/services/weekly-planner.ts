import { z } from "zod";
import type { Task } from "../domain/deadline.ts";
import { isPending } from "../domain/submission.ts";
import { dayKey, daysBetween, plusDays, type DateRange } from "../utils/dates.ts";

export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const hours = z.number().min(0).max(16);

export const preferencesSchema = z.object({
  weekStart: z.enum(["monday", "sunday"]).default("monday"),
  availability: z.partialRecord(z.enum(DAYS), hours).default({}).describe("Horas de estudio por día"),
  hoursByType: z.record(z.string().max(40), z.number().positive().max(100)).default({}).describe("Horas estimadas por tipo de actividad, p. ej. {\"assign\": 3}"),
  hoursByActivity: z.record(z.string().max(80), z.number().positive().max(100)).default({}).describe("Horas estimadas por activityId"),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const prioritySchema = z.object({
  level: z.enum(["high", "medium", "low"]),
  urgency: z.enum(["due_soon", "overdue", "reopened", "reopened_graded", "this_week", "later", "no_date"]),
  importance: z.enum(["evidence", "other"]).describe("evidence = lleva código de evidencia. Zajuna no publica el peso de cada actividad"),
  estimatedHours: z.number().nullable().describe("null = sin estimación del estudiante"),
  reason: z.string(),
});
export type Priority = z.infer<typeof prioritySchema>;
export type PlannedTask = Task & { priority: Priority };

const URGENCY_RANK: Record<Priority["urgency"], number> = { due_soon: 0, reopened: 1, overdue: 2, reopened_graded: 3, this_week: 4, later: 5, no_date: 6 };

export function estimate(task: Task, p: Preferences): number | null {
  return p.hoursByActivity[task.activityId] ?? p.hoursByType[task.type] ?? null;
}

export function prioritize(task: Task, p: Preferences): Priority {
  const d = task.daysUntilDue;
  const importance = task.evidenceCode ? "evidence" : "other";
  const make = (level: Priority["level"], urgency: Priority["urgency"], reason: string): Priority =>
    ({ level, urgency, importance, estimatedHours: estimate(task, p), reason });
  if (d !== null && d >= 0 && d <= 2 && !task.pastDue) {
    return make("high", "due_soon", d === 0 ? "Vence hoy y todavía se puede entregar a tiempo." : `Vence en ${d} día${d === 1 ? "" : "s"} y todavía se puede entregar a tiempo.`);
  }
  if (task.status === "reopened") {
    return task.grade
      ? make("medium", "reopened_graded", `Fue reabierta, pero ya tiene la calificación ${task.grade}: confirma con tu instructor si debes volver a entregar.`)
      : make("high", "reopened", "Fue reabierta: Zajuna permite un nuevo intento.");
  }
  if (task.status === "overdue") return make("high", "overdue", `Venció hace ${Math.abs(d ?? 0)} día(s). Confirma con tu instructor si aún la recibe.`);
  if (d === null) return make("low", "no_date", "Está pendiente y Zajuna no muestra fecha límite.");
  if (d <= 7) return make("medium", "this_week", `Vence en ${d} días.`);
  return make("low", "later", `Vence en ${d} días.`);
}

/** Orden: lo que aún llega a tiempo, lo reabierto, lo vencido (más reciente primero) y el resto por fecha. */
export function rank(tasks: readonly Task[], p: Preferences): PlannedTask[] {
  return tasks
    .filter((t) => isPending(t.status))
    .map((t) => ({ ...t, priority: prioritize(t, p) }))
    .sort((a, b) => {
      const u = URGENCY_RANK[a.priority.urgency] - URGENCY_RANK[b.priority.urgency];
      if (u) return u;
      const da = a.dueDate ? Date.parse(a.dueDate) : 0;
      const db = b.dueDate ? Date.parse(b.dueDate) : 0;
      const byDate = a.priority.urgency === "overdue" ? db - da : da - db;
      return byDate || Number(b.priority.importance === "evidence") - Number(a.priority.importance === "evidence") || a.title.localeCompare(b.title, "es");
    });
}

export interface PlanBlock {
  activityId: string;
  title: string;
  hours: number | null;
  dueDate: string | null;
}
export interface PlanDay {
  date: string;
  availableHours: number | null;
  blocks: PlanBlock[];
}
export interface WeeklyPlan {
  days: PlanDay[];
  unscheduled: { activityId: string; title: string; reason: string }[];
  missingInputs: string[];
}

/**
 * Reparte tareas en los días que quedan del rango, sin pasar nunca de su fecha límite.
 * Solo asigna horas si el estudiante dio disponibilidad y estimación; si no, sugiere el día y deja las horas en null.
 */
export function buildPlan(ranked: readonly PlannedTask[], range: DateRange, now: Date, tz: string, p: Preferences): WeeklyPlan {
  const hasAvailability = Object.keys(p.availability).length > 0;
  const first = now > range.start ? now : range.start;
  const count = now > range.end ? 0 : daysBetween(first, range.end, tz) + 1;
  const days = Array.from({ length: count }, (_, i) => {
    const key = dayKey(plusDays(first, i, tz), tz);
    const weekday = DAYS[(new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7]!;
    const available = hasAvailability ? (p.availability[weekday] ?? 0) : null;
    return { date: key, availableHours: available, blocks: [] as PlanBlock[], free: available ?? 0 };
  });
  const unscheduled: WeeklyPlan["unscheduled"] = [];

  for (const t of ranked) {
    const skip = (reason: string) => void unscheduled.push({ activityId: t.activityId, title: t.title, reason });
    const limit = t.dueDate && !t.pastDue ? t.dueDate.slice(0, 10) : "9999";
    const options = days.filter((d) => d.date <= limit && (!hasAvailability || d.availableHours! > 0));
    if (options.length === 0) {
      skip(days.length === 0 ? "El periodo ya terminó." : "No tienes disponibilidad antes de su fecha límite.");
      continue;
    }
    let left = t.priority.estimatedHours;
    const block = (h: number | null): PlanBlock => ({ activityId: t.activityId, title: t.title, hours: h, dueDate: t.dueDate });
    if (hasAvailability && left !== null) {
      if (options.reduce((sum, d) => sum + d.free, 0) < left - 1e-9) {
        skip(`Necesita ${left} h y no queda suficiente tiempo libre${limit === "9999" ? " en el periodo" : " antes de su fecha límite"}.`);
        continue;
      }
      for (const d of options) {
        const h = Math.min(d.free, left);
        if (h <= 0) continue;
        d.free -= h;
        left = Math.round((left - h) * 100) / 100;
        d.blocks.push(block(Math.round(h * 100) / 100));
        if (left <= 0) break;
      }
    } else {
      options.reduce((best, d) => (d.blocks.length < best.blocks.length ? d : best)).blocks.push(block(null));
    }
  }

  const missingInputs: string[] = [];
  if (!hasAvailability) missingInputs.push("Horas disponibles por día");
  const unknown = ranked.filter((t) => t.priority.estimatedHours === null).length;
  if (unknown) missingInputs.push(`Tiempo estimado de ${unknown} actividad(es)`);
  return { days: days.map(({ free: _free, ...d }) => d), unscheduled, missingInputs };
}
