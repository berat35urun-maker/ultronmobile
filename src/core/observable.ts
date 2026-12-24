/** useSyncExternalStore ile uyumlu en küçük durum deposu. */
export class Observable<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = (): T => this.value;
  set = (patch: Partial<T>): void => {
    this.value = { ...this.value, ...patch };
    this.listeners.forEach((l) => l());
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
