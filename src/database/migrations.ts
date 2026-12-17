/** Migraciones en orden; nunca se edita una ya publicada. `payload` siempre va cifrado. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  CREATE TABLE courses (
    id TEXT PRIMARY KEY,
    external_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    payload TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    activities_synced_at TEXT,
    removed_at TEXT
  ) STRICT;

  CREATE TABLE activities (
    id TEXT PRIMARY KEY,
    external_id TEXT NOT NULL UNIQUE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    detail_synced_at TEXT,
    removed_at TEXT
  ) STRICT;
  CREATE INDEX activities_course ON activities(course_id);

  CREATE TABLE evidences (
    id TEXT PRIMARY KEY,
    activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    code TEXT,
    payload TEXT NOT NULL,
    UNIQUE (activity_id)
  ) STRICT;

  CREATE TABLE submissions (
    id TEXT PRIMARY KEY,
    activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    attempt INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL,
    payload TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    UNIQUE (activity_id, attempt)
  ) STRICT;

  CREATE TABLE changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    observed_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX changes_time ON changes(observed_at);

  CREATE TABLE sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    outcome TEXT NOT NULL,
    errors TEXT NOT NULL DEFAULT '[]'
  ) STRICT;

  CREATE TABLE audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    action TEXT NOT NULL,
    outcome TEXT NOT NULL
  ) STRICT;
  `,
];
