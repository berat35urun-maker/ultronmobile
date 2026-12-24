import { Directory, File, Paths } from 'expo-file-system';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Platform } from 'react-native';
import RNBlobUtil from 'react-native-blob-util';
import { download, models, setTelemetryEnabled } from 'react-native-executorch';
import { extractArchive } from 'react-native-sherpa-onnx/extraction';
import DeviceHealth from '../../modules/device-health';
import {
  LLMS, QWEN_TOKENIZER, QWEN_TOKENIZER_CONFIG, STTS, TTS, VAD_MODEL, WHISPER_TOKENIZER,
  type Backend, type FileSpec, type LlmId, type SttId,
} from '../core/models';
import { UserError } from './assistant';
import type { Store } from './db';

setTelemetryEnabled(false);

export type PackId = LlmId | SttId | typeof TTS.id;

export const LLM_SOURCES = {
  'qwen3-0.6b': { xnnpack: models.llm.QWEN3_0_6B.XNNPACK_8DA4W, mlx: models.llm.QWEN3_0_6B.MLX_INT8 },
  'qwen3-1.7b': { xnnpack: models.llm.QWEN3_1_7B.XNNPACK_8DA4W, mlx: models.llm.QWEN3_1_7B.MLX_INT4 },
  'qwen3-4b': { xnnpack: models.llm.QWEN3_4B.XNNPACK_8DA4W, mlx: models.llm.QWEN3_4B.MLX_INT4 },
} as const;
export const STT_SOURCES = {
  'whisper-tiny': models.speechToText.WHISPER.TINY.XNNPACK_INT8,
  'whisper-base': models.speechToText.WHISPER.BASE.XNNPACK_INT8,
  'whisper-small': models.speechToText.WHISPER.SMALL.XNNPACK_INT8,
} as const;

interface RemoteFile { url: string; spec: FileSpec }
const str = (source: unknown): string => {
  if (typeof source !== 'string') throw new Error('Beklenmeyen model kaynağı.');
  return source;
};

export function packFiles(id: PackId, backend: Backend): RemoteFile[] {
  if (id === TTS.id) return [{ url: TTS.url, spec: TTS.archive }];
  const llm = LLMS.find((m) => m.id === id);
  if (llm) {
    const source = LLM_SOURCES[llm.id][backend];
    return [
      { url: str(source.modelPath), spec: llm.files[backend] },
      { url: source.tokenizerPath, spec: QWEN_TOKENIZER },
      { url: source.tokenizerConfigPath, spec: QWEN_TOKENIZER_CONFIG },
    ];
  }
  const stt = STTS.find((m) => m.id === id)!;
  const source = STT_SOURCES[stt.id];
  return [
    { url: str(source.modelPath), spec: stt.model },
    { url: source.tokenizerPath, spec: WHISPER_TOKENIZER },
    { url: str(source.vadModel.modelPath), spec: VAD_MODEL },
  ];
}
export const packBytes = (id: PackId, backend: Backend): number => packFiles(id, backend).reduce((n, f) => n + f.spec.bytes, 0);

export interface PackProgress { stage: 'download' | 'verify' | 'extract'; fraction: number }
interface PackRecord { backend: Backend; files: string[] }

