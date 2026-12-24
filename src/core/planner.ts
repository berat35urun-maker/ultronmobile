import { candidateTools, isToolName, mentionedApps, TOOLS, validateArgs, type AppId, type ArgSchema, type ToolName } from './tools';
import { foldTr } from './text';
import { parseTurkishTime, toLocalIso } from './time';

export const PLAN_VERSION = 1;
export const MAX_STEPS = 3;

export interface PlanStep {
  tool: ToolName;
  args: Record<string, string>;
}
/** Kalıcı ve doğrulanabilir plan biçimi. */
export interface Plan {
  version: typeof PLAN_VERSION;
  steps: PlanStep[];
}
export type PlanOutcome =
  | { kind: 'chat' }
  | { kind: 'plan'; plan: Plan }
  | { kind: 'invalid'; error: string; raw: string };

/** Modele kısıtlı JSON ürettiren arayüz; gerçek uygulaması services/llm.ts, testlerde sahtesi kullanılır. */
export type JsonGenerator = (req: { system: string; user: string; schema: object; signal?: AbortSignal }) => Promise<string>;

export function selectionSchema(candidates: readonly ToolName[]): object {
  return {
    type: 'object',
    properties: {
      tools: { type: 'array', items: { type: 'string', enum: [...candidates, 'none'] }, minItems: 1, maxItems: MAX_STEPS },
    },
    required: ['tools'],
    additionalProperties: false,
  };
}

const SELECT_SYSTEM = (candidates: readonly ToolName[]) => `Kullanıcının isteğini yerine getirecek araçları sırayla seç. Yalnızca JSON yaz.
Araçlar:
${candidates.map((c) => `- ${c}: ${TOOLS[c].description}`).join('\n')}
- none: istek bir komut değil, sohbet ya da soru
Çoğu istek için tek araç yeterlidir.`;

/** Araç başına tek görevli kısa istem + örnek: 0.6B modelin alanları karıştırmasını önler. */
const ARG_EXAMPLES: Record<ToolName, string> = {
  note_create: 'İstek: Not al: yarın süt alınacak\n{"body":"yarın süt alınacak"}',
  note_search: 'İstek: araba ile ilgili notlarımı göster\n{"query":"araba"}\nİstek: tüm notlarımı listele\n{"query":""}',
  task_add: 'İstek: görev listeme faturayı ödemeyi ekle\n{"title":"faturayı öde"}',
  task_list: '',
  task_complete: 'İstek: faturayı öde görevini tamamladım\n{"title":"faturayı öde"}',
  reminder_schedule:
    'İstek: 20 dakika sonra bana çayı kapatmamı hatırlat\n{"text":"çayı kapat"}\nİstek: yarın sabah 9\'da ilacımı hatırlat\n{"text":"ilacımı al"}',
  app_open:
    'İstek: haritada Kadıköy iskelesini aç\n{"app":"harita","query":"Kadıköy iskelesi"}\nİstek: spotify aç\n{"app":"spotify","query":""}',
};

function argsSystem(tool: ToolName): string {
  const extra =
    tool === 'reminder_schedule'
      ? '\nYalnızca ne hatırlatılacağını yaz; zamanı yazma.'
      : tool === 'app_open'
        ? '\n"query" alanına yalnızca kullanıcının söylediği yer, arama, numara ya da adresi yaz; söylemediyse boş bırak.'
        : '';
  return `Kullanıcının isteğinden "${TOOLS[tool].label}" aracının alanlarını çıkar. Yalnızca JSON yaz. Kullanıcının söylemediği bilgiyi ekleme.${extra}
${ARG_EXAMPLES[tool]}`;
}

/** Model çıktısından ilk tam JSON nesnesini alır; yarım kalmışsa hata verir (onarmaya çalışmaz). */
export function parseJsonObject(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('JSON nesnesi yok');
  return JSON.parse(raw.slice(start, end + 1));
}

