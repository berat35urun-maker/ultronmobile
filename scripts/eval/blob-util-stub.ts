import { readFile } from 'node:fs/promises';
/** Kütüphanenin JSON kısıtlayıcısını Node içinde çalıştırmak için gereken tek dosya işlevi. */
export default { fs: { readFile: (path: string) => readFile(path, 'utf8') } };
