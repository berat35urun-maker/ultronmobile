import { foldTr } from './text';

/**
 * Türkçe zaman ifadelerini belirlenimci olarak çözer. Küçük dil modelleri tarih hesabında güvenilir
 * olmadığından model yalnızca ifadeyi seçer, hesap burada yapılır. Belirsizse null döner; tahmin edilmez.
 */
const NUMBERS: Record<string, number> = {
  bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10,
  yirmi: 20, otuz: 30, kirk: 40, elli: 50, yarim: 0.5, bucuk: 0.5,
};
const DAYS: Record<string, number> = {
  pazartesi: 1, sali: 2, carsamba: 3, persembe: 4, cuma: 5, cumartesi: 6, pazar: 0,
};
const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];

function parseNumber(words: string): number | null {
  const t = words.trim();
  if (!t) return null;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  let total = 0;
  for (const part of t.split(/\s+/)) {
    const n = /^\d+$/.test(part) ? Number(part) : NUMBERS[part];
    if (n === undefined) return null;
    total += n;
  }
  return total;
}

const NUM = '(\\d+(?:[.,]\\d+)?(?:\\s+bucuk)?|(?:(?:bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|elli|yarim|bucuk)\\s*)+)';

export function parseTurkishTime(input: string, now: Date): Date | null {
  const t = ` ${foldTr(input).replace(/['’]/g, ' ').replace(/\s+/g, ' ').trim()} `;

  // Göreli: "10 dakika sonra", "bir buçuk saat içinde"
  let offset = 0;
  let matched = false;
  const relative = /\b(sonra|icinde|sonraya|icerisinde|sonrasina)\b/.test(t);
  if (relative) {
    const re = new RegExp(`\\b${NUM}\\s*(saniye|sn|dakika|dk|saat|sa|gun|hafta)`, 'g');
    for (const m of t.matchAll(re)) {
      const n = parseNumber(m[1]!);
      if (n === null || n <= 0) return null;
      const unit = m[2]!;
      const ms = unit.startsWith('sn') || unit === 'saniye' ? 1e3
        : unit.startsWith('d') ? 6e4
        : unit.startsWith('sa') ? 36e5
        : unit === 'gun' ? 864e5
        : 6048e5;
      offset += n * ms;
      matched = true;
    }
  }
  const clock = parseClock(t);
  if (matched && !clock) return new Date(now.getTime() + offset);

  // Gün
  const day = new Date(now);
  day.setSeconds(0, 0);
  let explicitDay = true;
  const date = t.match(new RegExp(`\\b(\\d{1,2}) (${MONTHS.join('|')})(?: (\\d{4}))?`));
  const weekday = Object.keys(DAYS)
    .sort((a, b) => b.length - a.length)
    .find((d) => new RegExp(`\\b${d}`).test(t));
  if (matched) day.setTime(now.getTime() + offset);
  else if (date) {
    const month = MONTHS.indexOf(date[2]!);
    const year = date[3] ? Number(date[3]) : now.getFullYear();
    const d = Number(date[1]);
    day.setFullYear(year, month, d);
    if (day.getMonth() !== month || day.getDate() !== d) return null; // 31 Şubat
  } else if (/\b(obur gun|ertesi gun)\b/.test(t)) day.setDate(day.getDate() + 2);
  else if (/\byarin/.test(t)) day.setDate(day.getDate() + 1);
  else if (weekday) {
    const diff = (DAYS[weekday]! - now.getDay() + 7) % 7;
    day.setDate(day.getDate() + (diff || 7));
  } else explicitDay = /\b(bugun|bu aksam|bu gece)\b/.test(t);

  if (!clock) return null; // Saat söylenmediyse uydurma.
  day.setHours(clock.h, clock.m, 0, 0);

  if (day.getTime() <= now.getTime()) {
    if (date && !date[3]) day.setFullYear(day.getFullYear() + 1);
    else if (!explicitDay) {
      // "saat 8'de" ve öğleden sonrayız: önce bugün 20:00, olmazsa yarın.
      if (clock.ambiguous && clock.h < 12) {
        const evening = new Date(day);
        evening.setHours(clock.h + 12);
        if (evening.getTime() > now.getTime()) return evening;
      }
      day.setDate(day.getDate() + 1);
    } else if (clock.ambiguous && clock.h < 12) {
      day.setHours(clock.h + 12);
    }
  }
  return day.getTime() > now.getTime() ? day : null;
}

function parseClock(t: string): { h: number; m: number; ambiguous: boolean } | null {
  const pm = /\b(aksam|ogleden sonra|ikindi)/.test(t);
  const night = /\b(gece|geceleyin)/.test(t);
  const am = /\b(sabah|safak)/.test(t);
  let h: number | null = null;
  let m = 0;
  let digital = false;
  const hm = t.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  if (hm) {
    h = Number(hm[1]);
    m = Number(hm[2]);
    digital = hm[1]!.length === 2;
  } else {
    const suffix = '(?:de|da|te|ta|ye|ya|e|a|i|yi)?';
    const spoken = new RegExp(`\\b(?:saat|sabah|aksam|gece|ogleden sonra) (?:saat )?${NUM}${suffix}\\b(?! ?(?:dakika|dk|saat|gun|saniye|hafta))`);
    const bare = new RegExp(`\\b(\\d{1,2}) (?:de|da|te|ta|ye|ya)\\b`);
    const s = t.match(spoken) ?? t.match(bare);
    if (s) {
      const n = parseNumber(s[1]!);
      if (n === null) return null;
      h = Math.floor(n);
      m = Math.round((n - h) * 60);
    } else if (/\b(gece yarisi)\b/.test(t)) h = 0;
    else if (/\b(oglen|ogle vakti|ogleyin)\b/.test(t)) h = 12;
  }
  if (h === null || h > 23) return null;
  if (pm && h < 12) h += 12;
  else if (night && h >= 8 && h < 12) h += 12;
  else if (night && h === 12) h = 0;
  return { h, m, ambiguous: !pm && !night && !am && !digital && h > 0 && h < 12 };
}

export function formatDateTr(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(date.getDate())}.${p(date.getMonth() + 1)}.${date.getFullYear()} ${p(date.getHours())}:${p(date.getMinutes())}`;
}

/** Saat dilimi eklenmemiş yerel zaman: YYYY-MM-DDTHH:mm. Dakikaya yukarı yuvarlanır ki geçmişte kalmasın. */
export function toLocalIso(date: Date): string {
  const d = new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromLocalIso(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(y, mo - 1, d, h, mi);
  return date.getMonth() === mo - 1 && date.getDate() === d && date.getHours() === h ? date : null;
}
