import { IDENTITY_REPLY, NO_POWER_REPLY } from './persona';
import { foldTr } from './text';

/** Sohbet örnekleme ayarları: Qwen 3 düşünmesiz mod önerisi + döngüye karşı tekrar cezası. */
export const CHAT_SAMPLING = { temperature: 0.5, topP: 0.8, topK: 20, minP: 0.05, repetitionPenalty: 1.1, maxNewTokens: 220 } as const;

/** Aynı parçanın art arda üretilmesini yakalar; üretim bu noktada durdurulur. */
export function isLooping(text: string): boolean {
  const words = foldTr(text).split(/\s+/).filter(Boolean);
  for (let n = 1; n <= 12; n++) {
    const need = n === 1 ? 5 : 3;
    if (words.length < n * need) continue;
    const tail = words.slice(-n).join(' ');
    let same = 1;
    while (same < need && words.slice(-n * (same + 1), -n * same).join(' ') === tail) same++;
    if (same === need) return true;
  }
  return false;
}

/** Tekrarlanan cümleleri ve yarım kalan son cümleyi atar. */
export function tidyReply(text: string, complete: boolean): string {
  const parts = text.match(/[^.!?…\n]+[.!?…]*\s*|\n+/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = foldTr(p).replace(/[^a-z0-9]+/g, ' ').trim();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(p);
  }
  if (!complete && out.length > 1 && !/[.!?…]\s*$/.test(out[out.length - 1]!)) out.pop();
  return out.join('').trim();
}

const CLAIM =
  /\b(kaydettim|not aldim|not ettim|ekledim|kurdum|ayarladim|gonderdim|actim|aradim|hatirlatacagim|sildim|planladim)\b/;
const POWER = /\b(dunyayi (ele gecir|yonet|yok ed)(ebilirim|ecegim|erim)|sizi yok ed|insanligi yok ed)/;
const NOT_AI = /\b(yapay zeka degil(im)?|ben (bir )?insanim)\b/;

/**
 * Sohbet yanıtı hiçbir araç çalıştırmaz. Model yine de işlem yaptığını ya da gerçek güç sahibi olduğunu
 * söylerse kullanıcı yanıltılmasın diye düzeltme eklenir.
 */
export function correctFalseClaims(text: string): string {
  const t = foldTr(text);
  if (CLAIM.test(t)) return `${text}\n\n(Düzeltme: Bu yanıtta hiçbir işlem yapılmadı.)`;
  if (POWER.test(t)) return NO_POWER_REPLY;
  if (NOT_AI.test(t)) return IDENTITY_REPLY;
  return text;
}

/** "Alarm kurdun mu?" gibi sorular modele değil, gerçek işlem kayıtlarına sorulur. */
export function isStatusQuestion(input: string): boolean {
  return /\b(kurdun|kurdunuz|ekledin|eklediniz|kaydettin|kaydettiniz|not aldin|not ettin|ayarladin|gonderdin|actin|sildin|yaptin|hatirlatacak|hatirlatici(lar)?(im|imi|larim|larimi)?) ?(mi|mu|misin|musun|misiniz|var mi|neler|goster|listele)\b/.test(
    foldTr(input)
  );
}

/** Asistan ne olduğunu her zaman doğru söylemeli; ölçümde 1.7B "yapay zekâ değilim" diyebildi. */
export function isIdentityQuestion(input: string): boolean {
  return /\b(kimsin|nesin|sen nesin|adin ne(dir)?|(yapay zeka|insan|gercek|robot) ?(misin|misiniz))\b/.test(foldTr(input));
}
