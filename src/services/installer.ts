import { backendFor } from '../core/models';
import { Observable } from '../core/observable';
import { getDeviceProfile } from './device';
import type { PackId, PackProgress, Packs } from './packs';

export interface InstallState {
  queue: PackId[];
  progress: PackProgress | null;
  error: string | null;
  /** Kurulu paketler değiştikçe artar; ekranlar listeyi yeniler. */
  revision: number;
}

/** İndirme ekrandan bağımsız sürer; sıradaki paketleri tek tek kurar. */
export class Installer {
  readonly state = new Observable<InstallState>({ queue: [], progress: null, error: null, revision: 0 });
  private controller: AbortController | null = null;

  constructor(private readonly packs: Packs) {}

  async install(ids: PackId[]): Promise<void> {
    const { queue } = this.state.get();
    this.state.set({ queue: [...queue, ...ids.filter((id) => !queue.includes(id))], error: null });
    if (this.controller) return;
    const controller = (this.controller = new AbortController());
    try {
      const backend = backendFor(await getDeviceProfile());
      for (let id = this.state.get().queue[0]; id && !controller.signal.aborted; id = this.state.get().queue[0]) {
        if (!(await this.packs.isInstalled(id, backend))) {
          await this.packs.install(id, backend, controller.signal, (progress) => {
            if (!controller.signal.aborted) this.state.set({ progress });
          });
        }
        this.state.set({ queue: this.state.get().queue.slice(1), progress: null, revision: this.state.get().revision + 1 });
      }
    } catch (e) {
      if (!controller.signal.aborted) this.state.set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.controller = null;
      this.state.set({ queue: [], progress: null });
    }
  }

  /** İndirilen baytlar saklanır; yeniden başlatınca kaldığı yerden sürer. */
  cancel(): void {
    this.controller?.abort();
  }

  async remove(id: PackId): Promise<void> {
    await this.packs.remove(id);
    this.state.set({ revision: this.state.get().revision + 1 });
  }
}
