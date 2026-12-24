import type { ToolHandlers, ToolResult } from '../core/executor';
import { formatDateTr, fromLocalIso } from '../core/time';
import { APP_IDS, buildAppUrl, type AppId } from '../core/tools';
import type { Store } from './db';

/** İşletim sistemi yetenekleri; testte sahtesi verilir. */
export interface System {
  platform: 'android' | 'ios';
  now(): Date;
  /** İzin yoksa null, kurulduysa kimlik döner. */
  scheduleNotification(title: string, body: string, at: Date): Promise<string | null>;
  isNotificationScheduled(id: string): Promise<boolean>;
  canOpen(url: string): Promise<boolean>;
  open(url: string): Promise<void>;
  openOwnSettings(): Promise<void>;
}

const ok = (message: string): ToolResult => ({ ok: true, message });
const fail = (message: string, retryable = false): ToolResult => ({ ok: false, message, retryable });

/** Yalnızca SQLite kilidi geçicidir ve yazmanın gerçekleşmediğini garanti eder. */
async function withDb(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return fail(`Kayıt hatası: ${message}`, /SQLITE_BUSY|database is locked/i.test(message));
  }
}

export function createToolHandlers(store: Store, system: System): ToolHandlers {
  return {
    note_create: ({ body }) =>
      withDb(async () => {
        const note = await store.addNote(body!);
        return ok(`Not kaydedildi: “${note.body}”${note.redacted ? ' (hassas bilgi gizlendi)' : ''}`);
      }),
    note_search: ({ query }) =>
      withDb(async () => {
        const notes = await store.searchNotes(query ?? '');
        if (!notes.length) return ok(query ? `“${query}” ile eşleşen not yok.` : 'Hiç not yok.');
        return ok(`${notes.length} not:\n${notes.map((n) => `• ${n.body}`).join('\n')}`);
      }),
    task_add: ({ title }) => withDb(async () => ok(`Görev eklendi: “${(await store.addTask(title!)).title}”`)),
    task_list: () =>
      withDb(async () => {
        const tasks = await store.listTasks(false, 20);
        return ok(tasks.length ? `${tasks.length} açık görev:\n${tasks.map((t) => `• ${t.title}`).join('\n')}` : 'Açık görev yok.');
      }),
    task_complete: ({ title }) =>
      withDb(async () => {
        const matches = await store.findOpenTasks(title!);
        if (!matches.length) return fail(`“${title}” ile eşleşen açık görev bulunamadı.`);
        if (matches.length > 1) return fail(`Birden fazla görev eşleşti: ${matches.map((m) => `“${m.title}”`).join(', ')}. Hangisi olduğunu söyleyin.`);
        return (await store.updateTask(matches[0]!.id, { done: true })) ? ok(`Görev tamamlandı: “${matches[0]!.title}”`) : fail('Görev güncellenemedi.');
      }),
    reminder_schedule: async ({ text, when, source }) => {
      const at = fromLocalIso(when!);
      if (!at) return fail('Geçersiz zaman.');
      if (at.getTime() <= system.now().getTime()) return fail('Bu zaman geçmişte kaldı.');
      const id = await system.scheduleNotification(text!, source && source !== text ? `“${source}”` : '', at);
      if (id === null) return fail('Bildirim izni verilmedi. İzni sistem ayarlarından açabilirsiniz.');
      // İşletim sisteminin gerçekten kaydettiğini doğrulamadan başarı bildirme.
      if (!(await system.isNotificationScheduled(id))) return fail('Bildirim sistemde doğrulanamadı.');
      return ok(`Hatırlatıcı kuruldu: “${text}” — ${formatDateTr(at)}`);
    },
    app_open: async ({ app, query }) => {
      if (!APP_IDS.includes(app as AppId)) return fail('Bu uygulama izinli listede değil.');
      if (app === 'ayarlar') {
        await system.openOwnSettings();
        return ok('Bu uygulamanın sistem ayarları açıldı.');
      }
      const target = buildAppUrl(app as AppId, query ?? '', system.platform);
      if (!target.ok) return fail(target.error);
      if (!(await system.canOpen(target.url))) return fail(`Bu cihazda “${app}” açılamıyor ya da yüklü değil.`);
      await system.open(target.url);
      return ok(`“${app}” açıldı${query ? `: ${query}` : ''}. Oradaki işlemi sizin tamamlamanız gerekir.`);
    },
  };
}
