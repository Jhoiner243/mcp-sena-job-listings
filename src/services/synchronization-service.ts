import type { AppConfig } from "../config/env.ts";
import type { CourseDto, ZajunaApi } from "../connectors/zajuna/api-client.ts";
import type { Database } from "../database/database.ts";
import { courseStatus, inferTrainingGroup, type Course } from "../domain/course.ts";
import { inferPhase, parseEvidenceCode } from "../domain/evidence.ts";
import type { DataProvenance } from "../domain/provenance.ts";
import type { Submission } from "../domain/submission.ts";
import type { ActivityRecord, ActivityRepository, ActivityUpdate } from "../repositories/activity-repository.ts";
import type { CourseRepository } from "../repositories/course-repository.ts";
import { cleanText } from "../security/untrusted.ts";
import { toAppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";

export interface SyncIssue {
  scope: string;
  courseId: string | null;
  code: string;
  message: string;
}
export interface SyncReport {
  startedAt: string;
  finishedAt: string;
  outcome: "ok" | "partial" | "failed";
  coursesChecked: number;
  issues: SyncIssue[];
}

const unix = (n: number | null | undefined) => (n ? new Date(n * 1000).toISOString() : null);
const CLOSED_COURSE_TTL_MS = 24 * 3_600_000;
const DEADLINE_LOOKBACK_MS = 180 * 86_400_000;

export type DetailModule = "assign" | "quiz" | "forum";
export const isDetailModule = (t: string): t is DetailModule => t === "assign" || t === "quiz" || t === "forum";

export class SynchronizationService {
  private running: Promise<SyncReport> | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly api: ZajunaApi,
    private readonly db: Database,
    private readonly courses: CourseRepository,
    private readonly activities: ActivityRepository,
    private readonly logger: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  get isRunning(): boolean {
    return this.running !== null;
  }

  lastReport(): SyncReport | null {
    return this.db.getJson<SyncReport>("last_sync_report");
  }

  /** Momento de la última sincronización en la que todo se leyó bien. */
  lastSuccessAt(): string | null {
    return this.db.getMeta("last_success_at");
  }

  isStale(): boolean {
    const last = this.lastSuccessAt();
    return last === null || this.clock().getTime() - Date.parse(last) > this.config.cacheTtlMs;
  }

  /** Una sola sincronización a la vez; las llamadas simultáneas comparten el resultado. */
  syncAll(force = false): Promise<SyncReport> {
    this.running ??= this.runAll(force).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runAll(force: boolean): Promise<SyncReport> {
    const startedAt = this.clock().toISOString();
    const issues: SyncIssue[] = [];
    let checked = 0;
    try {
      const list = await this.syncCourses();
      const deadlines = await this.guarded(issues, "deadlines", null, () => this.fetchDeadlines());
      const due = list.filter((c) => force || this.courseIsDue(c));
      for (const course of due) {
        const before = issues.length;
        await this.guarded(issues, "activities", course, () => this.syncActivities(course, deadlines ?? new Map()));
        await this.guarded(issues, "submissions", course, () => this.syncSubmissions(course, issues));
        if (issues.length === before) this.courses.markActivitiesSynced(course.id, this.clock().toISOString());
        checked++;
      }
    } catch (e) {
      const err = toAppError(e);
      if (!issues.some((i) => i.code === err.code)) issues.push({ scope: "all", courseId: null, code: err.code, message: err.message });
      this.logger.warn({ code: err.code, detail: err.detail }, "sincronización interrumpida");
      return this.finish(startedAt, checked, issues, checked > 0 ? "partial" : "failed");
    }
    return this.finish(startedAt, checked, issues, issues.length ? "partial" : "ok");
  }

  private finish(startedAt: string, coursesChecked: number, issues: SyncIssue[], outcome: SyncReport["outcome"]): SyncReport {
    const report: SyncReport = { startedAt, finishedAt: this.clock().toISOString(), outcome, coursesChecked, issues };
    this.db.transaction(() => {
      this.db.setMeta("last_sync_report", JSON.stringify(report));
      if (outcome === "ok") this.db.setMeta("last_success_at", report.finishedAt);
      this.db.sql.prepare("INSERT INTO sync_runs (scope, started_at, finished_at, outcome, errors) VALUES ('all', ?, ?, ?, ?)")
        .run(startedAt, report.finishedAt, outcome, JSON.stringify(issues));
    });
    return report;
  }

  /** Un fallo parcial se registra y se continúa; uno general detiene la sincronización. */
  private async guarded<T>(issues: SyncIssue[], scope: string, course: Course | null, fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch (e) {
      const err = toAppError(e);
      this.logger.warn({ scope, course: course?.externalId, code: err.code, detail: err.detail }, "fallo parcial de sincronización");
      issues.push({ scope, courseId: course?.id ?? null, code: err.code, message: err.message });
      if (err.code === "SESSION_EXPIRED" || err.code === "NOT_AUTHENTICATED" || err.code === "ZAJUNA_UNAVAILABLE") throw err;
      return null;
    }
  }

  private courseIsDue(course: Course): boolean {
    const last = this.courses.activitiesSyncedAt(course.id);
    if (!last) return true;
    const ttl = course.status === "active" || course.status === "unknown" ? this.config.cacheTtlMs : CLOSED_COURSE_TTL_MS;
    return this.clock().getTime() - Date.parse(last) > ttl;
  }

  async syncCourses(): Promise<Course[]> {
    const now = this.clock();
    const dtos = await this.api.listCourses();
    this.courses.replaceAll(dtos.map((d) => this.toCourse(d, now)), now.toISOString());
    return this.courses.list();
  }

  private toCourse(d: CourseDto, now: Date): Course {
    const name = cleanText(d.fullname);
    const startDate = unix(d.startdate);
    const endDate = unix(d.enddate);
    const group = inferTrainingGroup(d.idnumber ?? null, name, d.shortname);
    const program = name.replace(/\s*\(\d{6,8}\)\s*$/, "").replace(/\.$/, "").trim();
    return {
      id: `course:${d.id}`,
      externalId: String(d.id),
      name,
      code: d.shortname || null,
      category: d.coursecategory ?? null,
      programName: group && program ? { value: program, confidence: "inferred", evidence: name } : null,
      trainingGroup: group,
      instructorName: null,
      status: courseStatus(startDate, endDate, now, d.hidden ?? false),
      startDate,
      endDate,
      progressPercent: d.hasprogress && typeof d.progress === "number" ? d.progress : null,
      url: `${this.config.baseUrl}/course/view.php?id=${d.id}`,
      provenance: { source: "authorized_web_api", observedAt: now.toISOString(), confidence: "confirmed", evidence: "Listado de cursos inscritos" },
    };
  }

  private async fetchDeadlines(): Promise<Map<string, string>> {
    const events = await this.api.listDeadlineEvents(new Date(this.clock().getTime() - DEADLINE_LOOKBACK_MS));
    const out = new Map<string, string>();
    for (const e of events) {
      const cmid = /\/mod\/\w+\/view\.php\?id=(\d+)/.exec(e.url ?? "")?.[1];
      // Solo cierres: los eventos de apertura no son fechas límite.
      if (cmid && (e.eventtype === "due" || e.eventtype === "close")) out.set(cmid, new Date(e.timesort * 1000).toISOString());
    }
    return out;
  }

  /** Actualiza solo las fechas límite de actividades ya conocidas. */
  async syncDeadlines(): Promise<number> {
    const now = this.clock().toISOString();
    let updated = 0;
    for (const [cmid, dueDate] of await this.fetchDeadlines()) {
      const record = this.activities.get(`activity:${cmid}`);
      if (!record || record.activity.dueDate === dueDate) continue;
      this.activities.upsertMany(record.activity.courseId, [{ ...record.activity, dueDate }], now, false);
      updated++;
    }
    return updated;
  }

  async syncActivities(course: Course, deadlines: Map<string, string>): Promise<void> {
    const modules = await this.api.courseModules(course.externalId);
    const dates = await this.api.courseDates(course.externalId);
    const now = this.clock().toISOString();
    const provenance: DataProvenance = { source: "authorized_web_api", observedAt: now, confidence: "confirmed", evidence: "Estructura del curso" };
    const updates = modules.map((m): ActivityUpdate => {
      const id = `activity:${m.cmid}`;
      const code = parseEvidenceCode(m.name);
      const sectionCode = m.path.map(parseEvidenceCode).findLast((c) => c !== null) ?? null;
      const competence = code?.competenceCode ? { code: code.competenceCode, from: m.name } : sectionCode?.competenceCode ? { code: sectionCode.competenceCode, from: m.section ?? "" } : null;
      const rap = m.path.findLast((t) => /^\s*RAP\b/i.test(t));
      const page = dates.get(m.cmid);
      const known = page?.dueDate ?? deadlines.get(m.cmid);
      return {
        id,
        externalId: m.cmid,
        courseId: course.id,
        title: m.name,
        type: m.module,
        section: m.section,
        url: m.url,
        visibility: m.visible ? "visible" : "section_not_visible",
        evidenceCode: code ? { value: code.code, confidence: "inferred", evidence: m.name } : null,
        competence: competence ? { value: competence.code, confidence: "inferred", evidence: competence.from } : null,
        learningOutcome: rap ? { value: rap.replace(/^\s*RAP\s*[-–:]?\s*/i, ""), confidence: "inferred", evidence: rap } : null,
        projectPhase: inferPhase(m.path),
        provenance,
        // Sin la actividad en la página no se afirma «sin fecha»: se conserva lo que hubiera.
        ...(page ? { availableFrom: page.availableFrom, dueDate: known ?? null } : known ? { dueDate: known } : {}),
      };
    });
    this.activities.upsertMany(course.id, updates, now, true);
  }

  async syncSubmissions(course: Course, issues: SyncIssue[] = []): Promise<void> {
    const records = new Map(this.activities.list(course.id).map((r) => [r.activity.externalId, r]));
    const has = (type: string) => [...records.values()].some((r) => r.activity.type === type);
    const grades = new Map((await this.guarded(issues, "grades", course, () => this.api.grades(course.externalId)) ?? []).map((g) => [g.cmid, g]));
    const gradesRead = grades.size > 0;
    const save = (r: ActivityRecord, patch: SubmissionPatch) => this.activities.saveSubmission(r.activity.id, this.merge(r.submission, patch), this.clock().toISOString());

    if (has("assign")) {
      const rows = await this.guarded(issues, "assignments", course, () => this.api.assignments(course.externalId));
      for (const row of rows ?? []) {
        const r = records.get(row.cmid);
        if (!r) continue;
        if (r.activity.dueDate === null && row.dueDate) {
          this.activities.upsertMany(course.id, [{ ...r.activity, dueDate: row.dueDate }], this.clock().toISOString(), false);
        }
        const g = grades.get(row.cmid);
        const grade = row.grade ?? g?.grade ?? null;
        save(r, { status: row.status, statusText: row.statusText, graded: grade !== null, grade, feedback: g ? g.feedback : undefined });
      }
    }

    for (const r of records.values()) {
      const { type, externalId, visibility } = r.activity;
      if (type === "assign") continue;
      const g = grades.get(externalId);
      // Sin fila en el libro de calificaciones no se sabe si se califica: null, no «sin calificar».
      const grading = gradesRead ? { graded: g ? g.grade !== null : null, grade: g?.grade ?? null, feedback: g?.feedback ?? null } : {};
      if (type === "quiz" && visibility === "visible") {
        if (r.submission?.graded && r.submission.platformStatus === "submitted") {
          save(r, { ...grading });
          continue;
        }
        const page = await this.guarded(issues, "quiz", course, () => this.api.detail("quiz", externalId));
        if (page) save(r, { status: page.submission.status, statusText: page.submission.statusText, ...pageFields(page.submission), ...grading });
      } else if (g || r.submission) {
        save(r, { statusText: g ? `Libro de calificaciones: ${g.grade ?? "sin nota"}` : undefined, ...grading });
      }
    }
  }

  private merge(prev: Submission | null, patch: SubmissionPatch): Submission {
    const status = patch.status ?? prev?.platformStatus ?? "unknown";
    const same = prev?.platformStatus === status;
    const pick = <T>(next: T | undefined, old: T | undefined, fallback: T): T => (next !== undefined ? next : old !== undefined ? old : fallback);
    return {
      attempt: patch.attempt ?? prev?.attempt ?? 1,
      attemptsAllowed: patch.attemptsAllowed ?? prev?.attemptsAllowed ?? null,
      platformStatus: status,
      graded: pick(patch.graded, prev?.graded, null),
      grade: pick(patch.grade, prev?.grade, null),
      feedback: pick(patch.feedback, prev?.feedback, null),
      // Si el estado cambió, la hora anterior pertenece a otro momento de la entrega.
      submittedAt: patch.submittedAt ?? (same ? prev!.submittedAt : null),
      lastUpdatedAt: patch.lastUpdatedAt ?? (same ? prev!.lastUpdatedAt : null),
      provenance: {
        source: "browser",
        observedAt: this.clock().toISOString(),
        confidence: status === "unknown" ? "unknown" : "confirmed",
        ...((patch.statusText ?? prev?.provenance.evidence) ? { evidence: patch.statusText ?? prev!.provenance.evidence } : {}),
      },
    };
  }

  /** Abre la página de una actividad. Zajuna lo registra como una visita del estudiante. */
  async syncDetail(record: ActivityRecord): Promise<void> {
    const { activity } = record;
    if (!isDetailModule(activity.type)) return;
    const page = await this.api.detail(activity.type, activity.externalId);
    const now = this.clock().toISOString();
    const s = page.submission;
    this.activities.saveDetail(
      {
        ...activity,
        instructions: page.instructions,
        attachments: page.attachments,
        documents: page.documents,
        availableFrom: page.dates.availableFrom ?? activity.availableFrom,
        dueDate: page.dates.dueDate ?? activity.dueDate,
        extendedDueDate: page.extendedDueDate,
        provenance: { source: "browser", observedAt: now, confidence: "confirmed", evidence: "Página de la actividad" },
      },
      activity.type === "forum" ? null : this.merge(record.submission, { status: s.status, ...(s.statusText ? { statusText: s.statusText } : {}), ...pageFields(s) }),
      now,
    );
  }
}

interface SubmissionPatch {
  status?: Submission["platformStatus"];
  statusText?: string | null | undefined;
  graded?: boolean | null;
  grade?: string | null;
  feedback?: string | null | undefined;
  attempt?: number | null;
  attemptsAllowed?: number | null;
  submittedAt?: string | null;
  lastUpdatedAt?: string | null;
}

const pageFields = (s: { attempt: number | null; attemptsAllowed: number | null; submittedAt: string | null; lastUpdatedAt: string | null }) => ({
  attempt: s.attempt, attemptsAllowed: s.attemptsAllowed, submittedAt: s.submittedAt, lastUpdatedAt: s.lastUpdatedAt,
});