/** Diskten ya da modelden gelen her plan aynı kapıdan geçer. */
export function validatePlan(value: unknown): { ok: true; plan: Plan } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null) return { ok: false, error: 'plan nesne değil' };
  const { version, steps, ...rest } = value as Record<string, unknown>;
  if (version !== PLAN_VERSION) return { ok: false, error: 'plan sürümü desteklenmiyor' };
  if (Object.keys(rest).length) return { ok: false, error: `bilinmeyen plan alanı: ${Object.keys(rest)[0]}` };
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > MAX_STEPS) return { ok: false, error: 'adım sayısı geçersiz' };
  const out: PlanStep[] = [];
  for (const [i, step] of steps.entries()) {
    if (typeof step !== 'object' || step === null) return { ok: false, error: `adım ${i + 1} geçersiz` };
    const { tool, args } = step as Record<string, unknown>;
    if (!isToolName(tool)) return { ok: false, error: `adım ${i + 1}: izinli olmayan araç` };
    const checked = validateArgs(tool, args);
    if (!checked.ok) return { ok: false, error: `adım ${i + 1}: ${checked.error}` };
    out.push({ tool, args: checked.args });
  }
  return { ok: true, plan: { version: PLAN_VERSION, steps: out } };
}

const tokens = (text: string) => foldTr(text).split(/[^a-z0-9]+/).filter(Boolean);

/** Modelin bozduğu ekleri kullanıcının söylediği kelimeyle değiştirir ("toplantalar" → "toplantı"). */
export function snapToSource(value: string, input: string): string {
  const source = input.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const folded = foldTr(input);
  return value.replace(/[\p{L}\p{N}]+/gu, (word) => {
    const w = foldTr(word);
    const same = source.find((s) => foldTr(s) === w);
    if (same) return same;
    if (w.length < 6 || folded.includes(w)) return word;
    return source.find((s) => foldTr(s).slice(0, 6) === w.slice(0, 6)) ?? word;
  });
}

/** Alan değeri kullanıcının cümlesine dayanmalı; modelin uydurduğu içerik kaydedilmez. */
export function isGrounded(value: string, input: string): boolean {
  const words = tokens(value).filter((w) => w.length > 2);
  if (!words.length) return tokens(value).every((w) => tokens(input).includes(w));
  const source = foldTr(input);
  const hits = words.filter((w) => source.includes(w.slice(0, Math.max(4, Math.ceil(w.length * 0.7))))).length;
  return hits / words.length >= 0.75;
}

/** Komut kalıplarını ayıklayıp kullanıcının kendi sözünü bırakır. */
export function stripCommand(input: string): string {
  return input
    .trim()
    .replace(/^(?:lütfen\s+)?(?:bana\s+)?(?:(?:şunu\s+)?not\s+(?:al|et|olarak kaydet)|not\s+olarak)\s*[:,-]?\s*/iu, '')
    .replace(/^(?:görev(?:ler)?(?:\s+liste(?:si|m|si?n)?[ea]?|ime|lerime)?|yapılacaklar(?:\s+liste(?:sine|me|m))?)\s*[:,]?\s+/iu, '')
    .replace(/\s*(?:(?:diye|olarak)\s+)?(?:not\s+(?:al|et)|notlar(?:ıma|a)\s+ekle|(?:görev(?:lerime| listeme)\s+)?(?:ekle|yaz|kaydet|koy))(?:r\s+m[ıi]s[ıi]n)?\s*[.!?]*$/iu, '')
    .trim();
}

const CONTENT_FIELDS: Partial<Record<ToolName, string>> = { note_create: 'body', task_add: 'title', reminder_schedule: 'text' };
/** Kullanıcının sözünün birebir korunması gereken yerler. */
const VERBATIM = new Set<ToolName>(['note_create', 'task_add']);

