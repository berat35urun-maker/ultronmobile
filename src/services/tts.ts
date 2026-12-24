import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { createTTS, type TtsEngine } from 'react-native-sherpa-onnx/tts';
import { applyVoice, encodeWav, envelope, synthesisSpeed } from '../core/dsp';
import { TTS } from '../core/models';
import { splitSentences } from '../core/text';
import { UserError, type TtsPort } from './assistant';
import { ttsModelDir, type Packs } from './packs';

const FRAME_MS = 50;

export class TtsService implements TtsPort {
  private engine: Promise<TtsEngine> | null = null;
  private files = 0;

  constructor(private readonly packs: Packs) {}

  async unload(): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    await (await engine?.catch(() => null))?.destroy();
  }

  private load(): Promise<TtsEngine> {
    this.engine ??= createTTS({ modelPath: { type: 'file', path: ttsModelDir() }, modelType: 'vits', numThreads: 2 }).catch((e) => {
      this.engine = null;
      throw e;
    });
    return this.engine;
  }

  /** Cümle cümle sentezler; biri çalarken sıradaki hazırlanır. */
  speak: TtsPort['speak'] = async (text, { speed, intensity, onLevel, signal }) => {
    if (!(await this.packs.isInstalled(TTS.id, 'xnnpack'))) throw new UserError('Sesli yanıt için konuşma paketini indirin.', 'models');
    const sentences = splitSentences(text);
    const synthesize = async (i: number) => {
      const engine = await this.load();
      if (signal.aborted) return null;
      const { samples, sampleRate } = await engine.generateSpeech(sentences[i]!, { speed: synthesisSpeed({ speed, intensity }) });
      if (signal.aborted || !samples.length) return null;
      const audio = applyVoice(Float32Array.from(samples), sampleRate, intensity);
      const file = new File(Paths.cache, `kor-tts-${this.files++}.wav`);
      file.create({ overwrite: true });
      await file.write(encodeWav(audio, sampleRate));
      return { file, levels: envelope(audio, sampleRate, FRAME_MS) };
    };
    // Kayıt sonrası oturum kayıt kipinde kalmış olabilir; sessiz anahtarında da duyulmalı.
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'doNotMix' });
    let next: ReturnType<typeof synthesize> | null = sentences.length ? synthesize(0) : null;
    for (let i = 0; next; i++) {
      const clip = await next;
      const upcoming: ReturnType<typeof synthesize> | null = !signal.aborted && i + 1 < sentences.length ? synthesize(i + 1) : null;
      // Çalma sırasında oluşan hata bir sonraki turda ele alınır; bu arada "yakalanmamış" sayılmasın.
      upcoming?.catch(() => {});
      next = upcoming;
      if (!clip) continue;
      try {
        if (!signal.aborted) await play(clip.file.uri, clip.levels, onLevel, signal);
      } finally {
        clip.file.delete();
        onLevel(0);
      }
    }
  };
}

function play(uri: string, levels: number[], onLevel: (v: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const player = createAudioPlayer({ uri }, { updateInterval: 200 });
    const done = (error?: Error) => {
      clearInterval(meter);
      clearTimeout(limit);
      signal.removeEventListener('abort', onAbort);
      subscription.remove();
      player.pause();
      player.remove();
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => done();
    const subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) done();
    });
    const meter = setInterval(() => onLevel(levels[Math.floor((player.currentTime * 1000) / FRAME_MS)] ?? 0), FRAME_MS);
    // Telefon araması gibi kesintilerde "bitti" olayı gelmeyebilir; sonsuza dek bekleme.
    const limit = setTimeout(() => done(new Error('Ses çalma tamamlanamadı.')), levels.length * FRAME_MS + 8000);
    signal.addEventListener('abort', onAbort);
    player.play();
  });
}
