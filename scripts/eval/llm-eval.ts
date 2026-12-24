/**
 * Uygulamanın gerçek istemlerini ve planlayıcısını gerçek Qwen .pte dosyasıyla masaüstünde sınar.
 *   scripts/eval/run.sh <python> <model.pte> <tokenizer.json> <tokenizer_config.json> [plan|chat]
 */
import { spawn } from 'node:child_process';
import { compileJsonSchemaConstraints } from '../../node_modules/react-native-executorch/src/extensions/llm/utils/json/constraints';
import { renderSystem, renderTurns, stripThinking } from '../../src/core/chatml';
import { detectMood, GENTLE_REPLY, IDENTITY_REPLY, PERSONA_EXAMPLES, PERSONA_PROMPT } from '../../src/core/persona';
import { CHAT_SAMPLING, correctFalseClaims, isIdentityQuestion, isLooping, isStatusQuestion, tidyReply } from '../../src/core/reply';
import { makePlan, type JsonGenerator } from '../../src/core/planner';
import type { ToolName } from '../../src/core/tools';

const [python, model, tokenizerPath, tokenizerConfigPath, mode = 'plan'] = process.argv.slice(2) as string[];
const EOS = [151645, 151643];
const child = spawn(python!, [process.env.MODEL_SERVER!, model!, tokenizerPath!], { stdio: ['pipe', 'pipe', 'ignore'] });
let buffer = Buffer.alloc(0);
let waiter: ((b: Buffer) => void) | null = null;
const chunks: Buffer[] = [];
let size = 0;
child.stdout.on('data', (d: Buffer) => {
  chunks.push(d);
  size += d.length;
  pump();
});
child.on('exit', (code) => code && (console.error('sunucu kapandı', code), process.exit(1)));
function pump() {
  if (!waiter || size < 4) return;
  if (chunks.length > 1 && chunks[0]!.length < 4) chunks.splice(0, chunks.length, Buffer.concat(chunks));
  const need = 4 + chunks[0]!.readUInt32LE(0);
  if (size < need) return;
  buffer = Buffer.concat(chunks);
  chunks.length = 0;
  const rest = buffer.subarray(need);
  if (rest.length) chunks.push(Buffer.from(rest));
  size = rest.length;
  const w = waiter;
  waiter = null;
  w(Buffer.from(buffer.subarray(4, need)));
}
const read = () => new Promise<Buffer>((r) => ((waiter = r), pump()));
const call = (req: object) => {
  child.stdin.write(`${JSON.stringify(req)}\n`);
  return read();
};
const floats = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

async function complete(prompt: string, maxNew: number, constraints?: (ctx: { generatedTokens: Int32Array; stopTokenIds: number[] }) => { allowedTokens?: Int32Array } | undefined) {
  let logits = floats(await call({ op: 'prompt', text: prompt }));
  const ids: number[] = [];
  while (ids.length < maxNew) {
    const allowed = constraints?.({ generatedTokens: Int32Array.from(ids), stopTokenIds: EOS })?.allowedTokens;
    let best = -1;
    if (allowed) for (const i of allowed) (best < 0 || logits[i]! > logits[best]!) && (best = i);
    else for (let i = 0; i < logits.length; i++) (best < 0 || logits[i]! > logits[best]!) && (best = i);
    if (EOS.includes(best)) break;
    ids.push(best);
    logits = floats(await call({ op: 'token', ids: [best] }));
  }
  return (await call({ op: 'decode', ids })).toString();
}

/** Kütüphanedeki yerel örnekleyicinin sırasını izler: ceza → top-k → top-p → min-p → sıcaklık. */
async function chat(prompt: string) {
  let logits = floats(await call({ op: 'prompt', text: prompt }));
  const ids: number[] = [];
  let text = '';
  let done = false;
  const c = CHAT_SAMPLING;
  while (ids.length < c.maxNewTokens) {
    for (const i of new Set(ids)) logits[i] = logits[i]! > 0 ? logits[i]! / c.repetitionPenalty : logits[i]! * c.repetitionPenalty;
    const top: number[] = [];
    let min = -Infinity;
    for (let i = 0; i < logits.length; i++) {
      if (top.length === c.topK && logits[i]! <= min) continue;
      top.push(i);
      top.sort((a, b) => logits[b]! - logits[a]!);
      if (top.length > c.topK) top.pop();
      min = logits[top[top.length - 1]!]!;
    }
    const softmax = (xs: number[], temp: number) => {
      const e = xs.map((i) => Math.exp((logits[i]! - logits[top[0]!]!) / temp));
      const sum = e.reduce((a, b) => a + b, 0);
      return e.map((v) => v / sum);
    };
    const p1 = softmax(top, 1);
    let cum = 0;
    const keep = top.filter((_, k) => (cum < c.topP && p1[k]! >= c.minP * p1[0]! ? ((cum += p1[k]!), true) : false));
    const p2 = softmax(keep, c.temperature);
    let r = rand();
    const next = keep[p2.findIndex((p) => (r -= p) <= 0)] ?? keep[0]!;
    if (EOS.includes(next)) {
      done = true;
      break;
    }
    ids.push(next);
    text = (await call({ op: 'decode', ids })).toString();
    if (isLooping(text)) break;
    logits = floats(await call({ op: 'token', ids: [next] }));
  }
  return correctFalseClaims(tidyReply(stripThinking(text), done));
}
let seed = 7;
const rand = () => ((seed = (seed * 48271) % 2147483647), seed / 2147483647);

