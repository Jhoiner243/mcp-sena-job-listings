import type { AppConfig } from "../config/env.ts";
import { effectiveDueDate, isTask } from "../domain/activity.ts";
import type { Course } from "../domain/course.ts";
import type { Task } from "../domain/deadline.ts";
import { classify, isCompleted, isPending } from "../domain/submission.ts";
import type { ActivityRecord, ActivityRepository } from "../repositories/activity-repository.ts";
import type { CourseRepository } from "../repositories/course-repository.ts";
import { daysBetween, inRange, localIso, type DateRange } from "../utils/dates.ts";
import { AppError } from "../utils/errors.ts";
import { normalize } from "../connectors/zajuna/selectors.ts";

/** Construye la vista de tareas a partir de lo almacenado. Todas las consultas pasan por aquí. */
export class TaskService {
  constructor(
    private readonly config: AppConfig,
    private readonly courses: CourseRepository,
    private readonly activities: ActivityRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  now(): Date {
    return this.clock();
  }

  requireCourse(id: string): Course {
    const course = this.courses.get(id);
    if (!course) throw new AppError("NOT_FOUND", "No se encontró ese curso entre los tuyos. Consulta get_my_courses para ver los disponibles.");
    return course;
  }

  requireActivity(id: string): ActivityRecord {
    const record = this.activities.get(id);
    if (!record) throw new AppError("NOT_FOUND", "No se encontró esa actividad entre las tuyas. Usa search_activities para buscarla.");
    return record;
  }

  toTask({ activity: a, submission: s }: ActivityRecord, course: Course): Task {
    const now = this.clock();
    const tz = this.config.timezone;
    const due = effectiveDueDate(a);
    const c = classify(s, due, now);
    return {
      activityId: a.id,
      title: a.title,
      type: a.type,
      evidenceCode: a.evidenceCode?.value ?? null,
      courseId: course.id,
      course: course.name,
      trainingGroup: course.trainingGroup?.value ?? null,
      section: a.section,
      projectPhase: a.projectPhase?.value ?? null,
      learningOutcome: a.learningOutcome?.value ?? null,
      status: c.status,
      statusReason: c.reason,
      pastDue: c.pastDue,
      dueDate: due ? localIso(new Date(due), tz) : null,
      daysUntilDue: due ? daysBetween(now, new Date(due), tz) : null,
      submittedAt: s?.submittedAt ? localIso(new Date(s.submittedAt), tz) : null,
      grade: s?.grade ?? null,
      url: a.url,
      provenance: s?.provenance ?? { ...a.provenance, confidence: "unknown", evidence: "Sin estado de entrega consultado" },
    };
  }

  /** Tareas que el aprendiz ve en sus cursos, y cuántas hay en secciones que Zajuna aún no le muestra. */
  snapshot(courseId?: string): { tasks: Task[]; notVisible: Task[] } {
    const id = courseId ? this.requireCourse(courseId).id : undefined;
    const byId = new Map(this.courses.list().map((c) => [c.id, c]));
    const tasks: Task[] = [];
    const notVisible: Task[] = [];
    for (const r of this.activities.list(id)) {
      const course = byId.get(r.activity.courseId);
      if (!course || !isTask(r.activity, r.submission?.graded ?? null)) continue;
      const task = this.toTask(r, course);
      // Si ya hay una entrega, la actividad cuenta aunque su sección esté oculta.
      const hide = r.activity.visibility === "section_not_visible" && !isCompleted(task.status) && task.status !== "draft" && task.status !== "reopened";
      (hide ? notVisible : tasks).push(task);
    }
    return { tasks: tasks.sort(byDueDate), notVisible };
  }

  search(query: string, courseId?: string): Task[] {
    const terms = normalize(query).split(" ").filter(Boolean);
    const { tasks, notVisible } = this.snapshot(courseId);
    return [...tasks, ...notVisible].filter((t) => {
      const text = normalize([t.title, t.evidenceCode, t.course, t.trainingGroup, t.section, t.projectPhase, t.learningOutcome].filter(Boolean).join(" "));
      return terms.every((term) => text.includes(term));
    });
  }

  /** Semana o rango: lo que vence dentro, lo que ya venía atrasado y lo que no tiene fecha. */
  period(range: DateRange, options: { courseId?: string | undefined; includeSubmitted?: boolean | undefined } = {}) {
    const { tasks } = this.snapshot(options.courseId);
    const due = (t: Task) => (t.dueDate ? new Date(t.dueDate) : null);
    const within = tasks.filter((t) => { const d = due(t); return d !== null && inRange(d, range); });
    return {
      summary: summarize(within),
      tasks: within.filter((t) => options.includeSubmitted !== false || !isCompleted(t.status)),
      overdueFromBefore: tasks.filter((t) => { const d = due(t); return t.status === "overdue" && d !== null && d < range.start; }),
      pendingWithoutDueDate: tasks.filter((t) => isPending(t.status) && t.dueDate === null),
    };
  }
}

export function byDueDate(a: Task, b: Task): number {
  if (a.dueDate === b.dueDate) return a.title.localeCompare(b.title, "es");
  if (a.dueDate === null) return 1;
  if (b.dueDate === null) return -1;
  return Date.parse(a.dueDate) - Date.parse(b.dueDate);
}

export interface TaskSummary {
  total: number;
  pending: number;
  overdue: number;
  submitted: number;
  graded: number;
  unknown: number;
}

/** `pending` incluye las vencidas; `submitted` incluye las calificadas. */
export function summarize(tasks: readonly Task[]): TaskSummary {
  const count = (f: (t: Task) => boolean) => tasks.filter(f).length;
  return {
    total: tasks.length,
    pending: count((t) => isPending(t.status)),
    overdue: count((t) => t.status === "overdue"),
    submitted: count((t) => isCompleted(t.status)),
    graded: count((t) => t.status === "graded"),
    unknown: count((t) => t.status === "unknown"),
  };
}
