import { load, type CheerioAPI } from "cheerio";
import { z } from "zod";
import { cleanText, htmlToText } from "../../security/untrusted.ts";
import { parseSpanishDate } from "../../utils/dates.ts";
import { ParserDriftError } from "../../utils/errors.ts";
import { dateLabel, normalize, SEL, statusFromText, type PlatformStatus } from "./selectors.ts";

const cmidFrom = (href: string | undefined, module?: string): string | null =>
  new RegExp(`/mod/${module ?? "\\w+"}/(?:view|grade)\\.php\\?(?:.*?&)?id=(\\d+)`).exec(href ?? "")?.[1] ?? null;

const iso = (d: Date | null) => d?.toISOString() ?? null;

/* ---------- AJAX ---------- */

export const courseDto = z.object({
  id: z.number().int(),
  fullname: z.string(),
  shortname: z.string().default(""),
  idnumber: z.string().nullish(),
  startdate: z.number().nullish(),
  enddate: z.number().nullish(),
  hidden: z.boolean().nullish(),
  hasprogress: z.boolean().nullish(),
  progress: z.number().nullish(),
  coursecategory: z.string().nullish(),
});
export const coursesDto = z.object({ courses: z.array(courseDto), nextoffset: z.number() });

export const eventsDto = z.object({
  events: z.array(z.object({
    id: z.number(),
    modulename: z.string().nullish(),
    eventtype: z.string().nullish(),
    timesort: z.number(),
    url: z.string().nullish(),
    course: z.object({ id: z.number() }).nullish(),
  })),
});

const stateDto = z.object({
  section: z.array(z.object({
    id: z.coerce.string(),
    number: z.number().nullish(),
    section: z.number().nullish(),
    title: z.string().nullish(),
    parent: z.number().nullish(),
    visible: z.boolean().nullish(),
  })),
  cm: z.array(z.object({
    id: z.coerce.string(),
    name: z.string(),
    sectionid: z.coerce.string(),
    module: z.string(),
    uservisible: z.boolean().nullish(),
    url: z.string().nullish(),
  })),
});

export interface StateModule {
  cmid: string;
  name: string;
  module: string;
  url: string | null;
  section: string | null;
  /** Títulos desde la sección raíz hasta la que contiene la actividad. */
  path: string[];
  visible: boolean;
}

export function parseCourseState(data: unknown): StateModule[] {
  let raw: unknown = data;
  try {
    if (typeof raw === "string") raw = JSON.parse(raw);
  } catch {
    throw new ParserDriftError("estado del curso", "JSON");
  }
  const parsed = stateDto.safeParse(raw);
  if (!parsed.success) throw new ParserDriftError("estado del curso", parsed.error.issues[0]?.path.join(".") ?? "esquema");
  const byId = new Map(parsed.data.section.map((s) => [s.id, s]));
  const byNumber = new Map(parsed.data.section.map((s) => [s.number ?? s.section ?? -1, s]));

  return parsed.data.cm.map((cm) => {
    const path: string[] = [];
    const own = byId.get(cm.sectionid);
    // Si falta un ancestro, Zajuna lo ocultó al aprendiz: sus actividades tampoco se ven en el curso.
    let visible = cm.uservisible !== false && own !== undefined;
    const visited = new Set<string>();
    for (let s = own; s && !visited.has(s.id); ) {
      visited.add(s.id);
      if (s.visible === false) visible = false;
      path.unshift(cleanText(s.title ?? ""));
      if (!s.parent) break;
      const parent = byNumber.get(s.parent);
      if (!parent) visible = false;
      s = parent;
    }
    return { cmid: cm.id, name: cleanText(cm.name), module: cm.module, url: cm.url ?? null, section: own ? cleanText(own.title ?? "") : null, path, visible };
  });
}

/* ---------- HTML ---------- */

export interface ActivityDates {
  availableFrom: string | null;
  dueDate: string | null;
}

function readDates($: CheerioAPI, scope: string, tz: string): ActivityDates {
  const out: ActivityDates = { availableFrom: null, dueDate: null };
  $(`${scope} ${SEL.activityDates}`).first().find("strong").each((_, el) => {
    const kind = dateLabel($(el).text());
    if (!kind) return;
    const raw = $(el).parent().text();
    const date = iso(parseSpanishDate(raw, tz));
    if (!date) throw new ParserDriftError("fechas de actividad", "formato de fecha conocido");
    if (kind === "start") out.availableFrom = date;
    else out.dueDate = date;
  });
  return out;
}

