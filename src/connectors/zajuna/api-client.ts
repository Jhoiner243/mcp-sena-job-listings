import { z } from "zod";
import type { AppConfig } from "../../config/env.ts";
import { AppError, ParserDriftError, sessionExpired } from "../../utils/errors.ts";
import type { ZajunaHttp } from "./client.ts";
import { readPageConfig } from "./page-config.ts";
import {
  coursesDto, eventsDto, parseAssignIndex, parseCoursePage, parseCourseState, parseDetail, parseDocuments, parseGradeReport,
} from "./parser.ts";

/** Únicas funciones AJAX permitidas. Todas son de consulta y las usa la propia interfaz de Zajuna. */
const READ_FUNCTIONS = [
  "core_course_get_enrolled_courses_by_timeline_classification",
  "core_calendar_get_action_events_by_timesort",
  "core_courseformat_get_state",
  "core_session_time_remaining",
] as const;
export type ReadFunction = (typeof READ_FUNCTIONS)[number];

const envelope = z.array(z.object({
  error: z.union([z.boolean(), z.string()]),
  data: z.unknown().optional(),
  exception: z.object({ errorcode: z.string().nullish() }).nullish(),
})).min(1);

const SESSION_ERRORS = new Set(["servicerequireslogin", "invalidsesskey", "requireloginerror", "sessiontimeout"]);
const PAGE_SIZE = 50;
const MAX_PAGES = 40;

export type CourseDto = z.infer<typeof coursesDto>["courses"][number];
export type EventDto = z.infer<typeof eventsDto>["events"][number];

/** Traduce páginas y respuestas de Zajuna a datos tipados. No guarda ni interpreta nada. */
export class ZajunaApi {
  private sesskey: Promise<string> | null = null;

  constructor(private readonly config: AppConfig, private readonly http: ZajunaHttp) {}

  private async ajax<T>(fn: ReadFunction, args: unknown, schema: z.ZodType<T>): Promise<T> {
    if (!READ_FUNCTIONS.includes(fn)) throw new AppError("BLOCKED_URL", "Función de Zajuna no permitida.", fn);
    for (let attempt = 1; ; attempt++) {
      this.sesskey ??= this.http.getHtml("/my/").then((html) => {
        const key = readPageConfig(html).sesskey;
        if (!key) throw new ParserDriftError("área personal", "sesskey");
        return key;
      });
      let body: unknown;
      try {
        body = await this.http.postAjax(fn, await this.sesskey, args);
      } catch (e) {
        this.sesskey = null;
        throw e;
      }
      // Moodle devuelve un objeto (no una lista) cuando falla antes de ejecutar la función.
      const list = envelope.safeParse(Array.isArray(body) ? body : [{ error: true, exception: body }]);
      const first = list.success ? list.data[0]! : null;
      if (!first) throw new ParserDriftError(`AJAX ${fn}`, "sobre de respuesta");
      if (first.error) {
        const code = first.exception?.errorcode ?? (body as { errorcode?: string }).errorcode ?? "desconocido";
        if (SESSION_ERRORS.has(code)) {
          this.sesskey = null;
          // Un nuevo login local cambia el sesskey: se reintenta una vez antes de darlo por expirado.
          if (attempt === 1) continue;
          throw sessionExpired(code);
        }
        throw new AppError("ZAJUNA_REJECTED", "Zajuna no permitió consultar esta información.", `${fn}: ${code}`);
      }
      const data = schema.safeParse(first.data);
      if (!data.success) throw new ParserDriftError(`AJAX ${fn}`, data.error.issues[0]?.path.join(".") ?? "esquema");
      return data.data;
    }
  }

  async listCourses(): Promise<CourseDto[]> {
    const all = new Map<number, CourseDto>();
    let offset = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.ajax(
        "core_course_get_enrolled_courses_by_timeline_classification",
        { offset, limit: PAGE_SIZE, classification: "allincludinghidden", sort: "fullname", customfieldname: "", customfieldvalue: "" },
        coursesDto,
      );
      for (const c of r.courses) all.set(c.id, c);
      if (r.courses.length < PAGE_SIZE || r.nextoffset <= offset) return [...all.values()];
      offset = r.nextoffset;
    }
    throw new AppError("ZAJUNA_REJECTED", "Zajuna devolvió demasiadas páginas de cursos.");
  }

  /** Eventos con fecha límite que Zajuna muestra en la línea de tiempo. Incluye los atrasados. */
  async listDeadlineEvents(from: Date): Promise<EventDto[]> {
    const all = new Map<number, EventDto>();
    let after: number | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { events } = await this.ajax(
        "core_calendar_get_action_events_by_timesort",
        { limitnum: PAGE_SIZE, timesortfrom: Math.floor(from.getTime() / 1000), limittononsuspendedevents: true, ...(after ? { aftereventid: after } : {}) },
        eventsDto,
      );
      const before = all.size;
      for (const e of events) all.set(e.id, e);
      if (events.length < PAGE_SIZE || all.size === before) return [...all.values()];
      after = events.at(-1)!.id;
    }
    throw new AppError("ZAJUNA_REJECTED", "Zajuna devolvió demasiadas páginas de eventos.");
  }

  async courseModules(courseId: string) {
    return parseCourseState(await this.ajax("core_courseformat_get_state", { courseid: Number(courseId) }, z.unknown()));
  }

  async sessionSecondsRemaining(): Promise<number> {
    return (await this.ajax("core_session_time_remaining", {}, z.object({ timeremaining: z.number() }))).timeremaining;
  }

  async courseDates(courseId: string) {
    return parseCoursePage(await this.http.getHtml(`/course/view.php?id=${courseId}`), this.config.timezone);
  }

  async assignments(courseId: string) {
    return parseAssignIndex(await this.http.getHtml(`/mod/assign/index.php?id=${courseId}`), this.config.timezone);
  }

  async grades(courseId: string) {
    return parseGradeReport(await this.http.getHtml(`/grade/report/user/index.php?id=${courseId}`));
  }

  async detail(module: "assign" | "quiz" | "forum", cmid: string) {
    const html = await this.http.getHtml(`/mod/${module}/view.php?id=${cmid}`);
    return { ...parseDetail(html, module, this.config.timezone), documents: parseDocuments(html, this.config.baseUrl) };
  }

  /** Documentos enlazados desde un recurso «página», como una guía de aprendizaje. */
  async pageDocuments(cmid: string) {
    return parseDocuments(await this.http.getHtml(`/mod/page/view.php?id=${cmid}`), this.config.baseUrl);
  }

  documentBytes(url: string): Promise<Uint8Array> {
    return this.http.getDocument(url);
  }
}
