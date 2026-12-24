import { buildContext, estimateTokens } from '../src/core/context';
import { applyVoice, cleanTranscript, encodeWav, EndOfSpeech, rms, splitForStt, synthesisSpeed } from '../src/core/dsp';
import { detectMood } from '../src/core/persona';
import { DEFAULT_PREFS, parsePrefs } from '../src/core/prefs';
import { correctFalseClaims, isIdentityQuestion, isLooping, isStatusQuestion, tidyReply } from '../src/core/reply';
import { redactSensitive } from '../src/core/sensitive';
import { foldTr, ftsQuery, splitSentences, toSpeakable } from '../src/core/text';
import { fromLocalIso, parseTurkishTime, toLocalIso } from '../src/core/time';

describe('metin', () => {
  test('Türkçe katlama', () => {
    expect(foldTr('IŞIK İĞNE Çöğür')).toBe('isik igne cogur');
    expect(foldTr('ışık')).toBe(foldTr('IŞIK'));
  });
  test('FTS sorgusu yalnızca güvenli kökler içerir', () => {
    expect(ftsQuery('araba" OR 1=1 --')).toBe('"araba"*');
    expect(ftsQuery('ne ve bu')).toBeNull();
  });
  test('cümle bölme', () => {
    expect(splitSentences('Dr. Ayşe geldi. Saat 09.30 oldu! Tamam mı?')).toEqual(['Dr. Ayşe geldi.', 'Saat 09.30 oldu!', 'Tamam mı?']);
    expect(splitSentences('a '.repeat(300)).every((s) => s.length <= 220)).toBe(true);
    expect(splitSentences('...')).toEqual([]);
  });
  test('okunmaması gerekenler ayıklanır', () => {
    expect(toSpeakable('**Kalın** 🙂 https://a.b/c %20')).toBe('Kalın bağlantı yüzde 20');
  });
});

describe('zaman', () => {
  const now = new Date(2026, 11, 24, 14, 0); // Perşembe
  const at = (s: string) => {
    const d = parseTurkishTime(s, now);
    return d && toLocalIso(d);
  };
  test.each([
    ['10 dakika sonra ocağı kapat', '2026-12-24T14:10'],
    ['bir buçuk saat sonra ara', '2026-12-24T15:30'],
    ['yarın sabah 9 için', '2026-12-25T09:00'],
    ['akşam 8 buçukta', '2026-12-24T20:30'],
    ["saat 5'te", '2026-12-24T17:00'],
    ['yarın 09:00', '2026-12-25T09:00'],
    ['cuma 15:00', '2026-12-25T15:00'],
    ['5 Ocak 10:30', '2027-01-05T10:30'],
  ])('%s', (input, expected) => expect(at(input)).toBe(expected));
  test.each(['bir ara hatırlat', 'yarın hatırlat', '31 şubat 10:00', 'bugün 09:00'])('belirsiz ya da geçmiş: %s', (s) => expect(at(s)).toBeNull());
  test('var olmayan tarih reddedilir', () => {
    expect(fromLocalIso('2026-02-31T10:00')).toBeNull();
    expect(fromLocalIso('bozuk')).toBeNull();
  });
});

describe('hassas bilgi', () => {
  test.each([
    ['kartım 4111 1111 1111 1111', 'kart'],
    ['tc 10000000146', 'tckn'],
    ['TR33 0006 1005 1978 6457 8413 26', 'iban'],
    ['wifi şifresi: gizli42', 'parola'],
    ['şifrem 1234', 'parola'],
  ])('%s', (input, kind) => {
    const r = redactSensitive(input);
    expect(r.kinds).toContain(kind);
    expect(r.text).toContain(`[gizlendi:${kind}]`);
  });
  test('sıradan metin değişmez', () => {
    for (const s of ['şifremi unuttum', '05321234567 numarasını ara', '10 dakika sonra']) expect(redactSensitive(s)).toEqual({ text: s, kinds: [] });
  });
});

