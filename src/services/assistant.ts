import type { ChatMessage } from '../core/chatml';
import { buildContext } from '../core/context';
import { describeReport, executePlan, type StepState, type ToolHandlers } from '../core/executor';
import { Observable } from '../core/observable';
import { CRISIS_REPLY, detectMood, GENTLE_PROMPT, GENTLE_REPLY, IDENTITY_REPLY, PERSONA_EXAMPLES, PERSONA_LINES, PERSONA_PROMPT } from '../core/persona';
import { makePlan, type JsonGenerator, type PlanStep } from '../core/planner';
import type { Prefs } from '../core/prefs';
import { CHAT_SAMPLING, correctFalseClaims, isIdentityQuestion, isStatusQuestion, tidyReply } from '../core/reply';
import { toSpeakable } from '../core/text';
import { formatDateTr } from '../core/time';
import type { Store } from './db';

/** Kullanıcıya olduğu gibi gösterilebilen, beklenen hata. */
export class UserError extends Error {
  constructor(message: string, readonly action?: 'models' | 'settings') {
    super(message);
  }
}

export interface LlmPort {
  /** Modeli yükler; küçüğüne düştüyse nedenini döndürür, hiçbiri yüklenemezse UserError atar. */
  ensureLoaded(signal: AbortSignal): Promise<string | null>;
  generateJson: JsonGenerator;
  chat(req: {
    system: string;
    examples: readonly ChatMessage[];
    buildTurns: (window: { contextLen: number; systemTokens: number }) => ChatMessage[];
    onText: (text: string) => void;
    signal: AbortSignal;
  }): Promise<{ text: string; complete: boolean }>;
}
export interface SttPort {
  /** Kaydı `finish` çözülünce ya da konuşma bitince durdurur. Hiç konuşma yoksa boş metin döner. */
  listen(req: { finish: Promise<void>; onLevel: (v: number) => void; onRecorded: () => void; signal: AbortSignal }): Promise<string>;
}
export interface TtsPort {
  speak(text: string, req: { speed: number; intensity: number; onLevel: (v: number) => void; signal: AbortSignal }): Promise<void>;
}
export interface Reminder { id: string; text: string; at: number }
export interface ReminderPort { pending(): Promise<Reminder[]> }

/** Arayüzdeki çekirdek yalnızca bu değere bağlıdır; her değer gerçekten süren işe karşılık gelir. */
export type Phase = 'idle' | 'listening' | 'transcribing' | 'loading' | 'thinking' | 'executing' | 'awaiting-approval' | 'speaking';
export interface UiMessage { key: string; role: 'user' | 'assistant'; content: string }
export interface AssistantState {
  phase: Phase;
  conversationId: number | null;
  messages: UiMessage[];
  draft: string;
  steps: StepState[];
  approval: PlanStep | null;
  notice: { text: string; action?: 'models' | 'settings' } | null;
}

export interface AssistantDeps {
  store: Store;
  llm: LlmPort;
  stt: SttPort;
  tts: TtsPort;
  reminders: ReminderPort;
  handlers: ToolHandlers;
  prefs: () => Prefs;
  now?: () => Date;
  /** Uygulama arka plandaysa yanıt seslendirilmez. */
  visible?: () => boolean;
}

const EMPTY = { conversationId: null, messages: [], draft: '', steps: [], approval: null, notice: null } as const;
const RUN_STATUS: Record<string, string> = { succeeded: 'tamamlandı', partial: 'kısmen tamamlandı', failed: 'başarısız oldu', cancelled: 'iptal edildi' };

export class Assistant {
  readonly state = new Observable<AssistantState>({ phase: 'idle', ...EMPTY, messages: [], steps: [] });
  /** 0..1 ses düzeyi; saniyede çok kez değiştiği için ayrı tutulur. */
  readonly level = new Observable<{ value: number }>({ value: 0 });

  private controller: AbortController | null = null;
  private running: Promise<void> | null = null;
  private finishRecording: (() => void) | null = null;
  private answerApproval: ((ok: boolean) => void) | null = null;
  private keys = 0;

  constructor(private readonly deps: AssistantDeps) {}

  get busy(): boolean {
    return this.running !== null;
  }

  send(text: string): Promise<void> {
    const input = text.trim();
    return input ? this.run((signal) => this.respond(input, signal)) : Promise.resolve();
  }

