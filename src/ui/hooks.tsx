import { createContext, useContext, useEffect, useState, useSyncExternalStore, type DependencyList } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { Observable } from '../core/observable';
import type { App } from '../services/app';

const AppContext = createContext<App | null>(null);
export const AppProvider = AppContext.Provider;
export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('AppProvider eksik');
  return app;
}

export function useObservable<T extends object>(source: Observable<T>): T {
  return useSyncExternalStore(source.subscribe, source.get, source.get);
}

/** Eşzamansız veriyi bağımlılık değişince yeniden okur; geç gelen eski yanıtı yok sayar. */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, error: null }),
      (e: unknown) => live && setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }))
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function useReducedMotion(): boolean {
  const { reduceMotion } = useObservable(useApp().prefs);
  const [system, setSystem] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => live && setSystem(v));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduceMotion === 'system' ? system : reduceMotion === 'on';
}
