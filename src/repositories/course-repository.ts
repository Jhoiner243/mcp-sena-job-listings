import type { Database } from "../database/database.ts";
import type { Course } from "../domain/course.ts";
import type { Cipher } from "../security/encryption.ts";
import { recordChange } from "./changes.ts";

interface Row {
  id: string;
  payload: string;
  activities_synced_at: string | null;
  removed_at: string | null;
}

export class CourseRepository {
  constructor(private readonly db: Database, private readonly cipher: Cipher) {}

  /** `courses` debe ser el listado completo: los que ya no aparecen se marcan como retirados, no se borran. */
  replaceAll(courses: Course[], now: string): void {
    this.db.transaction(() => {
      const known = new Map((this.db.sql.prepare("SELECT id, payload, removed_at FROM courses").all() as unknown as Row[]).map((r) => [r.id, r]));
      const upsert = this.db.sql.prepare(`
        INSERT INTO courses (id, external_id, status, payload, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (external_id) DO UPDATE SET status = excluded.status, payload = excluded.payload, last_seen_at = excluded.last_seen_at, removed_at = NULL`);
      for (const c of courses) {
        const before = known.get(c.id);
        if (!before) recordChange(this.db, "course", c.id, "created", null, null, now);
        else if (before.removed_at) recordChange(this.db, "course", c.id, "restored", null, null, now);
        known.delete(c.id);
        upsert.run(c.id, c.externalId, c.status, this.cipher.encrypt(JSON.stringify(c), c.id), now, now);
      }
      for (const gone of known.values()) {
        if (gone.removed_at) continue;
        this.db.sql.prepare("UPDATE courses SET removed_at = ? WHERE id = ?").run(now, gone.id);
        recordChange(this.db, "course", gone.id, "removed", null, null, now);
      }
    });
  }

  list(): Course[] {
    return (this.db.sql.prepare("SELECT id, payload FROM courses WHERE removed_at IS NULL ORDER BY rowid").all() as unknown as Row[]).map((r) => this.read(r));
  }

  get(id: string): Course | null {
    const row = this.db.sql.prepare("SELECT id, payload FROM courses WHERE (id = ? OR external_id = ?) AND removed_at IS NULL").get(id, id) as unknown as Row | undefined;
    return row ? this.read(row) : null;
  }

  activitiesSyncedAt(id: string): string | null {
    return (this.db.sql.prepare("SELECT activities_synced_at FROM courses WHERE id = ?").get(id) as unknown as Row | undefined)?.activities_synced_at ?? null;
  }

  markActivitiesSynced(id: string, now: string): void {
    this.db.sql.prepare("UPDATE courses SET activities_synced_at = ? WHERE id = ?").run(now, id);
  }

  private read(row: Row): Course {
    return JSON.parse(this.cipher.decrypt(row.payload, row.id)) as Course;
  }
}