  listen(): Promise<void> {
    return this.run(async (signal) => {
      this.state.set({ phase: 'listening' });
      const finish = new Promise<void>((resolve) => (this.finishRecording = resolve));
      const text = await this.deps.stt.listen({
        finish,
        signal,
        onLevel: this.setLevel,
        onRecorded: () => {
          this.setLevel(0);
          if (!signal.aborted) this.state.set({ phase: 'transcribing' });
        },
      });
      if (signal.aborted) return;
      if (!text) this.state.set({ notice: { text: 'Konuşma algılanmadı. Mikrofona biraz daha yakın konuşmayı deneyin.' } });
      else await this.respond(text, signal);
    });
  }

  /** Yazılı metni olduğu gibi seslendirir (yeniden dinleme ve ses denemesi). */
  say(text: string): Promise<void> {
    return this.run((signal) => this.speak(text, this.deps.prefs().intensity, signal, true));
  }

  /** Kaydı bitirip çözümlemeye geçer (iptal değildir). */
  finishListening(): void {
    this.finishRecording?.();
  }

  /** Süren her şeyi keser: kayıt, üretim, konuşma, görev. */
  async stop(): Promise<void> {
    this.controller?.abort();
    await this.running;
  }

  resolveApproval(ok: boolean): void {
    this.answerApproval?.(ok);
  }

  dismissNotice(): void {
    this.state.set({ notice: null });
  }

  async newConversation(): Promise<void> {
    await this.stop();
    this.state.set({ ...EMPTY, messages: [], steps: [] });
  }

  async openConversation(id: number): Promise<void> {
    await this.stop();
    const rows = await this.deps.store.listMessages(id);
    this.state.set({
      ...EMPTY,
      steps: [],
      conversationId: id,
      messages: rows.map((m) => ({ key: `db${m.id}`, role: m.role, content: m.content })),
    });
  }

  private setLevel = (value: number): void => this.level.set({ value });

  private async run(job: (signal: AbortSignal) => Promise<void>): Promise<void> {
    // Yeni istek süren konuşmayı/üretimi keser; iki iş asla aynı anda çalışmaz.
    while (this.running) await this.stop();
    const controller = new AbortController();
    this.controller = controller;
    this.state.set({ notice: null, steps: [], draft: '' });
    this.running = (async () => {
      try {
        await job(controller.signal);
      } catch (e) {
        if (!controller.signal.aborted) {
          this.state.set({
            notice:
              e instanceof UserError
                ? { text: e.message, action: e.action }
                : { text: `Beklenmeyen hata: ${e instanceof Error ? e.message : String(e)}` },
          });
        }
      } finally {
        this.finishRecording = null;
        this.answerApproval = null;
        this.setLevel(0);
        this.running = null;
        this.controller = null;
        this.state.set({ phase: 'idle', draft: '', approval: null });
      }
    })();
    await this.running;
  }

  private async respond(input: string, signal: AbortSignal): Promise<void> {
    const mood = detectMood(input);
    if (mood === 'crisis') {
      // Bu içerik kalıcı belleğe yazılmaz.
      this.show('user', input);
      this.show('assistant', CRISIS_REPLY);
      return this.speak(CRISIS_REPLY, 0.2, signal);
    }
    const history = this.state.get().messages;
    this.state.set({ phase: 'thinking' });
    await this.record('user', input);

    let reply: string;
    let intensity = this.deps.prefs().intensity;
    if (mood === 'gentle') {
      intensity = Math.min(intensity, 0.2);
      reply = history.some((m) => m.content === GENTLE_REPLY) ? await this.chat(input, history, true, signal) : GENTLE_REPLY;
    } else if (isIdentityQuestion(input)) reply = IDENTITY_REPLY;
    else if (isStatusQuestion(input)) reply = await this.statusReply();
    else reply = (await this.command(input, signal)) ?? (await this.chat(input, history, false, signal));

    if (!reply) return;
    await this.record('assistant', reply);
    this.state.set({ draft: '' });
    await this.speak(reply, intensity, signal);
  }

