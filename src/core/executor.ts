import { TOOLS, type ToolName } from './tools';
import type { Plan, PlanStep } from './planner';
import { PERSONA_LINES } from './persona';

export type StepStatus = 'pending' | 'awaiting-approval' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'skipped';
export interface StepState extends PlanStep {
  status: StepStatus;
  attempts: number;
  message: string;
}
export interface ToolResult {
  ok: boolean;
  message: string;
  /** Yalnızca yan etki oluşmadığı kesin olan geçici hatalar yeniden denenir. */
  retryable?: boolean;
}
export type ToolHandler = (args: Record<string, string>, signal: AbortSignal) => Promise<ToolResult>;
export type ToolHandlers = Record<ToolName, ToolHandler>;

export interface ExecuteOptions {
  handlers: ToolHandlers;
  approve: (step: PlanStep) => Promise<boolean>;
  signal: AbortSignal;
  onUpdate?: (steps: StepState[]) => void;
  maxRetries?: number;
  timeoutMs?: number;
  delay?: (ms: number) => Promise<void>;
}

export interface ExecutionReport {
  status: 'succeeded' | 'partial' | 'failed' | 'cancelled';
  steps: StepState[];
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal, timeoutMs?: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => finish(() => reject(new Error('aborted')));
    const finish = (fn: () => void) => {
      if (timer) clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      fn();
    };
    if (signal.aborted) return reject(new Error('aborted'));
    signal.addEventListener('abort', onAbort);
    if (timeoutMs) timer = setTimeout(() => finish(() => reject(new Error('timeout'))), timeoutMs);
    promise.then(
      (v) => finish(() => resolve(v)),
      (e) => finish(() => reject(e))
    );
  });
}

export async function executePlan(plan: Plan, opts: ExecuteOptions): Promise<ExecutionReport> {
  const { handlers, approve, signal, onUpdate, maxRetries = 2, timeoutMs = 30_000 } = opts;
  const delay = opts.delay ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const steps: StepState[] = plan.steps.map((s) => ({ ...s, status: 'pending', attempts: 0, message: '' }));
  const set = (i: number, patch: Partial<StepState>) => {
    steps[i] = { ...steps[i]!, ...patch };
    onUpdate?.(steps.map((s) => ({ ...s })));
  };
  onUpdate?.(steps.map((s) => ({ ...s })));

  let halted: 'failed' | 'cancelled' | null = null;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (signal.aborted) halted = 'cancelled';
    if (halted) {
      set(i, {
        status: halted === 'cancelled' ? 'cancelled' : 'skipped',
        message: halted === 'cancelled' ? 'İptal edildi.' : 'Önceki adım başarısız olduğu için çalıştırılmadı.',
      });
      continue;
    }
    if (TOOLS[step.tool].risk === 'confirm') {
      set(i, { status: 'awaiting-approval' });
      let approved = false;
      try {
        approved = await abortable(approve({ tool: step.tool, args: step.args }), signal);
      } catch {
        approved = false;
      }
      if (!approved) {
        set(i, { status: 'cancelled', message: 'Onay verilmedi.' });
        halted = 'cancelled';
        continue;
      }
    }
    for (let attempt = 1; ; attempt++) {
      set(i, { status: 'running', attempts: attempt });
      let result: ToolResult;
      try {
        result = await abortable(handlers[step.tool](step.args, signal), signal, timeoutMs);
      } catch (e) {
        if (signal.aborted) {
          // İşlem arka planda bitmiş olabilir; kesin konuşma.
          set(i, { status: 'cancelled', message: 'İptal edildi. İşlem o sırada başlamış olabilir; kayıtlarınızı kontrol edin.' });
          halted = 'cancelled';
          break;
        }
        const timedOut = e instanceof Error && e.message === 'timeout';
        result = { ok: false, message: timedOut ? 'Zaman aşımı; sonuç doğrulanamadı.' : e instanceof Error ? e.message : String(e) };
      }
      if (result.ok) {
        set(i, { status: 'succeeded', message: result.message });
        break;
      }
      if (result.retryable && attempt <= maxRetries && !signal.aborted) {
        await delay(200 * attempt);
        continue;
      }
      set(i, { status: 'failed', message: result.message });
      halted = 'failed';
      break;
    }
  }
  const done = steps.filter((s) => s.status === 'succeeded').length;
  const status =
    done === steps.length ? 'succeeded' : done > 0 ? 'partial' : steps.some((s) => s.status === 'failed') ? 'failed' : 'cancelled';
  return { status, steps };
}

/** Kullanıcıya söylenecek özet, yalnızca gerçek sonuçlardan üretilir. */
export function describeReport(report: ExecutionReport, variant = 0): string {
  const lead =
    report.status === 'succeeded'
      ? PERSONA_LINES.allDone[variant % PERSONA_LINES.allDone.length]!
      : PERSONA_LINES[report.status][0]!;
  const lines = report.steps.map((s) => (s.status === 'succeeded' ? s.message : `${TOOLS[s.tool].label}: ${s.message}`));
  return [...lines, lead].filter(Boolean).join('\n');
}
