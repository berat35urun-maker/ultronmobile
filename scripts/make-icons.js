/** Özgün KOR simgesini SVG'den üretir: node scripts/make-icons.js (Playwright gerekir). */
const path = require('node:path');
const { chromium } = require('playwright');

const point = (r, deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)].map((v) => v.toFixed(2)).join(',');
const plates = (outer, inner, fill, stroke) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = i * 60 - 90;
    return `<polygon points="${point(outer, a + 5)} ${point(outer, a + 55)} ${point(inner, a + 49)} ${point(inner, a + 11)}" fill="${fill(i)}" stroke="${stroke}" stroke-width="2"/>`;
  }).join('');
const blades = (fill) =>
  Array.from({ length: 3 }, (_, i) => {
    const a = i * 120 - 90;
    return `<polygon points="${point(214, a)} ${point(92, a + 34)} ${point(58, a)} ${point(92, a - 34)}" fill="${fill}"/>`;
  }).join('');

const metal = ['#3A3F48', '#2A2E35', '#1D2026', '#17191E', '#22262D', '#31363E'];
const color = (scale) => `<g transform="scale(${scale})">
  <circle r="300" fill="url(#g)"/>
  ${plates(330, 236, (i) => metal[i], '#4B515C')}
  ${blades('url(#b)')}
  <polygon points="${point(66, -90)} ${point(66, 0)} ${point(66, 90)} ${point(66, 180)}" fill="#FFD9CF"/>
  <polygon points="${point(40, -90)} ${point(40, 0)} ${point(40, 90)} ${point(40, 180)}" fill="#FF2A2A"/></g>`;
const mono = (scale) => `<g transform="scale(${scale})">${plates(330, 236, () => '#fff', 'none')}${blades('#fff')}</g>`;
const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="-512 -512 1024 1024"><defs>
  <radialGradient id="g"><stop offset="0" stop-color="#FF2A2A" stop-opacity=".75"/><stop offset=".6" stop-color="#8A0E12" stop-opacity=".25"/><stop offset="1" stop-color="#07080A" stop-opacity="0"/></radialGradient>
  <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF5A3C"/><stop offset="1" stop-color="#B3121A"/></linearGradient></defs>
  ${bg ? `<rect x="-512" y="-512" width="1024" height="1024" fill="#07080A"/>` : ''}${body}</svg>`;

const FILES = [
  ['icon.png', svg(color(1.22), true), 1024],
  ['splash-icon.png', svg(color(1.35), false), 1024],
  ['android-icon-foreground.png', svg(color(0.86), false), 1024],
  ['android-icon-monochrome.png', svg(mono(0.86), false), 1024],
  ['notification-icon.png', svg(mono(1.4), false), 96],
];
(async () => {
  const browser = await chromium.launch();
  for (const [name, markup, size] of FILES) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>body{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${markup}`);
    await page.screenshot({ path: path.join(__dirname, '../assets', name), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
