/**
 * Model kataloğu. URL'ler çalışma anında react-native-executorch `models` kaydından alınır
 * (services/modelSources.ts); burada beklenen boyut ve SHA-256 değerleri sabitlenir.
 * Kaynak: Hugging Face LFS nesne kimlikleri, etiket v1.0.0 (24.12.2026'da okundu).
 */
export type LlmId = 'qwen3-0.6b' | 'qwen3-1.7b' | 'qwen3-4b';
export type SttId = 'whisper-tiny' | 'whisper-base' | 'whisper-small';
export type Backend = 'xnnpack' | 'mlx';

export interface FileSpec {
  bytes: number;
  sha256: string;
}

export interface LlmSpec {
  id: LlmId;
  label: string;
  contextLen: number;
  license: string;
  licenseUrl: string;
  /** Cihazın raporladığı toplam RAM için alt sınır (GB). Pazarlama değeri değil, işletim sisteminin gördüğü değer. */
  minRamGb: Record<Backend, number>;
  /** Yükleme anında boş olması istenen bellek (MB). */
  minFreeMb: number;
  files: Record<Backend, FileSpec>;
}

const APACHE = 'Apache-2.0';

/** Büyükten küçüğe sıralı: geri düşme sırası da budur. */
export const LLMS: readonly LlmSpec[] = [
  {
    id: 'qwen3-4b',
    label: 'Qwen 3 · 4B',
    contextLen: 4096,
    license: APACHE,
    licenseUrl: 'https://huggingface.co/Qwen/Qwen3-4B/blob/main/LICENSE',
    // Resmî benchmark: 8 GB'lık iPhone 17'de 4B XNNPACK bellek baskısıyla sonlandı.
    minRamGb: { xnnpack: 11, mlx: 11 },
    minFreeMb: 4000,
    files: {
      xnnpack: { bytes: 2685842048, sha256: '3fd584d8e444493e4fd822f8c63fe72a5df94250967916f237d849c7d02ee672' },
      mlx: { bytes: 2915459584, sha256: '0e4dc6901aa77a422a45fdfdf3cd7d37a7506606bf5a29ee7d3759587e1f7563' },
    },
  },
  {
    id: 'qwen3-1.7b',
    label: 'Qwen 3 · 1.7B',
    contextLen: 4096,
    license: APACHE,
    licenseUrl: 'https://huggingface.co/Qwen/Qwen3-1.7B/blob/main/LICENSE',
    minRamGb: { xnnpack: 7, mlx: 7 },
    minFreeMb: 2200,
    files: {
      xnnpack: { bytes: 1307933568, sha256: 'c2ae1a4ec67602badb0cfd4156177d7c4a619abd73b398a8e6653b041e1a314b' },
      mlx: { bytes: 1536819968, sha256: '35f250d4821bba47f5cd1c4fb1742e4101393746ce157bc532b4184ddf07c531' },
    },
  },
  {
    id: 'qwen3-0.6b',
    label: 'Qwen 3 · 0.6B',
    contextLen: 8192,
    license: APACHE,
    licenseUrl: 'https://huggingface.co/Qwen/Qwen3-0.6B/blob/main/LICENSE',
    minRamGb: { xnnpack: 3.4, mlx: 5 },
    minFreeMb: 900,
    files: {
      xnnpack: { bytes: 518271616, sha256: 'b2d89784a861ecf3e42a682bdfaa7b6d336fb73898907a4fc99cf2cb341d8118' },
      mlx: { bytes: 926157696, sha256: '5571d1bedc03335ae1ac9b7d9114799e733aecac621bee2ba62cb01d488b02e6' },
    },
  },
];

export const QWEN_TOKENIZER: FileSpec = {
  bytes: 11422654,
  sha256: 'aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4',
};
export const QWEN_TOKENIZER_CONFIG: FileSpec = {
  bytes: 8426,
  sha256: '40baaad5ff41e28668add0a761c0e004fc7d79ff4b3c37e83762363f1cabae03',
};

export interface SttSpec {
  id: SttId;
  label: string;
  minRamGb: number;
  model: FileSpec;
}

export const STTS: readonly SttSpec[] = [
  {
    id: 'whisper-small',
    label: 'Whisper Small',
    minRamGb: 5.3,
    model: { bytes: 534980224, sha256: '38d97bbf89383b252eeacc5c2f3351fb9c703b169c502a0a6be54a6eeeda00b0' },
  },
  {
    id: 'whisper-base',
    label: 'Whisper Base',
    minRamGb: 3.4,
    model: { bytes: 266797312, sha256: '12b8c41377902805374eed13c73259b1b44bbc9a472eccb45cc6d7d5c8686831' },
  },
  {
    id: 'whisper-tiny',
    label: 'Whisper Tiny',
    minRamGb: 2.5,
    model: { bytes: 183197568, sha256: '79d34a265ce2287ab62d3b21caada62d478d1e93173c6602506dcaa9022f2a3c' },
  },
];
export const WHISPER_TOKENIZER: FileSpec = {
  bytes: 2480466,
  sha256: '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
};
export const VAD_MODEL: FileSpec = {
  bytes: 1827808,
  sha256: '9158ab9c3e4986cd213983cae8124e4493d2db54771dec37511a8105251fe2c8',
};

