import { describe, expect, it } from "vitest";
import { customRange, dayKey, parseDay, parseSpanishDate, weekRange } from "../../src/utils/dates.ts";

const tz = "America/Bogota";
const key = (r: { start: Date; end: Date }) => [dayKey(r.start, tz), dayKey(r.end, tz)];

describe("fechas", () => {
  it("la semana va de lunes a domingo en Bogotá", () => expect(key(weekRange(new Date("2026-12-17T17:00:00Z"), tz))).toEqual(["2026-12-14", "2026-12-20"]));
  it("el domingo por la noche en Bogotá sigue en la misma semana aunque en UTC ya sea lunes", () =>
    expect(key(weekRange(new Date("2026-12-21T03:00:00Z"), tz))).toEqual(["2026-12-14", "2026-12-20"]));
  it("cruza el fin de año", () => expect(key(weekRange(new Date("2026-12-31T17:00:00Z"), tz))).toEqual(["2026-12-28", "2027-01-03"]));
  it("permite empezar en domingo", () => expect(key(weekRange(new Date("2026-12-17T17:00:00Z"), tz, "sunday"))).toEqual(["2026-12-13", "2026-12-19"]));
  it("el resultado no depende de la zona del equipo", () => expect(weekRange(new Date("2026-12-17T17:00:00Z"), tz).start.toISOString()).toBe("2026-12-14T05:00:00.000Z"));

  it.each([
    ["viernes, 19 de diciembre de 2025, 23:59", "2025-12-20T04:59:00.000Z"],
    ["sábado, 15 de agosto de 2026, 23:59", "2026-08-16T04:59:00.000Z"],
    ["9 de septiembre de 2026, 11:15 PM", "2026-09-10T04:15:00.000Z"],
    ["1 de mayo de 2026, 12:05 a. m.", "2026-05-01T05:05:00.000Z"],
  ])("lee «%s»", (text, iso) => expect(parseSpanishDate(text, tz)?.toISOString()).toBe(iso));
  it.each(["-", "", "31 de febrero de 2026, 10:00", "mañana", "5 de brumario de 2026, 10:00"])("rechaza «%s»", (t) => expect(parseSpanishDate(t, tz)).toBeNull());

  it("rechaza días inexistentes y rangos invertidos", () => {
    expect(() => parseDay("2026-02-30", tz)).toThrow(/no es válida/);
    expect(() => customRange(tz, "2026-12-20", "2026-12-01")).toThrow(/anterior/);
  });
});
