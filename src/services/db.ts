import { redactSensitive } from '../core/sensitive';
import { foldTr, ftsQuery } from '../core/text';
import type { MemorySnippet } from '../core/context';
import type { ExecutionReport } from '../core/executor';
import type { Plan } from '../core/planner';

type Value = string | number | null;
/** expo-sqlite SQLiteDatabase'in kullanılan alt kümesi; testlerde gerçek SQLite üzerinde bir uyarlayıcı verilir. */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: Value[]): Promise<{ lastInsertRowId: number; changes: number }>;
  getAllAsync<T>(sql: string, ...params: Value[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: Value[]): Promise<T | null>;
}

export interface Conversation { id: number; title: string; updated_at: number; count?: number }
export interface Message { id: number; conversation_id: number; role: 'user' | 'assistant'; content: string; created_at: number }
export interface Note { id: number; body: string; updated_at: number }
export interface Task { id: number; title: string; done: number; updated_at: number }
export interface Preference { id: number; body: string; updated_at: number }
export interface ToolRun { id: number; conversation_id: number | null; request: string; plan: string; report: string; status: string; created_at: number }

export const SCHEMA_VERSION = 1;
const V1 = `
CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE conversations (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')), content TEXT NOT NULL, folded TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX messages_conversation ON messages(conversation_id, id);
CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, folded TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, folded TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE TABLE preferences (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE tool_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  request TEXT NOT NULL, plan TEXT NOT NULL, report TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
${['messages', 'notes', 'tasks']
  .map(
    (t) => `
CREATE VIRTUAL TABLE ${t}_fts USING fts5(folded, content='${t}', content_rowid='id');
INSERT INTO ${t}_fts(${t}_fts, rank) VALUES ('secure-delete', 1);
CREATE TRIGGER ${t}_ai AFTER INSERT ON ${t} BEGIN INSERT INTO ${t}_fts(rowid, folded) VALUES (new.id, new.folded); END;
CREATE TRIGGER ${t}_ad AFTER DELETE ON ${t} BEGIN INSERT INTO ${t}_fts(${t}_fts, rowid, folded) VALUES ('delete', old.id, old.folded); END;
CREATE TRIGGER ${t}_au AFTER UPDATE OF folded ON ${t} BEGIN
  INSERT INTO ${t}_fts(${t}_fts, rowid, folded) VALUES ('delete', old.id, old.folded);
  INSERT INTO ${t}_fts(rowid, folded) VALUES (new.id, new.folded); END;`
  )
  .join('')}
`;

export async function migrate(db: Db): Promise<void> {
  // secure_delete: silinen kayıtların içeriği dosyada artık bayt olarak kalmasın.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version > SCHEMA_VERSION) throw new Error('Veritabanı daha yeni bir uygulama sürümüne ait.');
  if (version < 1) await db.execAsync(`BEGIN; ${V1} PRAGMA user_version = 1; COMMIT;`);
}

