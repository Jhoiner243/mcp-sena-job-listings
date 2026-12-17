import { describe, expect, it } from "vitest";
import type { Task } from "../../src/domain/deadline.ts";
import { buildPlan, preferencesSchema, rank } from "../../src/services/weekly-planner.ts";
import { weekRange } from "../../src/utils/dates.ts";
import { NOW } from "../fixtures/core.ts";

const tz = "America/Bogota";
const task = (activityId: string, status: Task["status"], dueDate: string | null, daysUntilDue: number | null): Task => ({
  activityId, title: activityId, type: "assign", evidenceCode: null, courseId: "course:1", course: "C", trainingGroup: null, section: null, projectPhase: null, learningOutcome: null,
  status, statusReason: "", pastDue: daysUntilDue !== null && daysUntilDue < 0, dueDate, daysUntilDue, submittedAt: null, grade: null, url: null,
  provenance: { source: "browser", observedAt: NOW.toISOString(), confidence: "confirmed" },
});
const friday = task("viernes", "not_submitted", "2026-12-18T23:59:00-05:00", 1);
const undated = task("sin-fecha", "not_submitted", null, null);
const overdue = task("vencida", "overdue", "2026-11-30T23:59:00-05:00", -17);
const older = task("muy-vencida", "overdue", "2026-04-14T23:59:00-05:00", -247);
const done = task("entregada", "submitted", "2026-12-18T23:59:00-05:00", 1);
const unknown = task("desconocida", "unknown", "2026-12-18T23:59:00-05:00", 1);
const none = preferencesSchema.parse({});

describe("planificador", () => {
  it("prioriza lo que aún llega a tiempo y excluye entregadas y desconocidas", () =>
    expect(rank([undated, older, overdue, done, unknown, friday], none).map((t) => t.activityId)).toEqual(["viernes", "vencida", "muy-vencida", "sin-fecha"]));

  it("sin datos del estudiante no inventa horas y dice qué falta", () => {
    const plan = buildPlan(rank([friday, undated], none), weekRange(NOW, tz), NOW, tz, none);
    expect(plan.days.map((d) => d.date)).toEqual(["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(plan.days.flatMap((d) => d.blocks).every((b) => b.hours === null)).toBe(true);
    expect(plan.missingInputs).toHaveLength(2);
    expect(plan.days.flatMap((d) => d.blocks).find((b) => b.activityId === "sin-fecha")?.dueDate).toBeNull();
  });

  it("reparte horas sin superar la disponibilidad ni la fecha límite", () => {
    const p = preferencesSchema.parse({ availability: { thursday: 2, friday: 2, saturday: 3 }, hoursByActivity: { viernes: 3, "sin-fecha": 4 } });
    const plan = buildPlan(rank([friday, undated], p), weekRange(NOW, tz), NOW, tz, p);
    for (const d of plan.days) expect(d.blocks.reduce((s, b) => s + b.hours!, 0)).toBeLessThanOrEqual(d.availableHours!);
    const blocks = plan.days.flatMap((d) => d.blocks.map((b) => ({ ...b, date: d.date })));
    expect(blocks.filter((b) => b.activityId === "viernes").reduce((s, b) => s + b.hours!, 0)).toBe(3);
    expect(blocks.filter((b) => b.activityId === "viernes").every((b) => b.date <= "2026-12-18")).toBe(true);
    expect(blocks.filter((b) => b.activityId === "sin-fecha").reduce((s, b) => s + b.hours!, 0)).toBe(4);
    expect(plan.missingInputs).toEqual([]);
  });

  it("si no cabe, lo dice en lugar de recortarlo", () => {
    const p = preferencesSchema.parse({ availability: { thursday: 1 }, hoursByType: { assign: 5 } });
    expect(buildPlan(rank([friday], p), weekRange(NOW, tz), NOW, tz, p).unscheduled[0]?.reason).toMatch(/suficiente tiempo/);
  });
});
