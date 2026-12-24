/**
 * Özgün "metalik çekirdek" sesi. Lisanslı/CC0 Piper sesinin üzerine uygulanan genel sinyal işleme zinciri:
 * perde düşürme → alçak raf EQ → varlık EQ → kısa tarak rezonansı → hafif halka modülasyonu → yumuşak doyum.
 * Hiçbir gerçek kişinin sesi hedeflenmez ve klonlanmaz.
 */
export interface VoiceSettings {
  /** 0 = işlenmemiş ses, 1 = en yoğun efekt. */
  intensity: number;
  /** Kullanıcının istediği konuşma hızı (1 = normal). */
  speed: number;
}
export const SPEED_MIN = 0.6;
export const SPEED_MAX = 1.6;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}

/** Perde oranı: yoğunluk 1'de %14 düşük. */
export function pitchRatio(intensity: number): number {
  return 1 - 0.14 * clamp(intensity, 0, 1);
}
/** Yeniden örnekleme sesi uzatır; sentez hızı bunu telafi eder, algılanan hız kullanıcının seçtiği hız kalır. */
export function synthesisSpeed({ intensity, speed }: VoiceSettings): number {
  return clamp(speed, SPEED_MIN, SPEED_MAX) / pitchRatio(intensity);
}

function resample(input: Float32Array, ratio: number): Float32Array {
  if (ratio === 1) return Float32Array.from(input);
  const n = Math.max(1, Math.floor((input.length - 1) / ratio) + 1);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const k = Math.floor(x);
    const f = x - k;
    const y0 = input[k - 1] ?? input[k] ?? 0;
    const y1 = input[k] ?? 0;
    const y2 = input[k + 1] ?? y1;
    const y3 = input[k + 2] ?? y2;
    // Catmull-Rom
    out[i] = y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)));
  }
  return out;
}

type Coeffs = [number, number, number, number, number];
/** RBJ Audio EQ Cookbook. */
function biquad(type: 'lowshelf' | 'peak' | 'lowpass' | 'highpass', fs: number, freq: number, q: number, gainDb = 0): Coeffs {
  const w = (2 * Math.PI * Math.min(freq, fs * 0.45)) / fs;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = 10 ** (gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'peak') {
    [b0, b1, b2, a0, a1, a2] = [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A];
  } else if (type === 'lowshelf') {
    const s = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cos + s);
    b1 = 2 * A * (A - 1 - (A + 1) * cos);
    b2 = A * (A + 1 - (A - 1) * cos - s);
    a0 = A + 1 + (A - 1) * cos + s;
    a1 = -2 * (A - 1 + (A + 1) * cos);
    a2 = A + 1 + (A - 1) * cos - s;
  } else {
    const k = type === 'lowpass' ? 1 - cos : 1 + cos;
    b0 = k / 2;
    b1 = type === 'lowpass' ? k : -k;
    b2 = k / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function filter(x: Float32Array, [b0, b1, b2, a1, a2]: Coeffs): void {
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2;
    z2 = b2 * v - a2 * y;
    x[i] = y;
  }
}
function comb(x: Float32Array, delay: number, feedback: number, mix: number): void {
  const buf = new Float32Array(delay);
  let p = 0;
  for (let i = 0; i < x.length; i++) {
    const d = buf[p]!;
    buf[p] = x[i]! + d * feedback;
    p = p + 1 === delay ? 0 : p + 1;
    x[i] = x[i]! + d * mix;
  }
}