/** Tüm kalıcı yazmalar buradan geçer; hassas değerler diske ulaşmadan maskelenir. */
export class Store {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  // Ayarlar
  async getSetting(key: string): Promise<string | null> {
    return (await this.db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key))?.value ?? null;
  }
  async setSetting(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.runAsync('DELETE FROM settings WHERE key = ?', key);
    else await this.db.runAsync('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }

  // Konuşmalar
  async createConversation(firstMessage: string): Promise<number> {
    const title = redactSensitive(firstMessage).text.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Konuşma';
    return (await this.db.runAsync('INSERT INTO conversations(title, updated_at) VALUES (?, ?)', title, this.now())).lastInsertRowId;
  }
  listConversations(): Promise<Conversation[]> {
    return this.db.getAllAsync<Conversation>(
      'SELECT c.id, c.title, c.updated_at, COUNT(m.id) AS count FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id GROUP BY c.id ORDER BY c.updated_at DESC, c.id DESC LIMIT 200'
    );
  }
  async renameConversation(id: number, title: string): Promise<void> {
    await this.db.runAsync('UPDATE conversations SET title = ? WHERE id = ?', redactSensitive(title).text.slice(0, 60), id);
  }
  async deleteConversation(id: number): Promise<void> {
    await this.db.runAsync('DELETE FROM conversations WHERE id = ?', id);
  }
  async addMessage(conversationId: number, role: Message['role'], content: string): Promise<Message> {
    const { text } = redactSensitive(content);
    const at = this.now();
    const r = await this.db.runAsync(
      'INSERT INTO messages(conversation_id, role, content, folded, created_at) VALUES (?, ?, ?, ?, ?)',
      conversationId, role, text, foldTr(text), at
    );
    await this.db.runAsync('UPDATE conversations SET updated_at = ? WHERE id = ?', at, conversationId);
    return { id: r.lastInsertRowId, conversation_id: conversationId, role, content: text, created_at: at };
  }
  async listMessages(conversationId: number, limit = 200): Promise<Message[]> {
    const rows = await this.db.getAllAsync<Message>(
      'SELECT id, conversation_id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?', conversationId, limit
    );
    return rows.reverse();
  }
  async deleteMessage(id: number): Promise<void> {
    await this.db.runAsync('DELETE FROM messages WHERE id = ?', id);
  }

  // Notlar
  async addNote(body: string): Promise<{ id: number; body: string; redacted: boolean }> {
    const r = redactSensitive(body);
    const res = await this.db.runAsync('INSERT INTO notes(body, folded, updated_at) VALUES (?, ?, ?)', r.text, foldTr(r.text), this.now());
    return { id: res.lastInsertRowId, body: r.text, redacted: r.kinds.length > 0 };
  }
  async updateNote(id: number, body: string): Promise<boolean> {
    const { text } = redactSensitive(body);
    return (await this.db.runAsync('UPDATE notes SET body = ?, folded = ?, updated_at = ? WHERE id = ?', text, foldTr(text), this.now(), id)).changes > 0;
  }
  async deleteNote(id: number): Promise<boolean> {
    return (await this.db.runAsync('DELETE FROM notes WHERE id = ?', id)).changes > 0;
  }
  listNotes(limit = 200): Promise<Note[]> {
    return this.db.getAllAsync<Note>('SELECT id, body, updated_at FROM notes ORDER BY updated_at DESC, id DESC LIMIT ?', limit);
  }
  async searchNotes(query: string, limit = 5): Promise<Note[]> {
    const q = ftsQuery(query);
    if (!q) return this.listNotes(limit);
    return this.db.getAllAsync<Note>(
      'SELECT n.id, n.body, n.updated_at FROM notes_fts f JOIN notes n ON n.id = f.rowid WHERE notes_fts MATCH ? ORDER BY f.rank LIMIT ?', q, limit
    );
  }

  // Görevler
  async addTask(title: string): Promise<{ id: number; title: string }> {
    const { text } = redactSensitive(title);
    const r = await this.db.runAsync('INSERT INTO tasks(title, folded, updated_at) VALUES (?, ?, ?)', text, foldTr(text), this.now());
    return { id: r.lastInsertRowId, title: text };
  }
  listTasks(includeDone = true, limit = 200): Promise<Task[]> {
    return this.db.getAllAsync<Task>(
      `SELECT id, title, done, updated_at FROM tasks ${includeDone ? '' : 'WHERE done = 0'} ORDER BY done, updated_at DESC, id DESC LIMIT ?`, limit
    );
  }
  async updateTask(id: number, patch: { title?: string; done?: boolean }): Promise<boolean> {
    const current = await this.db.getFirstAsync<Task>('SELECT id, title, done, updated_at FROM tasks WHERE id = ?', id);
    if (!current) return false;
    const title = patch.title === undefined ? current.title : redactSensitive(patch.title).text;
    const done = patch.done === undefined ? current.done : Number(patch.done);
    return (await this.db.runAsync('UPDATE tasks SET title = ?, folded = ?, done = ?, updated_at = ? WHERE id = ?', title, foldTr(title), done, this.now(), id)).changes > 0;
  }
  async deleteTask(id: number): Promise<boolean> {
    return (await this.db.runAsync('DELETE FROM tasks WHERE id = ?', id)).changes > 0;
  }
  async findOpenTasks(query: string): Promise<Task[]> {
    const q = ftsQuery(query);
    if (!q) return [];
    return this.db.getAllAsync<Task>(
      'SELECT t.id, t.title, t.done, t.updated_at FROM tasks_fts f JOIN tasks t ON t.id = f.rowid WHERE tasks_fts MATCH ? AND t.done = 0 ORDER BY f.rank LIMIT 5', q
    );
  }

  // Tercihler (kullanıcının yardımcıya hatırlatmak istediği bilgiler)
  listPreferences(): Promise<Preference[]> {
    return this.db.getAllAsync<Preference>('SELECT id, body, updated_at FROM preferences ORDER BY updated_at DESC, id DESC LIMIT 100');
  }
  async savePreference(body: string, id?: number): Promise<void> {
    const { text } = redactSensitive(body);
    if (id === undefined) await this.db.runAsync('INSERT INTO preferences(body, updated_at) VALUES (?, ?)', text, this.now());
    else await this.db.runAsync('UPDATE preferences SET body = ?, updated_at = ? WHERE id = ?', text, this.now(), id);
  }
  async deletePreference(id: number): Promise<void> {
    await this.db.runAsync('DELETE FROM preferences WHERE id = ?', id);
  }

  // Araç çalıştırma kayıtları
  async addToolRun(conversationId: number | null, request: string, plan: Plan, report: ExecutionReport): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO tool_runs(conversation_id, request, plan, report, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      conversationId, redactSensitive(request).text, redactJson(plan), redactJson(report), report.status, this.now()
    );
  }
  listToolRuns(limit = 100): Promise<ToolRun[]> {
    return this.db.getAllAsync<ToolRun>('SELECT * FROM tool_runs ORDER BY id DESC LIMIT ?', limit);
  }
  async deleteToolRun(id: number): Promise<void> {
    await this.db.runAsync('DELETE FROM tool_runs WHERE id = ?', id);
  }

  /** Bağlama girecek adaylar; önem sırasına göre. Bütçe core/context.ts içinde uygulanır. */
  async recall(query: string, conversationId: number | null): Promise<MemorySnippet[]> {
    const out: MemorySnippet[] = (await this.listPreferences()).slice(0, 6).map((p) => ({ kind: 'preference', text: p.body }));
    const q = ftsQuery(query);
    if (!q) return out;
    for (const n of await this.searchNotes(query, 4)) out.push({ kind: 'note', text: n.body });
    for (const t of await this.findOpenTasks(query)) out.push({ kind: 'task', text: t.title });
    const old = await this.db.getAllAsync<{ content: string }>(
      "SELECT m.content FROM messages_fts f JOIN messages m ON m.id = f.rowid WHERE messages_fts MATCH ? AND m.role = 'user' AND m.conversation_id IS NOT ? ORDER BY f.rank LIMIT 3",
      q, conversationId
    );
    for (const m of old) out.push({ kind: 'message', text: m.content });
    return out;
  }

  /** Ayarlar dışındaki tüm kişisel verileri siler. */
  async wipe(): Promise<void> {
    await this.db.execAsync(
      'BEGIN; DELETE FROM tool_runs; DELETE FROM conversations; DELETE FROM messages; DELETE FROM notes; DELETE FROM tasks; DELETE FROM preferences; COMMIT; PRAGMA wal_checkpoint(TRUNCATE); VACUUM;'
    );
  }
}

function redactJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (typeof v === 'string' ? redactSensitive(v).text : v));
}
