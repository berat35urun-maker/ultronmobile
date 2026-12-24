import { requestRecordingPermissionsAsync } from 'expo-audio';
import { createWhisperSpeechToText } from 'react-native-executorch';
import { createPcmLiveStream } from 'react-native-sherpa-onnx/audio';
import { cleanTranscript, EndOfSpeech, rms, splitForStt } from '../core/dsp';
import { backendFor, STTS, type SttId } from '../core/models';
import type { Prefs } from '../core/prefs';
import { UserError, type SttPort } from './assistant';
import { getDeviceProfile } from './device';
import { STT_SOURCES, type Packs } from './packs';

const RATE = 16000;
const MAX_SECONDS = 60;
type Whisper = Awaited<ReturnType<typeof createWhisperSpeechToText>>;

export class SttService implements SttPort {
  private active: { id: SttId; whisper: Whisper } | null = null;

  constructor(private readonly packs: Packs, private readonly prefs: () => Prefs) {}

  unload(): void {
    this.active?.whisper.dispose();
    this.active = null;
  }

  private async chooseModel(): Promise<SttId> {
    const installed = await this.packs.installed(backendFor(await getDeviceProfile()));
    const available = STTS.filter((s) => installed.includes(s.id));
    const chosen = available.find((s) => s.id === this.prefs().stt) ?? available[0];
    if (!chosen) throw new UserError('Önce bir ses tanıma modeli indirin.', 'models');
    return chosen.id;
  }

  listen: SttPort['listen'] = async ({ finish, onLevel, onRecorded, signal }) => {
    const id = await this.chooseModel();
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      throw new UserError('Mikrofon izni verilmedi. Yazarak devam edebilir ya da izni sistem ayarlarından açabilirsiniz.', 'settings');
    }
    if (signal.aborted) return '';
    const { audio, heard } = await this.record(finish, onLevel, signal);
    onRecorded();
    if (signal.aborted || !heard) return '';
    return this.transcribe(id, audio, signal);
  };

  private async record(finish: Promise<void>, onLevel: (v: number) => void, signal: AbortSignal): Promise<{ audio: Float32Array; heard: boolean }> {
    const stream = createPcmLiveStream({ sampleRate: RATE, channelCount: 1 });
    const chunks: Float32Array[] = [];
    const detector = new EndOfSpeech();
    let length = 0;
    const cleanup: (() => void)[] = [];
    let started = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => resolve();
        signal.addEventListener('abort', onAbort);
        cleanup.push(() => signal.removeEventListener('abort', onAbort));
        cleanup.push(stream.onError((message) => reject(new UserError(`Mikrofon hatası: ${message}`))));
        cleanup.push(
          stream.onData((samples) => {
            chunks.push(samples.slice());
            length += samples.length;
            const level = rms(samples);
            onLevel(Math.min(1, level * 8));
            if (detector.push(level, (samples.length / RATE) * 1000) || length >= MAX_SECONDS * RATE) resolve();
          })
        );
        void finish.then(resolve);
        stream.start().then(() => (started = true), reject);
      });
    } finally {
      cleanup.forEach((f) => f());
      // Başlatma sürerken iptal edilse de mikrofon açık kalmamalı.
      await stream.stop().catch((e) => {
        if (started) throw e;
      });
    }
    const audio = new Float32Array(length);
    let offset = 0;
    for (const c of chunks) {
      audio.set(c, offset);
      offset += c.length;
    }
    return { audio, heard: detector.heardSpeech };
  }

  private async transcribe(id: SttId, audio: Float32Array, signal: AbortSignal): Promise<string> {
    if (this.active?.id !== id) {
      this.unload();
      const backend = backendFor(await getDeviceProfile());
      const whisper = await createWhisperSpeechToText(await this.packs.resolve(id, backend, STT_SOURCES[id]));
      this.active = { id, whisper };
    }
    const { whisper } = this.active!;
    const stop = () => whisper.transcribeStop();
    signal.addEventListener('abort', stop);
    try {
      const parts: string[] = [];
      for (const part of splitForStt(audio, RATE)) {
        if (signal.aborted) return '';
        parts.push(cleanTranscript(await whisper.transcribe(part, { language: 'tr' })));
      }
      return parts.filter(Boolean).join(' ');
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }
}