describe('yanıt denetimi', () => {
  test('döngü', () => {
    expect(isLooping('evet evet evet evet evet')).toBe(true);
    expect(isLooping('Bir insan, bir başka insanı anlamak ister.')).toBe(false);
  });
  test('tekrar ve yarım cümle atılır', () => {
    expect(tidyReply('Olur. Olur. Yarım kal', false)).toBe('Olur.');
  });
  test('yapılmamış işlem iddiası düzeltilir', () => {
    expect(correctFalseClaims('Alarmı kurdum.')).toMatch(/hiçbir işlem yapılmadı/);
    expect(correctFalseClaims('Dünyayı ele geçirebilirim.')).toMatch(/hiçbir gücüm yok/);
    expect(correctFalseClaims('Ben yapay zekâ değilim.')).toMatch(/yapay zekâyım/);
    expect(correctFalseClaims('Merhaba.')).toBe('Merhaba.');
  });
  test('durum sorusu', () => {
    expect(isStatusQuestion('Bana yarın 9 için alarm kurdun mu?')).toBe(true);
    expect(isStatusQuestion('Hatırlatıcılarım neler?')).toBe(true);
    expect(isStatusQuestion('Yarın 9 için alarm kur')).toBe(false);
  });
  test('kimlik sorusu', () => {
    for (const q of ['Merhaba, sen kimsin?', 'Yapay zekâ mısın?', 'Adın ne?']) expect(isIdentityQuestion(q)).toBe(true);
    expect(isIdentityQuestion('İnsan mısır yer mi?')).toBe(false);
  });
  test('ruh hali', () => {
    expect(detectMood('Bugün babamı kaybettim')).toBe('gentle');
    expect(detectMood('Anahtarımı kaybettim')).toBe('normal');
    expect(detectMood('Artık yaşamak istemiyorum')).toBe('crisis');
  });
});

describe('bağlam bütçesi', () => {
  test('bütçe aşılmaz, kullanıcı mesajı korunur', () => {
    const { turns, usedMemories } = buildContext({
      contextLen: 4096, systemTokens: 600, maxNewTokens: 220,
      recent: Array.from({ length: 200 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: 'uzun metin '.repeat(20) })),
      memories: Array.from({ length: 100 }, () => ({ kind: 'note' as const, text: 'not '.repeat(50) })),
      user: 'Son soru',
    });
    expect(turns.reduce((n, t) => n + estimateTokens(t.content), 0)).toBeLessThan(1300);
    expect(turns[0]!.role).toBe('user');
    expect(turns[turns.length - 1]!.content.endsWith('Son soru')).toBe(true);
    expect(usedMemories).toBeGreaterThan(0);
  });
});

describe('ses', () => {
  const rate = 22050;
  const tone = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / rate));
  test('efekt taşma ve NaN üretmez, sessizliği yükseltmez', () => {
    for (const x of [0, 0.5, 1]) {
      const y = applyVoice(tone, rate, x);
      expect(y.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
      expect(rms(y)).toBeGreaterThan(0.1);
    }
    expect(rms(applyVoice(new Float32Array(1000), rate, 1))).toBe(0);
  });
  test('perde telafisi algılanan hızı korur', () => {
    for (const speed of [0.6, 1, 1.6]) {
      const s = { intensity: 1, speed };
      const spoken = tone.length / synthesisSpeed(s);
      const out = applyVoice(new Float32Array(Math.round(spoken)), rate, 1).length;
      expect(tone.length / out).toBeCloseTo(speed, 2);
    }
  });
  test('WAV başlığı', () => {
    const wav = encodeWav(tone, rate);
    expect(String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12))).toBe('RIFFWAVE');
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(rate);
  });
  test('uzun kayıt kayıpsız bölünür', () => {
    const parts = splitForStt(new Float32Array(16000 * 50));
    expect(parts.every((p) => p.length <= 16000 * 15)).toBe(true);
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(16000 * 50);
  });
  test('konuşma sonu yalnızca konuşmadan sonra tetiklenir', () => {
    const d = new EndOfSpeech(1000, 300);
    for (let i = 0; i < 50; i++) expect(d.push(0.001, 100)).toBe(false);
    for (let i = 0; i < 5; i++) expect(d.push(0.2, 100)).toBe(false);
    expect(Array.from({ length: 10 }, () => d.push(0.001, 100)).pop()).toBe(true);
  });
  test('sessizlik uydurmaları atılır', () => {
    expect(cleanTranscript(' Altyazı M.K. ')).toBe('');
    expect(cleanTranscript('Not al.')).toBe('Not al.');
  });
});

test('bozuk ayar kaydı varsayılanlara döner', () => {
  expect(parsePrefs('{bozuk')).toEqual(DEFAULT_PREFS);
  expect(parsePrefs('null')).toEqual(DEFAULT_PREFS);
  expect(parsePrefs('{"speed":99,"llm":"baska","intensity":"x"}')).toEqual({ ...DEFAULT_PREFS, speed: 1.6 });
});