// react-native-executorch indiricisinin kalıcı dizini (src/fetcher/fetcher.ts ile aynı kural).
// iOS kapsayıcı yolu güncellemelerde değiştiğinden mutlak yol değil dosya adı saklanır.
const { dirs } = RNBlobUtil.fs;
const cacheDir = (): string => `${Platform.OS === 'android' ? dirs.SDCardDir || dirs.DocumentDir : dirs.DocumentDir}/react-native-executorch`;
const plain = (uri: string): string => decodeURIComponent(uri.replace(/^file:\/\//, '')).replace(/\/$/, '');
const ttsRoot = (): Directory => new Directory(Paths.document, 'tts');
export const ttsModelDir = (): string => plain(new Directory(ttsRoot(), TTS.id).uri);

const key = (id: PackId) => `pack:${id}`;

export class Packs {
  constructor(private readonly store: Store) {}

  private async record(id: PackId): Promise<PackRecord | null> {
    const raw = await this.store.getSetting(key(id));
    return raw ? (JSON.parse(raw) as PackRecord) : null;
  }

  async isInstalled(id: PackId, backend: Backend): Promise<boolean> {
    const record = await this.record(id);
    if (!record) return false;
    if (id === TTS.id) return new File(ttsRoot(), TTS.id, 'tokens.txt').exists;
    if (record.backend !== backend) return false;
    const found = await Promise.all(record.files.map((f) => RNBlobUtil.fs.exists(`${cacheDir()}/${f}`)));
    return found.every(Boolean);
  }

  async installed(backend: Backend): Promise<PackId[]> {
    const ids: PackId[] = [...LLMS.map((m) => m.id), ...STTS.map((m) => m.id), TTS.id];
    const flags = await Promise.all(ids.map((id) => this.isInstalled(id, backend)));
    return ids.filter((_, i) => flags[i]);
  }

  /** İndirir, SHA-256 doğrular, gerekiyorsa açar. Kayıt ancak hepsi başarılı olunca yazılır. */
  async install(id: PackId, backend: Backend, signal: AbortSignal, onProgress: (p: PackProgress) => void): Promise<void> {
    const files = packFiles(id, backend);
    const total = files.reduce((n, f) => n + f.spec.bytes, 0);
    // TTS arşivi açılınca yaklaşık üç kat yer tutar.
    const needed = total * (id === TTS.id ? 4 : 1) + 300e6;
    if (Paths.availableDiskSpace < needed) {
      throw new UserError(`Depolama yetersiz: yaklaşık ${Math.ceil(needed / 1e6)} MB boş alan gerekiyor.`);
    }
    await activateKeepAwakeAsync('kor-download');
    try {
      const names: string[] = [];
      let done = 0;
      for (const { url, spec } of files) {
        const path = await this.fetchVerified(url, spec, signal, (stage, f) => onProgress({ stage, fraction: (done + f * spec.bytes) / total }));
        await DeviceHealth.excludeFromBackupAsync(path);
        names.push(path.split('/').pop()!);
        done += spec.bytes;
      }
      if (id === TTS.id) await this.extractTts(`${cacheDir()}/${names[0]}`, signal, (f) => onProgress({ stage: 'extract', fraction: f }));
      const record: PackRecord = { backend, files: id === TTS.id ? [] : names };
      await this.store.setSetting(key(id), JSON.stringify(record));
    } finally {
      await deactivateKeepAwake('kor-download');
    }
  }

  private async fetchVerified(
    url: string, spec: FileSpec, signal: AbortSignal, onProgress: (stage: 'download' | 'verify', fraction: number) => void
  ): Promise<string> {
    // Bozuk dosya bir kez baştan indirilir; ikinci kez tutmazsa kurulmaz.
    for (let attempt = 0; attempt < 2; attempt++) {
      let path: string;
      try {
        path = plain(await download(url, { signal, forceDownload: attempt > 0, onProgress: (f) => onProgress('download', f) }));
      } catch (e) {
        if (signal.aborted) throw e;
        throw new UserError('İndirme tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin; kaldığı yerden sürer.');
      }
      onProgress('verify', 1);
      const size = Number((await RNBlobUtil.fs.stat(path)).size);
      if (size === spec.bytes && (await DeviceHealth.sha256Async(path)) === spec.sha256) return path;
      await RNBlobUtil.fs.unlink(path);
      if (signal.aborted) break;
    }
    throw new UserError('Dosya bütünlük denetiminden geçmedi ve silindi. Model kurulmadı.');
  }

  private async extractTts(archivePath: string, signal: AbortSignal, onProgress: (f: number) => void): Promise<void> {
    const root = ttsRoot();
    if (root.exists) root.delete();
    root.create({ intermediates: true });
    const result = await extractArchive({ modelId: TTS.id, archivePath, format: 'tar.bz2' }, plain(root.uri), {
      signal,
      showNotificationsEnabled: false,
      onProgress: (e) => onProgress(e.percent / 100),
    });
    const complete = ['tokens.txt', 'espeak-ng-data/tr_dict', 'tr_TR-fettah-medium.onnx'].every((f) => new File(root, TTS.id, f).exists);
    if (!result.success || !complete) throw new UserError('Ses paketi açılamadı.');
    await DeviceHealth.excludeFromBackupAsync(plain(root.uri));
    await RNBlobUtil.fs.unlink(archivePath);
  }

  async remove(id: PackId): Promise<void> {
    const record = await this.record(id);
    await this.store.setSetting(key(id), null);
    if (id === TTS.id) {
      const root = ttsRoot();
      if (root.exists) root.delete();
      return;
    }
    if (!record) return;
    // Tokenizer/VAD gibi ortak dosyalar başka paket kullanıyorsa kalır.
    const others = await Promise.all([...LLMS, ...STTS].map((m) => this.record(m.id)));
    const shared = new Set(others.flatMap((r) => r?.files ?? []));
    for (const f of record.files) if (!shared.has(f)) await RNBlobUtil.fs.unlink(`${cacheDir()}/${f}`).catch(() => {});
  }

  /** Kurulu paketin yapılandırmasını yerel yollarla döndürür. Dosyalar yerinde olduğundan ağ kullanılmaz. */
  async resolve<T>(id: PackId, backend: Backend, source: T): Promise<T> {
    if (!(await this.isInstalled(id, backend))) throw new UserError('Model dosyaları eksik; yeniden indirin.', 'models');
    return download(source);
  }
}
