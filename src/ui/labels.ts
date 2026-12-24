import type { StepStatus } from '../core/executor';
import type { PlanStep } from '../core/planner';
import type { Phase } from '../services/assistant';

export const PHASE_LABEL: Record<Phase, string> = {
  idle: 'Hazır',
  listening: 'Dinliyorum',
  transcribing: 'Konuşma yazıya çevriliyor',
  loading: 'Model belleğe yükleniyor',
  thinking: 'Düşünüyorum',
  executing: 'Görev yürütülüyor',
  'awaiting-approval': 'Onayınız bekleniyor',
  speaking: 'Konuşuyorum',
};
export const STEP_LABEL: Record<StepStatus, string> = {
  pending: 'sırada',
  'awaiting-approval': 'onay bekliyor',
  running: 'çalışıyor',
  succeeded: 'tamamlandı',
  failed: 'başarısız',
  cancelled: 'iptal edildi',
  skipped: 'atlandı',
};
const ARG_LABEL: Record<string, string> = {
  body: 'Metin', query: 'Aranan', title: 'Görev', text: 'Hatırlatma', when: 'Zaman', app: 'Uygulama', source: 'İsteğiniz',
};
export function argLines(step: Pick<PlanStep, 'args'>): string[] {
  return Object.entries(step.args)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${ARG_LABEL[k] ?? k}: ${k === 'when' ? v.replace('T', ' ') : v}`);
}
