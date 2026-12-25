const STORAGE_OPEN_BUSY = -1;
const STORAGE_OPEN_FAILED = -2;
const STORAGE_APPEND_OK = 0;
const STORAGE_APPEND_CONFLICT = -1;
const STORAGE_APPEND_FAILED = -2;

const CREATE_LOCKS_SQL = `
CREATE TABLE IF NOT EXISTS bloody_locks (
  log_id TEXT PRIMARY KEY
);
`.trim();

const CREATE_ENTRIES_SQL = `
CREATE TABLE IF NOT EXISTS bloody_entries (
  log_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  entry TEXT NOT NULL,
  PRIMARY KEY (log_id, seq)
);
`.trim();

const SCHEMA_STATEMENTS = [CREATE_LOCKS_SQL, CREATE_ENTRIES_SQL];

/**
 * SQLite / Cloudflare D1 schema for durable run locks and append-only entries.
 */
export const D1_SCHEMA = `${CREATE_LOCKS_SQL}\n${CREATE_ENTRIES_SQL}`;

function isUniqueConstraintError(err) {
  const message = String(err?.message ?? err ?? "");
  return (
    /UNIQUE constraint failed/i.test(message) ||
    /PRIMARY KEY constraint failed/i.test(message) ||
    /SQLITE_CONSTRAINT(?:_UNIQUE|_PRIMARYKEY)?/i.test(message)
  );
}

/**
 * Creates a `bloody.workers` host storage adapter backed by a Cloudflare D1 database.
 * All queries are parameterized; run/log identifiers are never interpolated into SQL.
 *
 * @param {D1Database} db Cloudflare D1 binding (`env.DB`).
 */
export function createD1Storage(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new TypeError("createD1Storage requires a D1 database binding with a prepare() method");
  }

  return {
    async initSchema() {
      if (typeof db.batch === "function") {
        await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
        return;
      }
      for (const sql of SCHEMA_STATEMENTS) {
        await db.prepare(sql).run();
      }
    },

    async open(log) {
      let locked = false;
      try {
        await db
          .prepare("INSERT INTO bloody_locks (log_id) VALUES (?)")
          .bind(log)
          .run();
        locked = true;

        const result = await db
          .prepare("SELECT entry FROM bloody_entries WHERE log_id = ? ORDER BY seq ASC")
          .bind(log)
          .all();
        const rows = Array.isArray(result?.results) ? result.results : [];
        const entries = rows.map((row) => String(row.entry));
        return { status: entries.length, entries };
      } catch (err) {
        if (!locked && isUniqueConstraintError(err)) {
          return { status: STORAGE_OPEN_BUSY, entries: [] };
        }
        if (locked) {
          try {
            await db
              .prepare("DELETE FROM bloody_locks WHERE log_id = ?")
              .bind(log)
              .run();
          } catch {
            // Preserve the original failure when best-effort lock cleanup fails.
          }
        }
        return { status: STORAGE_OPEN_FAILED, entries: [] };
      }
    },

    async append(log, at, entry) {
      const seq = Number(at);
      if (!Number.isInteger(seq) || seq < 0) {
        return STORAGE_APPEND_CONFLICT;
      }
      try {
        const result = await db
          .prepare(
            "INSERT INTO bloody_entries (log_id, seq, entry) " +
              "SELECT ?, ?, ? " +
              "WHERE EXISTS (SELECT 1 FROM bloody_locks WHERE log_id = ?) " +
              "AND COALESCE((SELECT MAX(seq) + 1 FROM bloody_entries WHERE log_id = ?), 0) = ?"
          )
          .bind(log, seq, entry, log, log, seq)
          .run();
        const changes = result?.meta?.changes;
        if (changes === 1) {
          return STORAGE_APPEND_OK;
        }
        if (changes === 0) {
          return STORAGE_APPEND_CONFLICT;
        }
        if (result?.success === false) {
          return STORAGE_APPEND_FAILED;
        }
        return STORAGE_APPEND_CONFLICT;
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return STORAGE_APPEND_CONFLICT;
        }
        return STORAGE_APPEND_FAILED;
      }
    },

    async close(log) {
      await db
        .prepare("DELETE FROM bloody_locks WHERE log_id = ?")
        .bind(log)
        .run();
    },
  };
}
