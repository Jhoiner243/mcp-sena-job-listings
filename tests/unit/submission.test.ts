import { describe, expect, it } from "vitest";
import { classify, isPending, type Submission } from "../../src/domain/submission.ts";

const now = new Date("2026-12-17T17:00:00Z");
const past = "2026-12-01T04:59:00.000Z";
const future = "2026-12-20T04:59:00.000Z";
const sub = (platformStatus: Submission["platformStatus"], extra: Partial<Submission> = {}): Submission => ({
  attempt: 1, attemptsAllowed: null, platformStatus, graded: false, grade: null, feedback: null, submittedAt: null, lastUpdatedAt: null,
  provenance: { source: "browser", observedAt: now.toISOString(), confidence: "confirmed", evidence: "texto visto" }, ...extra,
});

describe("classify", () => {
  it.each([
    ["sin consultar", null, past, "unknown"],
    ["estado desconocido y vencida", sub("unknown"), past, "unknown"],
    ["no entregada a tiempo", sub("none"), future, "not_submitted"],
    ["no entregada y vencida", sub("none"), past, "overdue"],
    ["no entregada sin fecha", sub("none"), null, "not_submitted"],
    ["borrador a tiempo", sub("draft"), future, "draft"],
    ["borrador vencido", sub("draft"), past, "overdue"],
    ["entregada y vencida", sub("submitted"), past, "submitted"],
    ["entregada sin dato de nota", sub("submitted", { graded: null }), past, "submitted"],
    ["calificada", sub("submitted", { graded: true, grade: "A" }), past, "graded"],
    ["borrador calificado (caso real)", sub("draft", { graded: true, grade: "A" }), past, "graded"],
    ["reabierta con nota previa (caso real)", sub("reopened", { graded: true, grade: "D" }), past, "reopened"],
  ] as const)("%s", (_n, s, due, expected) => {
    expect(classify(s, due, now).status).toBe(expected);
  });

  it("un estado desconocido nunca es pendiente", () => expect(isPending("unknown")).toBe(false));
  it("vence en el instante exacto, no antes", () => {
    expect(classify(sub("none"), now.toISOString(), now).status).toBe("not_submitted");
    expect(classify(sub("none"), now.toISOString(), new Date(now.getTime() + 1)).status).toBe("overdue");
  });
  it("explica la clasificación con el texto de Zajuna", () => expect(classify(sub("none"), past, now).reason).toContain("texto visto"));
});
