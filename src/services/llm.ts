import { llm as et, wrapAsync } from 'react-native-executorch';
import { scheduleOnRN } from 'react-native-worklets';
import { renderMessages, renderSystem, renderTurns, stripThinking } from '../core/chatml';
import { backendFor, LLMS, loadOrder, REASON_TEXT, recommendLlm, type LlmId, type LlmSpec } from '../core/models';
import type { JsonGenerator } from '../core/planner';
import type { Prefs } from '../core/prefs';
import { CHAT_SAMPLING, isLooping } from '../core/reply';
import { PERSONA_EXAMPLES, PERSONA_PROMPT } from '../core/persona';
import { UserError, type LlmPort } from './assistant';
import type { Store } from './db';
import { getDeviceProfile } from './device';
import { LLM_SOURCES, type Packs } from './packs';

type Runner = et.LLMRunner;
type Constraints = Awaited<ReturnType<typeof et.compileJsonSchemaConstraints>>;

function generateWorklet(
  runner: Runner,
  prompt: string,
  config: et.LLMGenerationConfig,
  onToken?: (token: string) => void
): { text: string; stats: et.LLMGenerationStats } {
  'worklet';
  let text = '';
  const stats = runner.generate(prompt, config, (token) => {
    text += token;
    if (onToken) scheduleOnRN(onToken, token);
  });
  return { text, stats };
}
const generate = wrapAsync(generateWorklet);

interface Active {
  spec: LlmSpec;
  runner: Runner;
  tokenizerPath: string;
  tokenizerConfigPath: string;
  constraints: Map<string, Promise<Constraints>>;
  /** KV önbelleğinde hazır duran sabit istem ve bittiği konum. */
  prefix: { text: string; pos: number } | null;
}
export interface LlmStatus {
  active: LlmId | null;
  /** Seçilen model yerine küçüğü yüklendiyse nedeni. */
  fallback: string | null;
  lastTokensPerSecond: number | null;
}

const LOADING = 'llm:loading';
const BLOCKED = 'llm:blocked';

export class LlmService implements LlmPort {
  private active: Active | null = null;
  private requested: LlmId | null = null;
  status: LlmStatus = { active: null, fallback: null, lastTokensPerSecond: null };

  constructor(
    private readonly store: Store,
    private readonly packs: Packs,
    private readonly prefs: () => Prefs,
    /** Belleği dar cihazda LLM yüklenmeden önce ses tanımayı boşaltır. */
    private readonly beforeUse: (totalRamGb: number) => void
  ) {}

  /** Önceki açılışta yükleme sırasında süreç öldüyse o modeli engeller. */
  async recoverFromCrash(): Promise<LlmId | null> {
    const value = await this.store.getSetting(LOADING);
    const id = LLMS.find((m) => m.id === value)?.id ?? null;
    if (value) await this.store.setSetting(LOADING, null);
    if (id) await this.store.setSetting(BLOCKED, JSON.stringify([...new Set([...(await this.blocked()), id])]));
    return id;
  }

  async blocked(): Promise<LlmId[]> {
    const raw = await this.store.getSetting(BLOCKED);
    return raw ? (JSON.parse(raw) as LlmId[]) : [];
  }
  async unblock(id: LlmId): Promise<void> {
    await this.store.setSetting(BLOCKED, JSON.stringify((await this.blocked()).filter((b) => b !== id)));
    this.requested = null; // Sonraki istekte seçim yeniden değerlendirilir.
  }

  unload(): void {
    this.active?.runner.dispose();
    this.active = null;
    this.requested = null;
    this.status = { ...this.status, active: null };
  }

