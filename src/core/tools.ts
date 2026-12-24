import { foldTr } from './text';

/**
 * İzinli araçların tek kaynağı. Burada olmayan hiçbir araç çalıştırılamaz.
 * `schema`, hem react-native-executorch kısıtlı üretimine hem de kendi doğrulayıcımıza verilir;
 * bu yüzden yalnızca kütüphanenin desteklediği JSON Schema anahtarlarını kullanır.
 */
export type ToolName =
  | 'note_create'
  | 'note_search'
  | 'task_add'
  | 'task_list'
  | 'task_complete'
  | 'reminder_schedule'
  | 'app_open';

export interface StringProp {
  type: 'string';
  minLength?: number;
  maxLength?: number;
  enum?: readonly string[];
}
export interface ArgSchema {
  type: 'object';
  properties: Record<string, StringProp>;
  required: readonly string[];
  additionalProperties: false;
}
export interface ToolSpec {
  name: ToolName;
  label: string;
  /** Modele gösterilen açıklama. */
  description: string;
  schema: ArgSchema;
  /** 'confirm': uygulama dışına çıkan ya da var olan kaydı değiştiren işlemler her seferinde onay ister. */
  risk: 'safe' | 'confirm';
}

export const APP_IDS = ['harita', 'telefon', 'sms', 'eposta', 'tarayici', 'whatsapp', 'youtube', 'spotify', 'ayarlar'] as const;
export type AppId = (typeof APP_IDS)[number];

const obj = (properties: ArgSchema['properties'], required = Object.keys(properties)): ArgSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

export const TOOLS: Record<ToolName, ToolSpec> = {
  note_create: {
    name: 'note_create',
    label: 'Not oluştur',
    description: 'yeni not yazar',
    schema: obj({ body: { type: 'string', minLength: 1, maxLength: 400 } }),
    risk: 'safe',
  },
  note_search: {
    name: 'note_search',
    label: 'Notlarda ara',
    description: 'kayıtlı notları bulur, okur, listeler',
    schema: obj({ query: { type: 'string', maxLength: 80 } }),
    risk: 'safe',
  },
  task_add: {
    name: 'task_add',
    label: 'Görev ekle',
    description: 'yapılacaklar listesine görev ekler',
    schema: obj({ title: { type: 'string', minLength: 1, maxLength: 120 } }),
    risk: 'safe',
  },
  task_list: {
    name: 'task_list',
    label: 'Görevleri listele',
    description: 'yapılacaklar listesini gösterir',
    schema: obj({}),
    risk: 'safe',
  },
  task_complete: {
    name: 'task_complete',
    label: 'Görevi tamamla',
    description: 'bir görevi bitti olarak işaretler',
    schema: obj({ title: { type: 'string', minLength: 1, maxLength: 120 } }),
    risk: 'confirm',
  },
  reminder_schedule: {
    name: 'reminder_schedule',
    label: 'Hatırlatıcı kur',
    description: 'belirli bir zamanda bildirim gönderir',
    schema: obj({
      text: { type: 'string', minLength: 1, maxLength: 120 },
      /** Yerel zaman, YYYY-MM-DDTHH:mm. Model değil, core/time.ts hesaplar. */
      when: { type: 'string', minLength: 16, maxLength: 16 },
      /** Kullanıcının özgün cümlesi; bildirimde gösterilir. */
      source: { type: 'string', maxLength: 300 },
    }),
    risk: 'safe',
  },
  app_open: {
    name: 'app_open',
    label: 'Uygulama aç',
    description: 'telefondaki başka bir uygulamayı açar',
    schema: obj({
      app: { type: 'string', enum: APP_IDS },
      query: { type: 'string', maxLength: 120 },
    }),
    risk: 'confirm',
  },
};
export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[];

export function isToolName(value: unknown): value is ToolName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TOOLS, value);
}

/** Araç argümanlarını şemaya göre doğrular; bilinmeyen alan, eksik alan ve tür hatası reddedilir. */
export function validateArgs(
  tool: ToolName,
  args: unknown
): { ok: true; args: Record<string, string> } | { ok: false; error: string } {
  const { schema } = TOOLS[tool];
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return { ok: false, error: 'argümanlar nesne değil' };
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(args)) {
    if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) return { ok: false, error: `bilinmeyen alan: ${key}` };
    const prop = schema.properties[key]!;
    if (typeof raw !== 'string') return { ok: false, error: `${key} metin olmalı` };
    const value = raw.trim();
    if (value.length < (prop.minLength ?? 0)) return { ok: false, error: `${key} boş` };
    if (value.length > (prop.maxLength ?? Infinity)) return { ok: false, error: `${key} çok uzun` };
    if (prop.enum && !prop.enum.includes(value)) return { ok: false, error: `${key} izinli değil: ${value}` };
    out[key] = value;
  }
  for (const key of schema.required) if (!(key in out)) return { ok: false, error: `eksik alan: ${key}` };
  return { ok: true, args: out };
}

