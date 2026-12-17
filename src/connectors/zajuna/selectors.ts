/**
 * Marcadores comprobados en Zajuna el 2026-12-17 con una cuenta de aprendiz (ver docs/ZAJUNA_API_RESEARCH.md).
 * Son atributos e identificadores del núcleo de Moodle, no clases visuales del tema.
 */
export const SEL = {
  main: "#region-main",
  module: (cmid: string) => `#module-${cmid}`,
  anyModule: '[id^="module-"]',
  activityDates: '[data-region="activity-dates"]',
  intro: "#intro",
  indexTable: `#region-main table.generaltable`,
  submissionTable: ".submissionstatustable table",
  gradeTable: "table.user-grade",
  gradeName: ".column-itemname",
  gradeValue: ".column-lettergrade, .column-grade",
  gradeFeedback: ".column-feedback",
  quizInfo: ".quizinfo",
  quizAttempts: "table.quizattemptsummary",
} as const;

export const normalize = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

export type PlatformStatus = "none" | "draft" | "submitted" | "reopened" | "unknown";

const STATUS_TEXT: Readonly<Record<string, PlatformStatus>> = {
  "enviado para calificar": "submitted",
  "borrador (no enviado)": "draft",
  reabierto: "reopened",
  "no entregado": "none",
  "sin entrega": "none",
  "todavia no se han realizado envios": "none",
};

/** Un texto desconocido da «unknown»: nunca se adivina. */
export const statusFromText = (text: string): PlatformStatus => STATUS_TEXT[normalize(text)] ?? "unknown";

const START_LABELS = ["apertura", "abrio", "abre"];
const DUE_LABELS = ["cierre", "cerro", "cierra", "vencimiento"];
export function dateLabel(label: string): "start" | "due" | null {
  const l = normalize(label).replace(/:$/, "");
  return START_LABELS.includes(l) ? "start" : DUE_LABELS.includes(l) ? "due" : null;
}
