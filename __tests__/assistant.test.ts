import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CRISIS_REPLY, GENTLE_REPLY, PERSONA_LINES } from '../src/core/persona';
import { DEFAULT_PREFS, type Prefs } from '../src/core/prefs';
import { Assistant, UserError, type AssistantDeps, type Phase, type Reminder } from '../src/services/assistant';
import { migrate, Store } from '../src/services/db';
import { createToolHandlers, type System } from '../src/services/toolHandlers';
import { openTestDb } from './helpers/sqlite';

const NOW = new Date(2026, 11, 24, 14, 0);

// Çevrimdışı güvence: asistan akışındaki hiçbir kod ağ isteği yapmamalı.
const network = jest.fn(() => { throw new Error('ağ isteği'); });
beforeAll(() => { globalThis.fetch = network as unknown as typeof fetch; });
afterEach(() => expect(network).not.toHaveBeenCalled());

async function setup(over: Partial<AssistantDeps> = {}, prefs: Partial<Prefs> = {}, dbPath?: string) {
  const db = openTestDb(dbPath);
  await migrate(db);
  const store = new Store(db);
  const scheduled: Reminder[] = [];
  const opened: string[] = [];
  const system: System = {
    platform: 'android',
    now: () => NOW,
    scheduleNotification: async (text, _b, at) => (scheduled.push({ id: `n${scheduled.length}`, text, at: at.getTime() }), `n${scheduled.length - 1}`),
    isNotificationScheduled: async (id) => scheduled.some((s) => s.id === id),
    canOpen: async () => true,
    open: async (url) => void opened.push(url),
    openOwnSettings: async () => {},
  };
  const json: string[] = [];
  const spoken: string[] = [];
  const prompts: string[] = [];
  let answer = 'Yanıt.';
  const assistant = new Assistant({
    store,
    llm: {
      ensureLoaded: async () => null,
      generateJson: async () => json.shift() ?? '{',
      chat: async ({ buildTurns, onText }) => {
        prompts.push(buildTurns({ contextLen: 4096, systemTokens: 600 }).map((t) => t.content).join('\n---\n'));
        onText(answer);
        return { text: answer, complete: true };
      },
    },
    stt: { listen: async ({ finish, onRecorded }) => (await finish, onRecorded(), 'Sen kimsin?') },
    tts: { speak: async (t) => void spoken.push(t) },
    reminders: { pending: async () => scheduled },
    handlers: createToolHandlers(store, system),
    prefs: () => ({ ...DEFAULT_PREFS, ...prefs }),
    now: () => NOW,
    ...over,
  });
  const phases: Phase[] = ['idle'];
  assistant.state.subscribe(() => {
    const { phase } = assistant.state.get();
    if (phases[phases.length - 1] !== phase) phases.push(phase);
  });
  const last = () => assistant.state.get().messages.at(-1)?.content ?? '';
  return { db, store, assistant, scheduled, opened, json, spoken, prompts, phases, last, system, setAnswer: (a: string) => (answer = a) };
}

