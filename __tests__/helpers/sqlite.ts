import Database from 'better-sqlite3';
import type { Db } from '../../src/services/db';

/** expo-sqlite arayüzünü masaüstü SQLite üzerinde sunar: şema, FTS5 ve tetikleyiciler gerçekten çalışır. */
export function openTestDb(path = ':memory:'): Db & { close(): void } {
  const db = new Database(path);
  return {
    close: () => db.close(),
    execAsync: async (sql) => void db.exec(sql),
    runAsync: async (sql, ...p) => {
      const r = db.prepare(sql).run(...p);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes };
    },
    getAllAsync: async <T>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[],
    getFirstAsync: async <T>(sql: string, ...p: unknown[]) => (db.prepare(sql).get(...p) as T | undefined) ?? null,
  };
}
