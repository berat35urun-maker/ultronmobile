/** Kullanım: npx tsx scripts/voice-demo.ts giriş.f32 çıkış.wav örneklemeHızı yoğunluk */
import { readFileSync, writeFileSync } from 'node:fs';
import { applyVoice, encodeWav } from '../src/core/dsp';

const [input, output, rate = '22050', intensity = '0.8'] = process.argv.slice(2);
if (!input || !output) throw new Error('giriş ve çıkış dosyası gerekli');
const raw = readFileSync(input);
const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const start = performance.now();
const processed = applyVoice(samples, Number(rate), Number(intensity));
console.log(`${(samples.length / Number(rate)).toFixed(2)} sn ses, ${(performance.now() - start).toFixed(0)} ms işlem`);
writeFileSync(output, encodeWav(processed, Number(rate)));
