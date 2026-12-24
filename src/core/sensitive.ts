/**
 * Hassas veri maskesi. Kalıcı hafızaya yazılmadan ÖNCE uygulanır.
 * Kesin eşleşme (sağlama basamağı) kullanılan yerlerde telefon/sipariş numaraları yanlışlıkla silinmez.
 */
export type SensitiveKind = 'kart' | 'tckn' | 'iban' | 'parola' | 'anahtar';

export interface Redaction {
  text: string;
  kinds: SensitiveKind[];
}

export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = [...value].map(Number) as number[];
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === tenth && d[10] === eleventh;
}

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

const SECRET_WORD =
  '(?:şifre|sifre|parola|password|passwd|pin(?:\\s*kod)?|cvv|cvc|doğrulama kodu|onay kodu|tek kullanımlık (?:şifre|kod))';
const SECRET_SUFFIX = '(?:[mn]?[ıiuü]?[mz]?|[ıiuü]?[mn]?[ıiuü]?z?|s[ıiuü])';
// "şifrem 1234", "wifi şifresi: abc123", "parolam şu: x" — değer kısmı rakam/simge içermeli ya da ":"/"=" ile gelmeli.
const SECRET = new RegExp(
  `(${SECRET_WORD}${SECRET_SUFFIX})(\\s*(?:[:=]|şu\\s*:?|budur\\s*:?)\\s*|\\s+)(\\S+)`,
  'giu'
);

export function redactSensitive(input: string): Redaction {
  const kinds = new Set<SensitiveKind>();
  const mark = (k: SensitiveKind) => {
    kinds.add(k);
    return `[gizlendi:${k}]`;
  };
  let text = input
    .replace(/\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, () => mark('iban'))
    .replace(/\b(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{16,}\b/g, () => mark('anahtar'))
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => (passesLuhn(m.replace(/\D/g, '')) ? mark('kart') : m))
    .replace(/\b[1-9]\d{10}\b/g, (m) => (isValidTckn(m) ? mark('tckn') : m));
  text = text.replace(SECRET, (whole, word: string, sep: string, value: string) => {
    if (value.startsWith('[gizlendi')) return whole;
    const explicit = /[:=]|şu|budur/i.test(sep);
    if (!explicit && !/\d/.test(value)) return whole;
    return `${word}${sep}${mark('parola')}`;
  });
  return { text, kinds: [...kinds] };
}