/** Fechas por cmid. Los módulos que no están en la página no aparecen en el mapa (≠ «sin fecha»). */
export function parseCoursePage(html: string, tz: string): Map<string, ActivityDates> {
  const $ = load(html);
  const modules = $(SEL.anyModule);
  if (modules.length === 0 && $(SEL.main).length === 0) throw new ParserDriftError("curso", SEL.main);
  const out = new Map<string, ActivityDates>();
  modules.each((_, el) => {
    const cmid = /^module-(\d+)$/.exec($(el).attr("id") ?? "")?.[1];
    if (cmid) out.set(cmid, readDates($, SEL.module(cmid), tz));
  });
  return out;
}

export interface AssignRow {
  cmid: string;
  dueDate: string | null;
  status: PlatformStatus;
  statusText: string;
  grade: string | null;
}

const gradeOrNull = (text: string): string | null => (text === "" || text === "-" || text === "–" ? null : text);

export function parseAssignIndex(html: string, tz: string): AssignRow[] {
  const $ = load(html);
  const table = $(SEL.indexTable).first();
  if (table.length === 0) {
    // Moodle muestra un aviso, sin tabla, cuando el curso no tiene tareas. Se acepta solo si la página es la correcta.
    if ($(SEL.main).length > 0 && /no hay|there are no/i.test($(SEL.main).text())) return [];
    throw new ParserDriftError("listado de tareas", SEL.indexTable);
  }
  const headers = table.find("tr").first().find("th").map((_, el) => normalize($(el).text())).get();
  const col = (test: RegExp, name: string) => {
    const i = headers.findIndex((h) => test.test(h));
    if (i < 0) throw new ParserDriftError("listado de tareas", `columna ${name}`);
    return i;
  };
  const due = col(/^fecha de (entrega|vencimiento)/, "fecha");
  const status = col(/^(entrega|envio)$/, "entrega");
  const grade = col(/^calificacion/, "calificación");

  const rows: AssignRow[] = [];
  table.find("tr").each((_, tr) => {
    const cells = $(tr).children("td");
    const cmid = cmidFrom($(tr).find("a[href*='/mod/assign/view.php']").first().attr("href"), "assign");
    if (!cmid) return;
    const text = (i: number) => cleanText(cells.eq(i).text());
    const dueText = text(due);
    const dueDate = gradeOrNull(dueText) === null ? null : iso(parseSpanishDate(dueText, tz));
    if (dueDate === null && gradeOrNull(dueText) !== null) throw new ParserDriftError("listado de tareas", "formato de fecha conocido");
    const statusText = text(status);
    rows.push({ cmid, dueDate, status: statusFromText(statusText), statusText, grade: gradeOrNull(text(grade)) });
  });
  if (rows.length === 0) throw new ParserDriftError("listado de tareas", "filas con enlaces");
  return rows;
}

export interface GradeRow {
  cmid: string;
  grade: string | null;
  feedback: string | null;
}

export function parseGradeReport(html: string): GradeRow[] {
  const $ = load(html);
  if ($(SEL.gradeTable).length === 0) throw new ParserDriftError("calificaciones", SEL.gradeTable);
  const rows: GradeRow[] = [];
  $(`${SEL.gradeTable} tr`).each((_, tr) => {
    const link = $(tr).find(`${SEL.gradeName} a[href*="/mod/"]`).first().attr("href");
    if (!link) return;
    const cmid = cmidFrom(link);
    if (!cmid) throw new ParserDriftError("calificaciones", "identificador en el enlace de la actividad");
    const value = $(tr).find(SEL.gradeValue).first();
    if (value.length === 0) throw new ParserDriftError("calificaciones", SEL.gradeValue);
    const feedback = htmlToText($(tr).find(SEL.gradeFeedback).first().html() ?? "", 4_000);
    rows.push({ cmid, grade: gradeOrNull(cleanText(value.text())), feedback: feedback || null });
  });
  return rows;
}

export interface DocumentLink {
  title: string;
  url: string;
}

