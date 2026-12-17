import type { Database } from "../database/database.ts";
import type { Activity } from "../domain/activity.ts";
import { inferEvidenceType, type Evidence } from "../domain/evidence.ts";
import type { Submission } from "../domain/submission.ts";
import type { Cipher } from "../security/encryption.ts";
import { recordChange } from "./changes.ts";

export interface ActivityRecord {
  activity: Activity;
  submission: Submission | null;
  detailSyncedAt: string | null;
}

interface Row {
  id: string;
  payload: string;
  removed_at: string | null;
  detail_synced_at: string | null;
}

/** Campos opcionales en `undefined` significan «no observado»: conservan el valor anterior. */
export type ActivityUpdate = Pick<Activity, "id" | "externalId" | "courseId" | "title" | "type" | "provenance"> & Partial<Activity>;

const EMPTY = {
  section: null, description: null, instructions: null, attachments: [], documents: [], evidenceCode: null, competence: null, learningOutcome: null,
  projectPhase: null, visibility: "unknown" as const, availableFrom: null, dueDate: null, extendedDueDate: null, url: null,
};

export class ActivityRepository {
  constructor(private readonly db: Database, private readonly cipher: Cipher) {}

  /** Con `complete`, lo que falte del curso se marca como retirado. */
  upsertMany(courseId: string, updates: ActivityUpdate[], now: string, complete: boolean): void {
    this.db.transaction(() => {
      for (const u of updates) this.upsert(u, now, false);
      if (!complete) return;
      const seen = new Set(updates.map((u) => u.id));
      for (const { id } of this.db.sql.prepare("SELECT id FROM activities WHERE course_id = ? AND removed_at IS NULL").all(courseId) as { id: string }[]) {
        if (seen.has(id)) continue;
        this.db.sql.prepare("UPDATE activities SET removed_at = ? WHERE id = ?").run(now, id);
        recordChange(this.db, "activity", id, "removed", null, null, now);
      }
    });
  }

  saveDetail(update: ActivityUpdate, submission: Submission | null, now: string): void {
    this.db.transaction(() => {
      this.upsert(update, now, true);
      if (submission) this.saveSubmission(update.id, submission, now);
    });
  }

  private upsert(u: ActivityUpdate, now: string, detail: boolean): void {
    const row = this.db.sql.prepare("SELECT id, payload, removed_at, detail_synced_at FROM activities WHERE id = ?").get(u.id) as unknown as Row | undefined;
    const before = row ? this.read(row) : null;
    const observed = Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)) as ActivityUpdate;
    const next: Activity = { ...EMPTY, ...before, ...observed };
    if (!before) recordChange(this.db, "activity", u.id, "created", null, null, now);
    else {
      if (before.dueDate !== next.dueDate) recordChange(this.db, "activity", u.id, "dueDate", before.dueDate, next.dueDate, now);
      if (row!.removed_at) recordChange(this.db, "activity", u.id, "restored", null, null, now);
    }
    this.db.sql.prepare(`
      INSERT INTO activities (id, external_id, course_id, type, payload, first_seen_at, last_seen_at, detail_synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET course_id = excluded.course_id, type = excluded.type, payload = excluded.payload,
        last_seen_at = excluded.last_seen_at, detail_synced_at = COALESCE(excluded.detail_synced_at, detail_synced_at), removed_at = NULL`)
      .run(u.id, u.externalId, u.courseId, next.type, this.cipher.encrypt(JSON.stringify(next), u.id), now, now, detail ? now : null);

    // No toda tarea es una evidencia: solo se registra si el título la identifica como tal.
    if (next.evidenceCode || /\bevidencia\b/i.test(next.title)) {
      const id = `evidence:${u.externalId}`;
      const ev: Evidence = { id, activityId: u.id, code: next.evidenceCode?.value ?? null, name: next.title, evidenceType: inferEvidenceType(next.title) };
      this.db.sql.prepare("INSERT INTO evidences (id, activity_id, code, payload) VALUES (?, ?, ?, ?) ON CONFLICT (activity_id) DO UPDATE SET code = excluded.code, payload = excluded.payload")
        .run(id, u.id, ev.code, this.cipher.encrypt(JSON.stringify(ev), id));
    } else {
      this.db.sql.prepare("DELETE FROM evidences WHERE activity_id = ?").run(u.id);
    }
  }

  saveSubmission(activityId: string, s: Submission, now: string): void {
    const before = this.latestSubmission(activityId);
    if (before && before.platformStatus !== s.platformStatus) recordChange(this.db, "submission", activityId, "status", before.platformStatus, s.platformStatus, now);
    if (before && before.graded !== s.graded) recordChange(this.db, "submission", activityId, "graded", String(before.graded), String(s.graded), now);
    const id = `${activityId}#${s.attempt}`;
    this.db.sql.prepare(`
      INSERT INTO submissions (id, activity_id, attempt, status, payload, observed_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (activity_id, attempt) DO UPDATE SET status = excluded.status, payload = excluded.payload, observed_at = excluded.observed_at`)
      .run(id, activityId, s.attempt, s.platformStatus, this.cipher.encrypt(JSON.stringify(s), id), now);
  }

  latestSubmission(activityId: string): Submission | null {
    const row = this.db.sql.prepare("SELECT id, payload FROM submissions WHERE activity_id = ? ORDER BY attempt DESC LIMIT 1").get(activityId) as unknown as Row | undefined;
    return row ? (JSON.parse(this.cipher.decrypt(row.payload, row.id)) as Submission) : null;
  }

  list(courseId?: string): ActivityRecord[] {
    const base = `SELECT a.id, a.payload, a.detail_synced_at, a.removed_at FROM activities a JOIN courses c ON c.id = a.course_id
      WHERE a.removed_at IS NULL AND c.removed_at IS NULL`;
    const rows = (courseId
      ? this.db.sql.prepare(`${base} AND a.course_id = ? ORDER BY a.rowid`).all(courseId)
      : this.db.sql.prepare(`${base} ORDER BY a.rowid`).all()) as unknown as Row[];
    return rows.map((r) => this.record(r));
  }

  get(id: string): ActivityRecord | null {
    const row = this.db.sql.prepare("SELECT id, payload, detail_synced_at, removed_at FROM activities WHERE (id = ? OR external_id = ?) AND removed_at IS NULL").get(id, id) as unknown as Row | undefined;
    return row ? this.record(row) : null;
  }

  evidence(activityId: string): Evidence | null {
    const row = this.db.sql.prepare("SELECT id, payload FROM evidences WHERE activity_id = ?").get(activityId) as unknown as Row | undefined;
    return row ? (JSON.parse(this.cipher.decrypt(row.payload, row.id)) as Evidence) : null;
  }

  private record(row: Row): ActivityRecord {
    return { activity: this.read(row), submission: this.latestSubmission(row.id), detailSyncedAt: row.detail_synced_at };
  }

  private read(row: Row): Activity {
    // Los valores por defecto cubren campos añadidos después de guardar la fila.
    return { ...EMPTY, ...(JSON.parse(this.cipher.decrypt(row.payload, row.id)) as Activity) };
  }
}