export const TTS = {
  id: 'vits-piper-tr_TR-fettah-medium-int8',
  label: 'Piper Fettah (tr-TR)',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-tr_TR-fettah-medium-int8.tar.bz2',
  license: 'CC0 (ses veri kümesi)',
  licenseUrl: 'https://huggingface.co/csukuangfj/vits-piper-tr_TR-fettah-medium/blob/main/MODEL_CARD',
  archive: { bytes: 21186168, sha256: '4374bfdabb88ada0f3edf9bd46eacf1c5391a8a93bdce364196495891e5bc323' } as FileSpec,
} as const;

export interface DeviceProfile {
  platform: 'android' | 'ios';
  totalRamGb: number;
  freeRamMb: number | null;
  freeDiskMb: number;
  archs: readonly string[];
  isSimulator: boolean;
}

export type BlockReason = 'arch' | 'ram' | 'free-ram' | 'disk' | 'crashed';
export interface Verdict {
  spec: LlmSpec;
  backend: Backend;
  ok: boolean;
  reason?: BlockReason;
}

export const REASON_TEXT: Record<BlockReason, string> = {
  arch: 'Bu işlemci mimarisi desteklenmiyor (arm64 gerekir).',
  ram: 'Cihazın belleği bu model için yetersiz.',
  'free-ram': 'Şu an boş bellek yetersiz; diğer uygulamaları kapatın.',
  disk: 'Depolama alanı yetersiz.',
  crashed: 'Bu model önceki yüklemede uygulamayı kapattı.',
};

export function backendFor(device: Pick<DeviceProfile, 'platform' | 'isSimulator'>): Backend {
  return device.platform === 'ios' && !device.isSimulator ? 'mlx' : 'xnnpack';
}

export function supportsArch(archs: readonly string[], isSimulator: boolean): boolean {
  return archs.some((a) => /arm64|aarch64/i.test(a)) || (isSimulator && archs.some((a) => /x86_64/i.test(a)));
}

/** İndirme sırasında geçici dosya ve SQLite için pay. */
const DISK_MARGIN_MB = 400;

export function assess(
  spec: LlmSpec,
  device: DeviceProfile,
  opts: { downloaded: boolean; blocked?: readonly LlmId[]; forLoad?: boolean }
): Verdict {
  const backend = backendFor(device);
  const no = (reason: BlockReason): Verdict => ({ spec, backend, ok: false, reason });
  if (!supportsArch(device.archs, device.isSimulator)) return no('arch');
  if (device.totalRamGb < spec.minRamGb[backend]) return no('ram');
  if (opts.blocked?.includes(spec.id)) return no('crashed');
  if (!opts.downloaded && device.freeDiskMb < spec.files[backend].bytes / 1e6 + DISK_MARGIN_MB) return no('disk');
  if (opts.forLoad && device.freeRamMb !== null && device.freeRamMb < spec.minFreeMb) return no('free-ram');
  return { spec, backend, ok: true };
}

/** Önerilen model: güvenle çalışabilecek olanların en büyüğü; ancak 4B yalnızca elle seçilir (pil/ısı). */
export function recommendLlm(device: DeviceProfile, downloaded: readonly LlmId[], blocked: readonly LlmId[] = []): LlmSpec | null {
  return (
    LLMS.filter((s) => s.id !== 'qwen3-4b').find(
      (s) => assess(s, device, { downloaded: downloaded.includes(s.id), blocked }).ok
    ) ?? null
  );
}

/** Yükleme sırası: seçilen model, ardından indirilmiş daha küçükler. */
export function loadOrder(
  preferred: LlmId,
  device: DeviceProfile,
  downloaded: readonly LlmId[],
  blocked: readonly LlmId[]
): Verdict[] {
  const start = LLMS.findIndex((s) => s.id === preferred);
  return LLMS.slice(Math.max(start, 0))
    .filter((s) => downloaded.includes(s.id))
    .map((s) => assess(s, device, { downloaded: true, blocked, forLoad: true }));
}

export function recommendStt(totalRamGb: number): SttSpec {
  // Masaüstü ölçümünde Small, Türkçede Base'den belirgin biçimde doğru; belleği yeten en büyüğü seç.
  return STTS.find((s) => totalRamGb >= s.minRamGb) ?? STTS[STTS.length - 1]!;
}

/** Az bellekli cihazda LLM çalışırken Whisper bellekte tutulmaz. */
export function shouldUnloadStt(totalRamGb: number): boolean {
  return totalRamGb < 7;
}
