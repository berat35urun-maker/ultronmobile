import { openDatabaseAsync } from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';
import { LLMS, shouldUnloadStt } from '../core/models';
import { Observable } from '../core/observable';
import { DEFAULT_PREFS, parsePrefs, type Prefs } from '../core/prefs';
import { Assistant } from './assistant';
import { migrate, Store } from './db';
import { Installer } from './installer';
import { LlmService } from './llm';
import { Packs } from './packs';
import { SttService } from './stt';
import { reminders, system } from './system';
import { createToolHandlers } from './toolHandlers';
import { TtsService } from './tts';

export interface App {
  store: Store;
  packs: Packs;
  llm: LlmService;
  stt: SttService;
  tts: TtsService;
  assistant: Assistant;
  installer: Installer;
  prefs: Observable<Prefs>;
  setPrefs(patch: Partial<Prefs>): Promise<void>;
}

async function start(): Promise<App> {
  const db = await openDatabaseAsync('kor.db');
  await migrate(db);
  const store = new Store(db);
  const prefs = new Observable<Prefs>({ ...DEFAULT_PREFS, ...parsePrefs(await store.getSetting('prefs')) });
  const packs = new Packs(store);
  const stt = new SttService(packs, prefs.get);
  const tts = new TtsService(packs);
  const llm = new LlmService(store, packs, prefs.get, (ram) => {
    if (shouldUnloadStt(ram)) stt.unload();
  });
  const assistant = new Assistant({ store, llm, stt, tts, reminders, handlers: createToolHandlers(store, system), prefs: prefs.get, visible: () => AppState.currentState !== 'background' });

  // Çökme sonrası kalmış geçici ses dosyaları.
  for (const f of new Directory(Paths.cache).list()) if (f instanceof File && f.name.startsWith('kor-tts-')) f.delete();

  AppState.addEventListener('memoryWarning', () => {
    if (assistant.busy) return;
    stt.unload();
    llm.unload();
  });
  AppState.addEventListener('change', (state) => {
    // Arka planda mikrofon ve üretim sürmez. Yürütülen görev kesilmez: uygulama açma işlemi zaten bizi arka plana alır.
    const { phase } = assistant.state.get();
    if (state === 'background' && assistant.busy && phase !== 'executing') void assistant.stop();
  });

  const crashed = await llm.recoverFromCrash();
  if (crashed) {
    const label = LLMS.find((m) => m.id === crashed)!.label;
    assistant.state.set({ notice: { text: `${label} yüklenirken uygulama kapanmış; bu model durduruldu. Modeller ekranından yeniden açabilirsiniz.`, action: 'models' } });
  }
  return {
    store, packs, llm, stt, tts, assistant, prefs, installer: new Installer(packs),
    async setPrefs(patch) {
      prefs.set(patch);
      await store.setSetting('prefs', JSON.stringify(prefs.get()));
    },
  };
}

let instance: Promise<App> | null = null;
export function getApp(): Promise<App> {
  instance ??= start().catch((e) => {
    instance = null;
    throw e;
  });
  return instance;
}