  /** İstek bir komutsa çalıştırır ve gerçek sonucu anlatır; sohbetse null döner. */
  private async command(input: string, signal: AbortSignal): Promise<string | null> {
    const { store, llm, handlers } = this.deps;
    const outcome = await makePlan(
      input,
      async (req) => {
        await this.load(signal);
        return llm.generateJson(req);
      },
      { now: this.now(), signal }
    );
    if (outcome.kind === 'chat') return null;
    if (outcome.kind === 'invalid') return outcome.error === 'zaman-belirsiz' ? PERSONA_LINES.needTime : PERSONA_LINES.invalidPlan;

    this.state.set({ phase: 'executing' });
    const report = await executePlan(outcome.plan, {
      handlers,
      signal,
      onUpdate: (steps) => this.state.set({ steps }),
      approve: async (step) => {
        this.state.set({ phase: 'awaiting-approval', approval: step });
        const ok = await new Promise<boolean>((resolve) => {
          this.answerApproval = resolve;
          signal.addEventListener('abort', () => resolve(false));
        });
        this.answerApproval = null;
        this.state.set({ phase: 'executing', approval: null });
        return ok;
      },
    });
    if (this.deps.prefs().saveHistory) await store.addToolRun(this.state.get().conversationId, input, outcome.plan, report);
    return describeReport(report, this.now().getSeconds());
  }

  private async chat(input: string, history: readonly UiMessage[], gentle: boolean, signal: AbortSignal): Promise<string> {
    const { store, llm } = this.deps;
    await this.load(signal);
    const memories = gentle ? [] : await store.recall(input, this.state.get().conversationId);
    let shown = '';
    try {
      const { text, complete } = await llm.chat({
        system: gentle ? GENTLE_PROMPT : PERSONA_PROMPT,
        examples: gentle ? [] : PERSONA_EXAMPLES,
        buildTurns: (window) =>
          buildContext({ ...window, maxNewTokens: CHAT_SAMPLING.maxNewTokens, recent: history, memories, user: input }).turns,
        onText: (t) => {
          shown = t;
          this.state.set({ draft: t });
        },
        signal,
      });
      if (!signal.aborted) return correctFalseClaims(tidyReply(text, complete)) || PERSONA_LINES.badReply;
    } catch (e) {
      if (!signal.aborted) throw e;
    }
    // Yarıda kesilen yanıt tamamlanmış gibi kaydedilmez.
    return shown.trim() ? `${shown.trim()}… (durduruldu)` : '';
  }

  private async load(signal: AbortSignal): Promise<void> {
    this.state.set({ phase: 'loading' });
    const fallback = await this.deps.llm.ensureLoaded(signal);
    if (fallback) this.state.set({ notice: { text: fallback, action: 'models' } });
    if (signal.aborted) throw new Error('aborted');
    this.state.set({ phase: 'thinking' });
  }

  private async statusReply(): Promise<string> {
    const [pending, runs] = await Promise.all([this.deps.reminders.pending(), this.deps.store.listToolRuns(1)]);
    const lines = pending.length
      ? [`Kayıtlara baktım. Bekleyen ${pending.length} hatırlatıcı var:`, ...pending.map((r) => `• ${r.text} — ${formatDateTr(new Date(r.at))}`)]
      : ['Kayıtlara baktım. Bekleyen hatırlatıcı yok.'];
    if (runs[0]) lines.push(`Son işlem: “${runs[0].request}” — ${RUN_STATUS[runs[0].status] ?? runs[0].status}.`);
    return lines.join('\n');
  }

  private async speak(text: string, intensity: number, signal: AbortSignal, force = false): Promise<void> {
    const { voiceReplies, speed } = this.deps.prefs();
    if ((!voiceReplies && !force) || signal.aborted || this.deps.visible?.() === false) return;
    this.state.set({ phase: 'speaking' });
    try {
      await this.deps.tts.speak(toSpeakable(text), { speed, intensity, onLevel: this.setLevel, signal });
    } catch (e) {
      if (signal.aborted) return;
      this.state.set({
        notice: { text: e instanceof UserError ? e.message : 'Yanıt seslendirilemedi; metni okuyabilirsiniz.', action: e instanceof UserError ? e.action : undefined },
      });
    }
  }

  private show(role: UiMessage['role'], content: string): void {
    this.state.set({ messages: [...this.state.get().messages, { key: `m${++this.keys}`, role, content }] });
  }

  private async record(role: UiMessage['role'], content: string): Promise<void> {
    this.show(role, content);
    if (!this.deps.prefs().saveHistory) return;
    const { store } = this.deps;
    let id = this.state.get().conversationId;
    if (id === null) {
      id = await store.createConversation(content);
      this.state.set({ conversationId: id });
    }
    await store.addMessage(id, role, content);
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }
}