  async ensureLoaded(signal: AbortSignal): Promise<string | null> {
    const device = await getDeviceProfile();
    this.beforeUse(device.totalRamGb);
    const backend = backendFor(device);
    const installed = (await this.packs.installed(backend)).filter((id): id is LlmId => LLMS.some((m) => m.id === id));
    if (!installed.length) throw new UserError('Önce bir dil modeli indirin.', 'models');
    const blocked = await this.blocked();
    const preferred = this.prefs().llm ?? recommendLlm(device, installed, blocked)?.id ?? 'qwen3-0.6b';
    if (this.active && this.requested === preferred) return null;
    this.unload();

    const order = loadOrder(preferred, device, installed, blocked);
    let reason = '';
    for (const verdict of order) {
      if (signal.aborted) return null;
      const { spec } = verdict;
      if (!verdict.ok) {
        reason ||= `${spec.label}: ${REASON_TEXT[verdict.reason!]}`;
        continue;
      }
      // Bellek yetmezse işletim sistemi süreci sessizce kapatır; bu iz bir sonraki açılışta okunur.
      await this.store.setSetting(LOADING, spec.id);
      try {
        const local = await this.packs.resolve(spec.id, backend, LLM_SOURCES[spec.id][backend]);
        const runner = await et.createLLMRunner(local.modelPath, local.tokenizerPath);
        this.active = { spec, runner, tokenizerPath: local.tokenizerPath, tokenizerConfigPath: local.tokenizerConfigPath, constraints: new Map(), prefix: null };
        // Isınma: en yüksek bellek kullanımı ilk çalıştırmada görülür, iz silinmeden önce sınanmalı.
        await this.usePrefix(chatPrefix(PERSONA_PROMPT, PERSONA_EXAMPLES));
        this.requested = preferred;
        this.status = { ...this.status, active: spec.id, fallback: spec.id === preferred ? null : `${reason} ${spec.label} kullanılıyor.`.trim() };
        return this.status.fallback;
      } catch (e) {
        this.unload();
        reason ||= `${spec.label} yüklenemedi (${e instanceof Error ? e.message : String(e)}).`;
      } finally {
        await this.store.setSetting(LOADING, null);
      }
    }
    throw new UserError(reason || 'Bu cihazda çalışabilecek indirilmiş model yok; daha küçük bir model indirin.', 'models');
  }

  private async usePrefix(text: string): Promise<number> {
    const { runner, prefix } = this.need();
    if (prefix?.text === text) {
      runner.reset(prefix.pos);
      return prefix.pos;
    }
    this.active!.prefix = null;
    runner.reset();
    await wrapAsync(runner.prefill)(text);
    const { pos } = runner.getKVCacheState();
    this.active!.prefix = { text, pos };
    return pos;
  }

  private need(): Active {
    if (!this.active) throw new UserError('Dil modeli yüklü değil.', 'models');
    return this.active;
  }

  private async withStop<T>(signal: AbortSignal | undefined, job: () => Promise<T>): Promise<T> {
    const { runner } = this.need();
    const stop = () => runner.stop();
    signal?.addEventListener('abort', stop);
    try {
      return await job();
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  generateJson: JsonGenerator = async ({ system, user, schema, signal }) => {
    const active = this.need();
    const id = JSON.stringify(schema);
    let compiled = active.constraints.get(id);
    if (!compiled) {
      compiled = et.compileJsonSchemaConstraints(schema as et.JsonSchema, active);
      active.constraints.set(id, compiled);
    }
    const constraints = (await compiled).forGeneration();
    active.prefix = null; // Planlama istemi önbelleğin üzerine yazar.
    active.runner.reset();
    if (signal?.aborted) throw new Error('aborted');
    const { text } = await this.withStop(signal, () =>
      generate(active.runner, renderSystem(system) + renderTurns([{ role: 'user', content: user }]), { temperature: 0, maxNewTokens: 160, constraints })
    );
    if (signal?.aborted) throw new Error('aborted');
    return text;
  };

  chat: LlmPort['chat'] = async ({ system, examples, buildTurns, onText, signal }) => {
    const { runner, spec } = this.need();
    return this.withStop(signal, async () => {
      const systemTokens = await this.usePrefix(chatPrefix(system, examples));
      if (signal.aborted) throw new Error('aborted');
      const turns = buildTurns({ contextLen: spec.contextLen, systemTokens });
      let raw = '';
      let looping = false;
      const onToken = (token: string) => {
        raw += token;
        onText(stripThinking(raw));
        if (!looping && isLooping(raw)) {
          looping = true;
          runner.stop();
        }
      };
      const { text, stats } = await generate(runner, renderTurns(turns), CHAT_SAMPLING, onToken);
      this.status = { ...this.status, lastTokensPerSecond: stats.tokensPerSecond };
      return { text: stripThinking(text), complete: !looping && !signal.aborted && stats.numTokens < CHAT_SAMPLING.maxNewTokens };
    });
  };
}

const chatPrefix = (system: string, examples: Parameters<typeof renderMessages>[0]) => renderSystem(system) + renderMessages(examples);
