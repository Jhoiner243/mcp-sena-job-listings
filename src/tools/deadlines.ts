import { z } from "zod";
import { isPending } from "../domain/submission.ts";
import { customRange, dayKey, dayRange, inRange, plusDays, type DateRange } from "../utils/dates.ts";
import { courseFilter, daySchema, paginate, paging, listShape, summarySchema, taskItemSchema, toItem, type ToolRegistry } from "./shared.ts";

export const weekSchema = z.object({ start: z.string(), end: z.string(), timezone: z.string() });
export const toWeek = (r: DateRange, tz: string) => ({ start: dayKey(r.start, tz), end: dayKey(r.end, tz), timezone: tz });

export function registerDeadlineTools(t: ToolRegistry): void {
  const { tasks, academic, config } = t.core;
  const tz = config.timezone;

  t.query("get_weekly_tasks", {
    title: "Actividades de la semana",
    description:
      "Actividades que vencen en una semana (por defecto la actual, de lunes a domingo en la zona horaria configurada). Aparte devuelve las vencidas de antes y las pendientes sin fecha límite: menciónalas, porque también requieren atención.",
    input: { startDate: daySchema.optional(), endDate: daySchema.optional(), ...courseFilter, includeSubmitted: z.boolean().default(true) },
    output: { week: weekSchema, summary: summarySchema, tasks: z.array(taskItemSchema), overdueFromBefore: z.array(taskItemSchema), pendingWithoutDueDate: z.array(taskItemSchema) },
    run: ({ startDate, endDate, ...filter }) => {
      const range = customRange(tz, startDate, endDate, tasks.now(), academic.preferences().weekStart);
      const p = tasks.period(range, filter);
      return { week: toWeek(range, tz), summary: p.summary, tasks: p.tasks.map(toItem), overdueFromBefore: p.overdueFromBefore.map(toItem), pendingWithoutDueDate: p.pendingWithoutDueDate.map(toItem) };
    },
  });

  t.query("get_upcoming_deadlines", {
    title: "Próximas fechas límite",
    description: "Pendientes con fecha límite futura, de la más cercana a la más lejana. Las de estado desconocido se incluyen marcadas como unknown.",
    input: { days: z.number().int().min(1).max(365).default(30), ...courseFilter, ...paging },
    output: { ...listShape, pendingWithoutDueDate: z.number() },
    run: ({ days, courseId, ...page }) => {
      const now = tasks.now();
      const range = { start: now, end: dayRange(plusDays(now, days, tz), tz).end };
      const all = tasks.snapshot(courseId).tasks;
      return {
        ...paginate(all.filter((x) => x.dueDate && inRange(new Date(x.dueDate), range) && (isPending(x.status) || x.status === "unknown")), page),
        pendingWithoutDueDate: all.filter((x) => isPending(x.status) && x.dueDate === null).length,
      };
    },
  });

  t.query("get_today_tasks", {
    title: "Para hoy",
    description: "Lo que requiere atención hoy: lo que vence hoy, lo reabierto y lo vencido sin entregar.",
    input: { ...courseFilter },
    output: { date: z.string(), dueToday: z.array(taskItemSchema), reopened: z.array(taskItemSchema), overdue: z.array(taskItemSchema) },
    run: ({ courseId }) => {
      const now = tasks.now();
      const today = dayRange(now, tz);
      const open = tasks.snapshot(courseId).tasks.filter((x) => isPending(x.status) || x.status === "unknown");
      const isToday = (d: string | null) => d !== null && inRange(new Date(d), today);
      const dueToday = open.filter((x) => isToday(x.dueDate));
      const rest = open.filter((x) => !isToday(x.dueDate));
      return { date: dayKey(now, tz), dueToday: dueToday.map(toItem), reopened: rest.filter((x) => x.status === "reopened").map(toItem), overdue: rest.filter((x) => x.status === "overdue").map(toItem) };
    },
  });

  t.query("get_task_calendar", {
    title: "Calendario de entregas",
    description: "Fechas límite agrupadas por día. Por defecto, las próximas cuatro semanas. Las pendientes sin fecha van aparte: no les asignes una.",
    input: { startDate: daySchema.optional(), endDate: daySchema.optional(), ...courseFilter, includeSubmitted: z.boolean().default(false) },
    output: { range: weekSchema, days: z.array(z.object({ date: z.string(), tasks: z.array(taskItemSchema) })), pendingWithoutDueDate: z.array(taskItemSchema) },
    run: ({ startDate, endDate, ...filter }) => {
      const now = tasks.now();
      const range = customRange(tz, startDate ?? (endDate ? undefined : dayKey(now, tz)), endDate ?? (startDate ? undefined : dayKey(plusDays(now, 27, tz), tz)), now);
      const p = tasks.period(range, filter);
      const days = new Map<string, z.infer<typeof taskItemSchema>[]>();
      for (const x of p.tasks) {
        const key = x.dueDate!.slice(0, 10);
        days.set(key, [...(days.get(key) ?? []), toItem(x)]);
      }
      return { range: toWeek(range, tz), days: [...days].map(([date, list]) => ({ date, tasks: list })), pendingWithoutDueDate: p.pendingWithoutDueDate.map(toItem) };
    },
  });
}
