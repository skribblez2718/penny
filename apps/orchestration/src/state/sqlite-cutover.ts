import type { DatabaseSync } from "node:sqlite";

/** WAL's BEGIN EXCLUSIVE still permits readers; rollback journal mode does not. */
export function beginColdSqliteCutover(db: DatabaseSync): void {
  db.exec("PRAGMA synchronous=FULL; PRAGMA busy_timeout=0; PRAGMA locking_mode=EXCLUSIVE;");
  const journal = db.prepare("PRAGMA journal_mode=DELETE").get();
  if (journal?.journal_mode !== "delete")
    throw new Error("SQLite cutover is busy; drain existing clients");
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    finishColdSqliteCutover(db);
    throw error;
  }
}

/** On interruption ordinary opens refuse DELETE mode. Rerun cutover to finish. */
export function finishColdSqliteCutover(db: DatabaseSync): void {
  if (db.isTransaction) db.exec("ROLLBACK");
  const journal = db.prepare("PRAGMA journal_mode=WAL").get();
  if (journal?.journal_mode !== "wal")
    throw new Error("cutover could not restore WAL mode; retry with all clients stopped");
}
