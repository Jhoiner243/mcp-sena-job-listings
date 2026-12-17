import type { Database } from "../database/database.ts";

/** Solo fechas y estados: títulos y calificaciones no se escriben en claro en el historial. */
export function recordChange(db: Database, entity: string, id: string, field: string, before: string | null, after: string | null, now: string): void {
  db.sql.prepare("INSERT INTO changes (entity, entity_id, field, old_value, new_value, observed_at) VALUES (?, ?, ?, ?, ?, ?)").run(entity, id, field, before, after, now);
}

export interface ChangeRow {
  entity: string;
  entityId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  observedAt: string;
}

export function listChanges(db: Database, since: string, limit = 100): ChangeRow[] {
  return db.sql.prepare(`
    SELECT entity, entity_id AS entityId, field, old_value AS oldValue, new_value AS newValue, observed_at AS observedAt
    FROM changes WHERE observed_at >= ? ORDER BY id DESC LIMIT ?`).all(since, limit) as unknown as ChangeRow[];
}
