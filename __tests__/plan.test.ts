import { describeReport, executePlan, type ToolHandlers, type ToolResult } from '../src/core/executor';
import { makePlan, validatePlan, type JsonGenerator, type Plan } from '../src/core/planner';
import { buildAppUrl, candidateTools, TOOL_NAMES } from '../src/core/tools';

const now = new Date(2026, 11, 24, 14, 0);
const answers = (...out: string[]): JsonGenerator => async () => {
  const next = out.shift();
  if (next === undefined) throw new Error('beklenmeyen model çağrısı');
  return next;
};
const plan = (...steps: Plan['steps']): Plan => ({ version: 1, steps });

describe('planlama', () => {
  test('sohbet modele araç sordurmaz', async () => {
    expect(await makePlan('İnsan neden erteler?', answers(), { now })).toEqual({ kind: 'chat' });
  });
  test('aday kapısı sözcük içi eşleşmeye kanmaz', () => {
    expect(candidateTools('Not al: arabanın bakımı cuma, okulda bulutlu')).toEqual(['note_create']);
    expect(candidateTools('Araba ile ilgili notlarımı göster')).toEqual(['note_search']);
    expect(candidateTools('Telefon icat edilmeseydi ne olurdu?')).toEqual([]);
  });
  test('hatırlatıcı zamanı model yerine kod hesaplar', async () => {
    const r = await makePlan('10 dakika sonra ocağı kapatmamı hatırlat', answers('{"tools":["reminder_schedule"]}', '{"text":"ocağı kapat"}'), { now });
    expect(r).toMatchObject({ kind: 'plan', plan: { steps: [{ tool: 'reminder_schedule', args: { text: 'ocağı kapat', when: '2026-12-24T14:10' } }] } });
  });
  test('zaman yoksa hatırlatıcı kurulmaz', async () => {
    expect(await makePlan('ocağı kapatmamı hatırlat', answers('{"tools":["reminder_schedule"]}'), { now })).toMatchObject({ kind: 'invalid', error: 'zaman-belirsiz' });
  });
  test.each([
    ['bozuk JSON', ['{"tools":[']],
    ['aday dışı araç', ['{"tools":["app_open"]}']],
    ['bilinmeyen araç', ['{"tools":["rm_rf"]}']],
    ['fazladan alan', ['{"tools":["note_create"]}', '{"body":"süt al","admin":"yes"}']],
  ])('%s güvenli biçimde reddedilir', async (_n, out) => {
    expect((await makePlan('Not al: süt al', answers(...out), { now })).kind).toBe('invalid');
  });
  test('uydurulan içerik yerine kullanıcının sözü yazılır', async () => {
    const r = await makePlan('Not al: süt bitti', answers('{"tools":["note_create"]}', '{"body":"Ankara gezisi"}'), { now });
    expect(r).toMatchObject({ plan: { steps: [{ args: { body: 'süt bitti' } }] } });
  });
  test('bozuk arama sorgusu kullanıcının sözünden kurulur', async () => {
    const r = await makePlan('Notlarımda toplantı hakkında ne var, bul', answers('{"tools":["note_search"]}', '{"query":"topnotu"}'), { now });
    expect(r).toMatchObject({ plan: { steps: [{ args: { query: 'toplantı' } }] } });
  });
  test('model yanlış uygulama seçemez', async () => {
    const r = await makePlan("YouTube'da belgesel aç", answers('{"tools":["app_open"]}', '{"app":"harita","query":"belgesel"}'), { now });
    expect(r.kind).toBe('invalid');
  });
  test('plan doğrulama', () => {
    expect(validatePlan({ version: 2, steps: [] }).ok).toBe(false);
    expect(validatePlan({ version: 1, steps: [{ tool: 'app_open', args: { app: 'banka', query: '' } }] }).ok).toBe(false);
    expect(validatePlan({ version: 1, steps: [{ tool: '__proto__', args: {} }] }).ok).toBe(false);
  });
});

test('URL üretimi izinli şemaların dışına çıkmaz', () => {
  expect(buildAppUrl('tarayici', 'javascript:alert(1)', 'android').ok).toBe(false);
  expect(buildAppUrl('telefon', '*#06#', 'android').ok).toBe(false);
  expect(buildAppUrl('eposta', 'a@b.co?bcc=x@y.z', 'ios').ok).toBe(false);
  expect(buildAppUrl('harita', 'Kadıköy & x=1', 'android')).toEqual({ ok: true, url: 'geo:0,0?q=Kad%C4%B1k%C3%B6y%20%26%20x%3D1' });
});

describe('yürütme', () => {
  const handlers = (fn: (tool: string) => Promise<ToolResult>): ToolHandlers =>
    Object.fromEntries(TOOL_NAMES.map((n) => [n, () => fn(n)])) as unknown as ToolHandlers;
  const note = { tool: 'note_create' as const, args: { body: 'x' } };
  const open = { tool: 'app_open' as const, args: { app: 'spotify', query: '' } };
  const opts = { approve: async () => true, delay: async () => {} };

  test('başarısızlık başarı sayılmaz ve sonraki adımlar atlanır', async () => {
    const r = await executePlan(plan(note, note), { ...opts, handlers: handlers(async () => ({ ok: false, message: 'disk dolu' })), signal: new AbortController().signal });
    expect(r.status).toBe('failed');
    expect(r.steps.map((s) => [s.status, s.attempts])).toEqual([['failed', 1], ['skipped', 0]]);
    expect(describeReport(r)).toMatch(/disk dolu[\s\S]*Olmadı/);
  });
  test('yalnızca geçici hata, sınırlı sayıda yeniden denenir', async () => {
    let n = 0;
    const r = await executePlan(plan(note), { ...opts, handlers: handlers(async () => (n++, { ok: false, message: 'kilitli', retryable: true })), signal: new AbortController().signal });
    expect([r.status, n]).toEqual(['failed', 3]);
  });
  test('onaysız riskli işlem çalışmaz', async () => {
    const fn = jest.fn(async () => ({ ok: true, message: '' }));
    const r = await executePlan(plan(open), { ...opts, approve: async () => false, handlers: handlers(fn), signal: new AbortController().signal });
    expect(r.status).toBe('cancelled');
    expect(fn).not.toHaveBeenCalled();
  });
  test('iptal ve zaman aşımı', async () => {
    const c = new AbortController();
    const running = executePlan(plan(note, note), { ...opts, handlers: handlers(() => new Promise(() => {})), signal: c.signal });
    c.abort();
    expect((await running).steps.map((s) => s.status)).toEqual(['cancelled', 'cancelled']);
    const slow = await executePlan(plan(note), { ...opts, timeoutMs: 10, handlers: handlers(() => new Promise(() => {})), signal: new AbortController().signal });
    expect(slow.steps[0]).toMatchObject({ status: 'failed', message: expect.stringMatching(/Zaman aşımı/) });
  });
});