/** Zajuna abre los PDF del SENA con enlaces o con botones «window.open(...)». */
export function parseDocuments(html: string, baseUrl: string): DocumentLink[] {
  const $ = load(html);
  const found = new Map<string, DocumentLink>();
  $(`${SEL.main} a[href], ${SEL.main} [onclick]`).each((_, el) => {
    const raw = /window\.open\(\s*['"]([^'"]+)['"]/.exec($(el).attr("onclick") ?? "")?.[1] ?? $(el).attr("href");
    if (!raw || !URL.canParse(raw, baseUrl)) return;
    const url = new URL(raw, baseUrl);
    if (url.origin !== new URL(baseUrl).origin || !/^\/Repositorio\/.+\.pdf$/i.test(url.pathname)) return;
    const title = cleanText($(el).text()).replace(/^clic aqu[ií] para acceder (?:al?|a la)\s+/i, "");
    found.set(url.href, { title: title || "Documento", url: url.href });
  });
  return [...found.values()];
}

export interface DetailPage {
  instructions: string | null;
  attachments: string[];
  dates: ActivityDates;
  extendedDueDate: string | null;
  submission: {
    status: PlatformStatus;
    statusText: string | null;
    attempt: number | null;
    attemptsAllowed: number | null;
    lastUpdatedAt: string | null;
    submittedAt: string | null;
  };
}

export function parseDetail(html: string, module: string, tz: string): DetailPage {
  const $ = load(html);
  if ($(SEL.main).length === 0) throw new ParserDriftError(`detalle de ${module}`, SEL.main);
  const intro = $(SEL.intro).first();
  const attachments = [...new Set($(`${SEL.main} a[href*="/mod_${module}/intro"]`).map((_, a) => cleanText($(a).text())).get().filter(Boolean))];
  const page: DetailPage = {
    instructions: htmlToText(intro.html() ?? "") || null,
    attachments,
    dates: readDates($, "body", tz),
    extendedDueDate: null,
    submission: { status: "unknown", statusText: null, attempt: null, attemptsAllowed: null, lastUpdatedAt: null, submittedAt: null },
  };
  if (module === "assign") readAssign($, page, tz);
  else if (module === "quiz") readQuiz($, page, tz);
  return page;
}

function readAssign($: CheerioAPI, page: DetailPage, tz: string): void {
  const table = $(SEL.submissionTable).first();
  if (table.length === 0) throw new ParserDriftError("detalle de tarea", SEL.submissionTable);
  const rows = new Map<string, string>();
  table.find("tr").each((_, tr) => {
    rows.set(normalize($(tr).children("th").first().text()), cleanText($(tr).children("td").first().text()));
  });
  const statusText = rows.get("estado de la entrega");
  if (statusText === undefined) throw new ParserDriftError("detalle de tarea", "fila «Estado de la entrega»");
  const s = page.submission;
  s.statusText = statusText;
  s.status = statusFromText(statusText);
  const attempt = /intento (\d+)(?:\s*\(\s*(\d+) intentos permitidos)?/i.exec(rows.get("numero del intento") ?? "");
  s.attempt = attempt ? Number(attempt[1]) : null;
  s.attemptsAllowed = attempt?.[2] ? Number(attempt[2]) : null;
  s.lastUpdatedAt = iso(parseSpanishDate(rows.get("ultima modificacion") ?? "", tz));
  // Moodle no publica otra hora de envío; para una entrega enviada, es su última modificación.
  if (s.status === "submitted") s.submittedAt = s.lastUpdatedAt;
  page.extendedDueDate = iso(parseSpanishDate(rows.get("ampliar plazo") ?? "", tz));
}

function readQuiz($: CheerioAPI, page: DetailPage, tz: string): void {
  const s = page.submission;
  const rows = $(`${SEL.quizAttempts} tbody tr`);
  if (rows.length === 0) {
    // Sin tabla de intentos, pero con la ficha del cuestionario presente: no hay intentos registrados.
    if ($(SEL.quizInfo).length > 0) Object.assign(s, { status: "none", statusText: "Sin intentos registrados" });
    return;
  }
  const cells = rows.last().children("td");
  const details = cells.find(".statedetails").text();
  s.statusText = cleanText(cells.eq(1).clone().children(".statedetails").remove().end().text());
  const state = normalize(s.statusText);
  s.status = state.startsWith("finalizado") ? "submitted" : state.startsWith("en curso") ? "draft" : "unknown";
  s.attempt = Number(cleanText(cells.eq(0).text())) || rows.length;
  const allowed = /intentos permitidos:\s*(\d+)/i.exec($(SEL.quizInfo).text());
  s.attemptsAllowed = allowed ? Number(allowed[1]) : null;
  s.lastUpdatedAt = iso(parseSpanishDate(details, tz));
  if (s.status === "submitted") s.submittedAt = s.lastUpdatedAt;
}