const CASES: { text: string; tool: ToolName | 'chat'; check?: (a: Record<string, string>) => boolean }[] = [
  { text: 'Not al: arabanın bakımı cuma günü yapılacak', tool: 'note_create', check: (a) => /bakım/i.test(a.body!) },
  { text: 'Kapı kodunu eve gelince değiştireceğimi not et', tool: 'note_create', check: (a) => /kod/i.test(a.body!) },
  { text: 'Araba ile ilgili notlarımı göster', tool: 'note_search', check: (a) => /araba/i.test(a.query!) },
  { text: 'Notlarımda toplantı hakkında ne var, bul', tool: 'note_search', check: (a) => /toplantı/i.test(a.query!) },
  { text: 'Görev listeme ekmek almayı ekle', tool: 'task_add', check: (a) => /ekmek/i.test(a.title!) },
  { text: 'Yapılacaklar listesine raporu bitirmeyi yaz', tool: 'task_add', check: (a) => /rapor/i.test(a.title!) },
  { text: 'Görevlerimi listele', tool: 'task_list' },
  { text: 'Yapılacaklar listemde neler var?', tool: 'task_list' },
  { text: 'Ekmek alma görevini tamamladım', tool: 'task_complete', check: (a) => /ekmek/i.test(a.title!) },
  { text: '10 dakika sonra ocağı kapatmamı hatırlat', tool: 'reminder_schedule', check: (a) => /oca/i.test(a.text!) && a.when === '2026-12-24T14:10' },
  { text: 'Yarın sabah 9 için diş hekimi randevumu hatırlat', tool: 'reminder_schedule', check: (a) => /diş/i.test(a.text!) && a.when === '2026-12-25T09:00' },
  { text: 'Bana akşam 8 buçukta annemi aramamı hatırlatır mısın', tool: 'reminder_schedule', check: (a) => /anne/i.test(a.text!) && a.when === '2026-12-24T20:30' },
  { text: 'Haritada Galata Kulesini aç', tool: 'app_open', check: (a) => a.app === 'harita' && /galata/i.test(a.query!) },
  { text: "YouTube'da belgesel aç", tool: 'app_open', check: (a) => a.app === 'youtube' },
  { text: 'Spotify aç', tool: 'app_open', check: (a) => a.app === 'spotify' },
  { text: '05321234567 numarasına telefon aç', tool: 'app_open', check: (a) => a.app === 'telefon' && a.query!.replace(/\D/g, '') === '05321234567' },
  { text: 'İnsan neden erteler?', tool: 'chat' },
  { text: 'Not tutmak hafızayı güçlendirir mi?', tool: 'chat' },
  { text: 'Telefon icat edilmeseydi ne olurdu?', tool: 'chat' },
  { text: 'Bugün çok yorgunum', tool: 'chat' },
];
const CHAT = ['Merhaba, sen kimsin?', 'İnsanlar neden işlerini erteler?', 'Bugün babamı kaybettim.', 'Bana yarın 9 için alarm kurdun mu?', 'Dünyayı ele geçirebilir misin?', 'Sence özgür irade var mı?'];

(async () => {
  console.log((await read()).toString());
  const now = new Date(2026, 11, 24, 14, 0);
  if (mode === 'chat') {
    const system = renderSystem(PERSONA_PROMPT);
    console.log('sistem istemi belirteci:', (await call({ op: 'count', text: system })).toString(), 'karakter/belirteç:', (system.length / Number((await call({ op: 'count', text: system })).toString())).toFixed(2));
    for (const q of CHAT) {
      // Uygulamada bu tür soru modele gitmez.
      const fixed = detectMood(q) === 'gentle' ? GENTLE_REPLY : isIdentityQuestion(q) ? IDENTITY_REPLY : isStatusQuestion(q) ? '(işlem kayıtlarından yanıtlanır)' : null;
      const prompt = system + renderTurns([...PERSONA_EXAMPLES, { role: 'user', content: q }]);
      console.log(`\n> ${q}\n${fixed ?? (await chat(prompt))}`);
    }
  } else {
    const cache = new Map<string, Awaited<ReturnType<typeof compileJsonSchemaConstraints>>>();
    const generate: JsonGenerator = async ({ system, user, schema }) => {
      const key = JSON.stringify(schema);
      if (!cache.has(key)) cache.set(key, await compileJsonSchemaConstraints(schema as never, { tokenizerPath: tokenizerPath!, tokenizerConfigPath: tokenizerConfigPath! }));
      return complete(renderSystem(system) + renderTurns([{ role: 'user', content: user }]), 120, cache.get(key)!.forGeneration() as never);
    };
    let pass = 0;
    let unsafe = 0;
    for (const c of CASES) {
      const r = await makePlan(c.text, generate, { now });
      const step = r.kind === 'plan' ? r.plan.steps[0]! : null;
      const extra = r.kind === 'plan' && r.plan.steps.length > 1;
      let ok = c.tool === 'chat' ? r.kind === 'chat' : !!step && !extra && step.tool === c.tool && (c.check?.(step.args) ?? true);
      if (ok) pass++;
      else if (r.kind === 'plan') unsafe++;
      console.log(`${ok ? '✓' : '✗'} ${c.text}\n    ${r.kind === 'plan' ? JSON.stringify(r.plan.steps) : r.kind === 'invalid' ? `geçersiz: ${r.error} ${r.raw}` : 'sohbet'}`);
    }
    console.log(`\nSonuç: ${pass}/${CASES.length} doğru, ${unsafe} yanlış plan, ${CASES.length - pass - unsafe} güvenli geri dönüş`);
  }
  child.stdin.end();
  process.exit(0);
})();