export function applyVoice(samples: Float32Array, sampleRate: number, intensityRaw: number): Float32Array {
  const intensity = clamp(intensityRaw, 0, 1);
  const x = resample(samples, pitchRatio(intensity));
  if (intensity > 0) {
    filter(x, biquad('highpass', sampleRate, 55, 0.7));
    filter(x, biquad('lowshelf', sampleRate, 170, 0.8, 5 * intensity));
    filter(x, biquad('peak', sampleRate, 2600, 1.1, 3.5 * intensity));
    // Asal oranlı kısa gecikmeler: belirgin yankı değil, metal gövde tınısı.
    comb(x, Math.round(sampleRate * 0.0047), 0.42 * intensity, 0.2 * intensity);
    comb(x, Math.round(sampleRate * 0.0079), 0.36 * intensity, 0.15 * intensity);
    const depth = 0.16 * intensity;
    const w = (2 * Math.PI * 48) / sampleRate;
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * (1 - depth + depth * Math.sin(w * i));
    filter(x, biquad('lowpass', sampleRate, 8200, 0.7));
  }
  let peak = 1e-6;
  for (let i = 0; i < x.length; i++) {
    const v = Number.isFinite(x[i]!) ? x[i]! : 0;
    x[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  // Sessizliği yükseltme; yalnızca gerçek konuşmayı normalize et, sonra hafif doyum.
  const gain = peak > 0.01 ? 0.95 / peak : 1;
  const drive = 1 + 0.8 * intensity;
  const norm = 0.89 / Math.tanh(drive);
  const fade = Math.min(Math.floor(sampleRate * 0.005), x.length >> 1);
  for (let i = 0; i < x.length; i++) {
    const edge = fade ? Math.min(1, i / fade, (x.length - 1 - i) / fade) : 1;
    x[i] = Math.tanh(x[i]! * gain * drive) * norm * edge;
  }
  return x;
}

/** 16 bit mono PCM WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  tag(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(clamp(samples[i]!, -1, 1) * 32767), true);
  return bytes;
}

export function rms(samples: Float32Array, from = 0, to = samples.length): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
  return to > from ? Math.sqrt(sum / (to - from)) : 0;
}

/** Çekirdek animasyonu için 50 ms'lik genlik zarfı (0..1). */
export function envelope(samples: Float32Array, sampleRate: number, windowMs = 50): number[] {
  const n = Math.max(1, Math.round((sampleRate * windowMs) / 1000));
  const out: number[] = [];
  for (let i = 0; i < samples.length; i += n) out.push(Math.min(1, rms(samples, i, Math.min(i + n, samples.length)) * 4));
  return out;
}

/**
 * Whisper'ın 128 belirteçlik çıktı sınırı uzun Türkçe konuşmayı keser. Ses, en sessiz noktalardan
 * en çok `maxSec` saniyelik parçalara bölünür.
 */
export function splitForStt(audio: Float32Array, sampleRate = 16000, maxSec = 15): Float32Array[] {
  const max = maxSec * sampleRate;
  const frame = Math.round(sampleRate * 0.1);
  const out: Float32Array[] = [];
  let start = 0;
  while (audio.length - start > max) {
    let best = start + max;
    let bestLevel = Infinity;
    for (let p = start + Math.floor(max * 0.6); p + frame <= start + max; p += frame) {
      const level = rms(audio, p, p + frame);
      if (level < bestLevel) {
        bestLevel = level;
        best = p + (frame >> 1);
      }
    }
    out.push(audio.slice(start, best));
    start = best;
  }
  out.push(audio.slice(start));
  return out;
}

/** Konuşma bitince kaydı kendiliğinden durduran enerji tabanlı algılayıcı. */
export class EndOfSpeech {
  private heard = 0;
  private quiet = 0;
  private noise = 0.004;
  constructor(private readonly silenceMs = 1400, private readonly minSpeechMs = 300) {}
  push(level: number, ms: number): boolean {
    const speaking = level > Math.max(0.012, this.noise * 3);
    if (speaking) {
      this.heard += ms;
      this.quiet = 0;
    } else {
      this.noise = this.noise * 0.95 + level * 0.05;
      this.quiet += ms;
    }
    return this.heard >= this.minSpeechMs && this.quiet >= this.silenceMs;
  }
  get heardSpeech(): boolean {
    return this.heard >= this.minSpeechMs;
  }
}

const HALLUCINATIONS = /^(altyazı.*|izlediğiniz için teşekkür.*|abone ol.*|\[.*\]|\(.*\)|♪+)\.?$/i;
/** Whisper'ın sessizlikte ürettiği bilinen kalıpları ve boşluğu ayıklar. */
export function cleanTranscript(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return HALLUCINATIONS.test(t) || !/[\p{L}\p{N}]/u.test(t) ? '' : t;
}
