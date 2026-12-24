/** Türkçe metin yardımcıları: katlama (arama), cümle bölme, TTS için temizleme. */

/** Aramada kullanılan katlanmış biçim: küçük harf, aksansız. "IŞIK" ve "ışık" aynı sonucu verir. */
export function foldTr(input: string): string {
  return input
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const STOPWORDS = new Set(
  (
    'acaba ama ancak bana ben beni benim bir biraz bu bunu cok da daha de diye en gibi hakkinda hangi ' +
    'hani her icin ile ise kadar ki kim mi mu nasil ne neden nedir nerede o olan olarak onu sana sen ' +
    'seni senin su ve veya ya yani var yok lutfen bugun misin musun'
  ).split(' ')
);

/** Arama için anlamlı kökler. Türkçe eklemeli olduğundan uzun kelimeler ön eke indirgenir. */
export function searchStems(input: string, max = 8): string[] {
  const out: string[] = [];
  for (const word of foldTr(input).split(/[^a-z0-9]+/)) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    const stem = word.length > 6 ? word.slice(0, Math.max(5, word.length - 3)) : word;
    if (!out.includes(stem)) out.push(stem);
    if (out.length >= max) break;
  }
  return out;
}

/** FTS5 MATCH ifadesi. Kökler yalnızca [a-z0-9] içerdiğinden sorgu enjeksiyonu mümkün değildir. */
export function ftsQuery(input: string): string | null {
  const stems = searchStems(input);
  return stems.length ? stems.map((s) => `"${s}"*`).join(' OR ') : null;
}

const ABBREVIATIONS = /(?:^|\s)(?:dr|prof|doç|av|sn|vb|vs|örn|bkz|no|tel|yy)\.$/i;

/** Konuşma sentezi için cümlelere böler; çok uzun cümleleri virgül/boşluktan keser. */
export function splitSentences(input: string, maxLen = 220): string[] {
  const out: string[] = [];
  let current = '';
  const flush = () => {
    let s = current.trim();
    current = '';
    while (s.length > maxLen) {
      const window = s.slice(0, maxLen);
      const comma = Math.max(window.lastIndexOf(','), window.lastIndexOf(';'), window.lastIndexOf(':'));
      const cut = comma > maxLen * 0.4 ? comma + 1 : Math.max(window.lastIndexOf(' '), 0) || maxLen;
      out.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (/[\p{L}\p{N}]/u.test(s)) out.push(s);
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (c === '\n') {
      flush();
      continue;
    }
    current += c;
    if (!'.!?…'.includes(c)) continue;
    const next = input[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue; // 3.5, 09.30, "?!" gibi
    if (c === '.' && (ABBREVIATIONS.test(current) || /\s\d{1,2}\.$/.test(current) && /^\s+\p{Ll}/u.test(input.slice(i + 1)))) {
      continue;
    }
    flush();
  }
  flush();
  return out;
}

/** Markdown, bağlantı ve emoji gibi okunmaması gereken parçaları temizler. */
export function toSpeakable(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'bağlantı')
    .replace(/[*_`#>|~]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/%\s?(\d+)/g, 'yüzde $1')
    .replace(/(\d)\s?°C?/g, '$1 derece')
    .replace(/[ \t]+/g, ' ')
    .trim();
}