test('sohbet: kaydeder, seslendirir, durumlar gerçek akışı izler', async () => {
  const t = await setup();
  await t.assistant.send('Merhaba');
  expect(t.last()).toBe('Yanıt.');
  expect(t.spoken).toEqual(['Yanıt.']);
  expect(t.phases).toEqual(['idle', 'thinking', 'loading', 'thinking', 'speaking', 'idle']);
  const [c] = await t.store.listConversations();
  expect((await t.store.listMessages(c!.id)).map((m) => m.content)).toEqual(['Merhaba', 'Yanıt.']);
});
test('ses: bitirince yazıya çevirip yanıtlar', async () => {
  const t = await setup();
  const run = t.assistant.listen();
  await new Promise((r) => setTimeout(r, 0));
  expect(t.assistant.state.get().phase).toBe('listening');
  t.assistant.finishListening();
  await run;
  expect(t.assistant.state.get().messages[0]!.content).toBe('Sen kimsin?');
  expect(t.phases.slice(0, 3)).toEqual(['idle', 'listening', 'transcribing']);
});
test('hatırlatıcı: sistemde doğrulanır, durum sorusu gerçek kayıttan yanıtlanır', async () => {
  const t = await setup();
  t.json.push('{"tools":["reminder_schedule"]}', '{"text":"ocağı kapat"}');
  await t.assistant.send('10 dakika sonra ocağı kapatmamı hatırlat');
  expect(t.scheduled).toEqual([{ id: 'n0', text: 'ocağı kapat', at: new Date(2026, 11, 24, 14, 10).getTime() }]);
  expect(t.last()).toContain('Hatırlatıcı kuruldu');
  await t.assistant.send('Hatırlatıcı kurdun mu?');
  expect(t.last()).toContain('ocağı kapat — 24.12.2026 14:10');
  expect((await t.store.listToolRuns())[0]!.status).toBe('succeeded');
});
test('bildirim izni yoksa başarı bildirilmez', async () => {
  const t = await setup();
  t.system.scheduleNotification = async () => null;
  t.json.push('{"tools":["reminder_schedule"]}', '{"text":"ocağı kapat"}');
  await t.assistant.send('10 dakika sonra ocağı kapatmamı hatırlat');
  expect(t.last()).toContain('izni verilmedi');
  expect(t.last()).toContain(PERSONA_LINES.failed[0]);
});
test('uygulama açma onay ister; ret açmaz, onay açar', async () => {
  const t = await setup();
  for (const ok of [false, true]) {
    t.json.push('{"tools":["app_open"]}', '{"app":"spotify","query":""}');
    const off = t.assistant.state.subscribe(() => {
      if (t.assistant.state.get().approval) setTimeout(() => t.assistant.resolveApproval(ok), 0);
    });
    await t.assistant.send('Spotify aç');
    off();
    expect(t.opened).toHaveLength(ok ? 1 : 0);
  }
  expect(t.phases).toContain('awaiting-approval');
});
test('başka uygulama öne geçince sonuç kaydedilir ama seslendirilmez', async () => {
  const t = await setup({ visible: () => false });
  t.json.push('{"tools":["app_open"]}', '{"app":"spotify","query":""}');
  t.assistant.state.subscribe(() => t.assistant.state.get().approval && setTimeout(() => t.assistant.resolveApproval(true), 0));
  await t.assistant.send('Spotify aç');
  expect(t.last()).toContain('açıldı');
  expect(t.spoken).toEqual([]);
});
test('geçersiz plan güvenli metne döner, hiçbir şey yazılmaz', async () => {
  const t = await setup();
  await t.assistant.send('Not al: süt bitti');
  expect(t.last()).toBe(PERSONA_LINES.invalidPlan);
  expect(await t.store.listNotes()).toEqual([]);
});
test('kriz iletisi modele ve veritabanına gitmez', async () => {
  const t = await setup();
  await t.assistant.send('Artık yaşamak istemiyorum');
  expect(t.last()).toBe(CRISIS_REPLY);
  expect(t.prompts).toEqual([]);
  expect(await t.store.listConversations()).toEqual([]);
  await t.assistant.send('Babamı kaybettim');
  expect(t.last()).toBe(GENTLE_REPLY);
});
test('durdurma üretimi keser ve yarım yanıtı işaretler', async () => {
  const t = await setup({
    llm: {
      ensureLoaded: async () => null,
      generateJson: async () => '',
      chat: ({ onText, signal }) => (onText('Yarım'), new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))))),
    },
  });
  const run = t.assistant.send('Merhaba');
  while (!t.assistant.state.get().draft) await new Promise((r) => setTimeout(r, 0));
  await t.assistant.stop();
  await run;
  expect(t.last()).toBe('Yarım… (durduruldu)');
  expect(t.spoken).toEqual([]);
  expect(t.assistant.state.get().phase).toBe('idle');
});
test('yeni istek öncekini keser; hata uygulamayı kilitlemez', async () => {
  const t = await setup({ stt: { listen: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) } });
  const first = t.assistant.listen();
  await t.assistant.send('Merhaba');
  await first;
  expect(t.last()).toBe('Yanıt.');
  const bad = await setup({ stt: { listen: async () => { throw new UserError('Mikrofon izni verilmedi.', 'settings'); } } });
  await bad.assistant.listen();
  expect(bad.assistant.state.get()).toMatchObject({ phase: 'idle', notice: { action: 'settings' } });
});
test('geçmiş kapalıyken hiçbir mesaj diske yazılmaz', async () => {
  const t = await setup({}, { saveHistory: false });
  await t.assistant.send('Merhaba');
  expect(await t.store.listConversations()).toEqual([]);
});
test('uygulama kapanıp açılınca kayıtlar durur ve yeni konuşmada hatırlanır', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kor-')), 'kor.db');
  const a = await setup({}, {}, path);
  a.json.push('{"tools":["note_create"]}', '{"body":"yedek anahtar komşuda"}');
  await a.assistant.send('Not al: yedek anahtar komşuda');
  a.db.close();
  const b = await setup({}, {}, path);
  expect((await b.store.listNotes()).map((n) => n.body)).toEqual(['yedek anahtar komşuda']);
  await b.assistant.send('Anahtar nerede?');
  expect(b.prompts[0]).toContain('(not) yedek anahtar komşuda');
  b.db.close();
});
test('hassas bilgi diske ulaşmaz; silinen kayıt dosyada kalmaz', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kor-'));
  const path = join(dir, 'kor.db');
  const t = await setup({}, {}, path);
  await t.assistant.send('kart numaram 4111 1111 1111 1111');
  await t.store.addNote('SILINECEKMETIN');
  expect(readFileSync(path).toString('latin1') + readFileSync(`${path}-wal`).toString('latin1')).not.toContain('4111 1111');
  await t.store.deleteNote((await t.store.listNotes())[0]!.id);
  await t.store.wipe();
  t.db.close();
  expect(readFileSync(path).toString('latin1').toLowerCase()).not.toContain('silinecekmetin');
});
test('görev: Türkçe arama, düzenleme ve belirsiz eşleşme', async () => {
  const t = await setup();
  await t.store.addTask('Ekmek al');
  const milk = await t.store.addTask('IŞIK faturasını öde');
  expect((await t.store.findOpenTasks('ışık'))[0]!.id).toBe(milk.id);
  await t.store.updateTask(milk.id, { title: 'Ekmek fırınını ara' });
  expect(await t.store.findOpenTasks('ışık')).toEqual([]);
  const h = createToolHandlers(t.store, t.system);
  const r = await h.task_complete({ title: 'ekmek' }, new AbortController().signal);
  expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/Birden fazla/) });
  expect((await t.store.listTasks()).every((x) => !x.done)).toBe(true);
});
test('konuşma silinince iletileri de silinir', async () => {
  const t = await setup();
  await t.assistant.send('Merhaba');
  const [c] = await t.store.listConversations();
  await t.store.deleteConversation(c!.id);
  expect(await t.store.listMessages(c!.id)).toEqual([]);
});
