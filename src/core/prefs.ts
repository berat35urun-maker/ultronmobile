import { clamp, SPEED_MAX, SPEED_MIN } from './dsp';
import { LLMS, STTS, type LlmId, type SttId } from './models';

export interface Prefs {
  llm: LlmId | null;
  stt: SttId | null;
  speed: number;
  intensity: number;
  voiceReplies: boolean;
  reduceMotion: 'system' | 'on' | 'off';
  saveHistory: boolean;
}
export const DEFAULT_PREFS: Prefs = {
  llm: null,
  stt: null,
  speed: 1,
  intensity: 0.7,
  voiceReplies: true,
  reduceMotion: 'system',
  saveHistory: true,
};

/** Bozuk ya da eski sürümden kalan ayar kaydı uygulamayı açılmaz hale getiremez. */
export function parsePrefs(raw: string | null): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed === 'object' && parsed !== null) v = parsed;
  } catch {
    // varsayılanlar
  }
  const d = DEFAULT_PREFS;
  const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback);
  return {
    llm: LLMS.find((m) => m.id === v.llm)?.id ?? null,
    stt: STTS.find((m) => m.id === v.stt)?.id ?? null,
    speed: typeof v.speed === 'number' ? clamp(v.speed, SPEED_MIN, SPEED_MAX) : d.speed,
    intensity: typeof v.intensity === 'number' ? clamp(v.intensity, 0, 1) : d.intensity,
    voiceReplies: bool(v.voiceReplies, d.voiceReplies),
    reduceMotion: v.reduceMotion === 'on' || v.reduceMotion === 'off' ? v.reduceMotion : 'system',
    saveHistory: bool(v.saveHistory, d.saveHistory),
  };
}
