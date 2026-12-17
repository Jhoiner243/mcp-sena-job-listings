import { TZDate } from "@date-fns/tz";
import { addDays, differenceInCalendarDays, endOfDay, endOfWeek, format, startOfDay, startOfWeek } from "date-fns";
import { AppError } from "./errors.ts";

export type WeekStart = "monday" | "sunday";
export interface DateRange {
  start: Date;
  /** Último instante incluido. */
  end: Date;
}

const at = (date: Date, tz: string) => new TZDate(date.getTime(), tz);
const plain = (d: Date) => new Date(d.getTime());

export const dayKey = (date: Date, tz: string): string => format(at(date, tz), "yyyy-MM-dd");
export const localIso = (date: Date, tz: string): string => format(at(date, tz), "yyyy-MM-dd'T'HH:mm:ssxxx");
export const daysBetween = (from: Date, to: Date, tz: string): number => differenceInCalendarDays(at(to, tz), at(from, tz));
export const plusDays = (date: Date, days: number, tz: string): Date => plain(addDays(at(date, tz), days));

export function dayRange(date: Date, tz: string): DateRange {
  return { start: plain(startOfDay(at(date, tz))), end: plain(endOfDay(at(date, tz))) };
}

export function weekRange(date: Date, tz: string, weekStart: WeekStart = "monday"): DateRange {
  const weekStartsOn = weekStart === "monday" ? 1 : 0;
  return { start: plain(startOfWeek(at(date, tz), { weekStartsOn })), end: plain(endOfWeek(at(date, tz), { weekStartsOn })) };
}

/** Convierte YYYY-MM-DD en la medianoche local; rechaza fechas inexistentes como 2026-02-30. */
export function parseDay(value: string, tz: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    const d = new TZDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), tz);
    if (format(d, "yyyy-MM-dd") === value) return plain(d);
  }
  throw new AppError("INVALID_INPUT", `La fecha «${value}» no es válida. Usa el formato AAAA-MM-DD.`);
}

export function customRange(tz: string, startDate?: string, endDate?: string, now = new Date(), weekStart: WeekStart = "monday"): DateRange {
  if (!startDate && !endDate) return weekRange(now, tz, weekStart);
  const start = startDate ? parseDay(startDate, tz) : weekRange(parseDay(endDate!, tz), tz, weekStart).start;
  const end = endDate ? dayRange(parseDay(endDate, tz), tz).end : plain(endOfDay(addDays(at(start, tz), 6)));
  if (end < start) throw new AppError("INVALID_INPUT", "La fecha final es anterior a la inicial.");
  if (daysBetween(start, end, tz) > 366) throw new AppError("INVALID_INPUT", "El rango no puede superar un año.");
  return { start, end };
}

export const inRange = (date: Date, r: DateRange): boolean => date >= r.start && date <= r.end;

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Fechas de Moodle en español: «miércoles, 17 de diciembre de 2026, 23:59» o con «11:59 PM». */
export function parseSpanishDate(text: string, tz: string): Date | null {
  const m = /(\d{1,2})\s+(?:de\s+)?([a-záéíóú]{3,})\.?\s+(?:de\s+)?(\d{4}),?\s+(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s*m\.?)?/i.exec(text.replace(/ /g, " "));
  if (!m) return null;
  const name = m[2]!.toLowerCase();
  const month = MONTHS.findIndex((x) => name.startsWith(x) || (x === "sep" && name.startsWith("set")));
  let hour = Number(m[4]);
  const minute = Number(m[5]);
  if (m[6]) hour = (hour % 12) + (m[6].toLowerCase() === "p" ? 12 : 0);
  const day = Number(m[1]);
  if (month < 0 || hour > 23 || minute > 59) return null;
  const d = new TZDate(Number(m[3]), month, day, hour, minute, tz);
  return d.getDate() === day ? plain(d) : null;
}