/** Arama sorgusu bozuksa kullanıcının cümlesinden konu sözcükleri alınır; arama yan etkisiz olduğu için güvenlidir. */
function searchTopic(input: string): string {
  return input
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => !/^(not(u|um|umu|lar\w*)?|tum|hepsi\w*|hakkinda|ilgili|ile|ne|neler|var|mi|bana|lutfen|bul|ara|goster|listele|getir|oku|soyle|bak)?$/.test(foldTr(w)))
    .join(' ')
    .slice(0, 80);
}

function groundArgs(tool: ToolName, args: Record<string, unknown>, input: string): Record<string, unknown> {
  const out = { ...args };
  const content = CONTENT_FIELDS[tool];
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== 'string' || key === 'app') continue;
    const snapped = snapToSource(value, input);
    if (key === content) {
      const own = stripCommand(input);
      const useOwn = own !== '' && (!isGrounded(snapped, input) || (VERBATIM.has(tool) && own !== input.trim()));
      out[key] = useOwn ? own.slice(0, TOOLS[tool].schema.properties[key]!.maxLength) : snapped;
    } else out[key] = tool === 'note_search' ? searchTopic(isGrounded(snapped, input) ? snapped : input) : snapped;
    if (!isGrounded(out[key] as string, input)) throw new Error(`${key} kullanıcının söylediğine dayanmıyor`);
  }
  return out;
}

/** Modelden istenen alanlar: hesaplanan ya da kopyalanan alanlar modele hiç sorulmaz. */
function modelSchema(tool: ToolName, input: string): ArgSchema {
  const { schema } = TOOLS[tool];
  if (tool === 'app_open') {
    return { ...schema, properties: { ...schema.properties, app: { type: 'string', enum: mentionedApps(input) } } };
  }
  if (tool !== 'reminder_schedule') return schema;
  return { ...schema, properties: { text: schema.properties.text! }, required: ['text'] };
}

export async function makePlan(
  input: string,
  generate: JsonGenerator,
  opts: { now: Date; signal?: AbortSignal }
): Promise<PlanOutcome> {
  const candidates = candidateTools(input);
  if (!candidates.length) return { kind: 'chat' };
  let raw = '';
  try {
    raw = await generate({ system: SELECT_SYSTEM(candidates), user: input, schema: selectionSchema(candidates), signal: opts.signal });
    const selected = (parseJsonObject(raw) as { tools?: unknown }).tools;
    if (!Array.isArray(selected)) throw new Error('tools listesi yok');
    const tools = [...new Set(selected)].filter((t) => t !== 'none');
    if (!tools.length) return { kind: 'chat' };
    const steps: PlanStep[] = [];
    for (const tool of tools) {
      if (!isToolName(tool) || !candidates.includes(tool)) throw new Error('izinli olmayan araç');
      let args: Record<string, unknown> = {};
      let when: Date | null = null;
      if (tool === 'reminder_schedule') {
        when = parseTurkishTime(input, opts.now);
        if (!when) return { kind: 'invalid', error: 'zaman-belirsiz', raw: '' };
      }
      const schema = modelSchema(tool, input);
      if (schema.required.length) {
        raw = await generate({ system: argsSystem(tool), user: `İstek: ${input}`, schema, signal: opts.signal });
        args = groundArgs(tool, parseJsonObject(raw) as Record<string, unknown>, input);
        if (tool === 'app_open' && !mentionedApps(input).includes(args.app as AppId)) throw new Error('istenmeyen uygulama');
      }
      if (when) args = { ...args, when: toLocalIso(when), source: input.slice(0, 300) };
      steps.push({ tool, args: args as Record<string, string> });
    }
    const checked = validatePlan({ version: PLAN_VERSION, steps });
    if (!checked.ok) throw new Error(checked.error);
    return { kind: 'plan', plan: checked.plan };
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    return { kind: 'invalid', error: e instanceof Error ? e.message : String(e), raw };
  }
}