/** İzinli URL şemaları. Kullanıcı metni her zaman kodlanır; tel/sms yalnızca numara doğrulanırsa üretilir. */
export function buildAppUrl(
  app: AppId,
  query: string,
  platform: 'android' | 'ios'
): { ok: true; url: string } | { ok: false; error: string } {
  const q = encodeURIComponent(query.trim());
  const phone = query.replace(/[\s()-]/g, '');
  const validPhone = /^\+?\d{3,15}$/.test(phone);
  switch (app) {
    case 'harita':
      return { ok: true, url: platform === 'ios' ? `maps://?q=${q}` : `geo:0,0?q=${q}` };
    case 'telefon':
      return validPhone ? { ok: true, url: `tel:${phone}` } : { ok: false, error: 'Geçerli bir telefon numarası gerekiyor.' };
    case 'sms':
      return validPhone ? { ok: true, url: `sms:${phone}` } : { ok: false, error: 'Geçerli bir telefon numarası gerekiyor.' };
    case 'eposta':
      if (!query.trim()) return { ok: true, url: 'mailto:' };
      return /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(query.trim())
        ? { ok: true, url: `mailto:${query.trim()}` }
        : { ok: false, error: 'Geçerli bir e-posta adresi gerekiyor.' };
    case 'tarayici': {
      const t = query.trim();
      if (/^(https:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i.test(t)) {
        return { ok: true, url: t.toLowerCase().startsWith('https://') ? t : `https://${t}` };
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return { ok: false, error: 'Yalnızca https adresleri açılabilir.' };
      return { ok: true, url: `https://duckduckgo.com/?q=${q}` };
    }
    case 'whatsapp':
      return { ok: true, url: validPhone ? `whatsapp://send?phone=${phone.replace('+', '')}` : 'whatsapp://send' };
    case 'youtube':
      return {
        ok: true,
        url: platform === 'ios' ? (q ? `youtube://results?search_query=${q}` : 'youtube://') : `https://www.youtube.com/${q ? `results?search_query=${q}` : ''}`,
      };
    case 'spotify':
      return { ok: true, url: q ? `spotify:search:${q}` : 'spotify:' };
    case 'ayarlar':
      return { ok: true, url: 'app-settings:' };
  }
}

const APP_WORDS: Record<AppId, RegExp> = {
  harita: /\b(harita|navigasyon|yol tarifi)/,
  telefon: /\btelefon/,
  sms: /\b(sms|mesaj)/,
  eposta: /\b(e ?-?posta|mail)/,
  tarayici: /\b(tarayici|internette|web|site)/,
  whatsapp: /\bwhatsapp/,
  youtube: /\byoutube/,
  spotify: /\bspotify/,
  ayarlar: /\bayarlar/,
};
/** Hangi uygulamanın istendiği modele bırakılmaz: 1.7B "YouTube" isteğini haritaya çevirebildi. */
export function mentionedApps(input: string): AppId[] {
  const t = foldTr(input);
  const found = APP_IDS.filter((id) => APP_WORDS[id].test(t));
  // "Telefonumda Spotify aç", "WhatsApp mesajı": özel ad varsa genel sözcük uygulama adı sayılmaz.
  const specific = found.filter((id) => id === 'whatsapp' || id === 'youtube' || id === 'spotify' || id === 'harita');
  return specific.length ? specific : found;
}

/**
 * Hangi araçların bu cümlede akla yatkın olduğunu anahtar kelimelerle belirler.
 * Eşleşme yoksa planlama hiç yapılmaz (sohbet); eşleşme varsa modele yalnızca bu adaylar sunulur.
 * Böylece küçük modelin ilgisiz araç seçme olasılığı kısıtlanır.
 */
export function candidateTools(input: string): ToolName[] {
  const t = ` ${foldTr(input).replace(/['’]/g, ' ')} `;
  const has = (re: RegExp) => re.test(t);
  const out = new Set<ToolName>();
  const list = has(/\b(goster\w*|listele\w*|oku|okur|neler\w*|ara|arar|bul|bulur|hangi\w*|var mi|ne var|bak|bakar|getir|soyle)\b/);
  const write = has(/\b(al|yaz|kaydet|ekle|olustur|tut|not et)\b/);
  if (has(/\bnot(u|um|umu|lar|larim|larimi|larimda|larda|lari|umda)?\b/)) {
    if (list) out.add('note_search');
    if (write) out.add('note_create');
  }
  if (has(/\b(gorev|yapilacak|to ?do|listem)/) || has(/\blistey?e\b/)) {
    const add = has(/\b(ekle|koy|yaz|olustur|kaydet)/);
    if (!add && has(/\b(tamamla|bitti|bitir|yaptim|isaretle|hallettim)/)) out.add('task_complete');
    else {
      if (add) out.add('task_add');
      if (list) out.add('task_list');
    }
  }
  if (has(/\b(hatirlat|animsat|uyar|haber ver|bildirim (kur|gonder)|alarm)/)) out.add('reminder_schedule');
  if (mentionedApps(input).length && has(/\b(ac|acar|acabilir|ara|gonder|git|goster|baslat|yaz|gir)\b/)) out.add('app_open');
  return TOOL_NAMES.filter((n) => out.has(n));
}
