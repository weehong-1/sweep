'use strict';

// Draws the Chrome Web Store images from the current build, in English and
// Traditional Chinese, into store\images\<locale>\:
//   1-popup.png, 2-settings.png, 3-dark.png      screenshots, 1280x800
//   promo-small-440x280.png, promo-marquee-1400x560.png
// Run it through make-store-images.ps1, which builds first. Needs Node 22+ and
// Google Chrome; nothing is downloaded.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start, logoSvg } = require('./store-media/chrome');

const ROOT = path.resolve(__dirname, '..');

const TEXT = {
  en: {
    popup: { title: 'Clear browsing data in one click', bullets: ['Pick a time range and what to clear', 'A dot marks what has something to clear', 'Nothing about you is sent anywhere'] },
    settings: { title: 'Keep what matters', bullets: ['A cookie whitelist for sites you trust', 'Stay signed in to Google, GitHub and more', 'Sync your settings to your other computers'] },
    dark: { title: 'Light and dark', bullets: ['Follows your system theme', 'English and Traditional Chinese', 'Small, fast, no account needed'] },
    marquee: { title: 'Clear browsing data in one click', sub: 'Keep the sites that matter. No account, no tracking.' },
    small: 'Clear browsing data in one click',
  },
  zh_TW: {
    popup: { title: '一鍵清除瀏覽資料', bullets: ['選擇時間範圍和要清除的項目', '圓點標示哪些項目有資料可清除', '不會傳送任何關於你的資料'] },
    settings: { title: '保留重要的資料', bullets: ['為信任的網站設定 Cookie 白名單', '一鍵保持 Google、GitHub 等網站登入', '把設定同步到你的其他電腦'] },
    dark: { title: '淺色與深色主題', bullets: ['跟隨系統主題', '支援英文與繁體中文', '輕巧快速，不需要帳號'] },
    marquee: { title: '一鍵清除瀏覽資料', sub: '保留重要的網站。不需要帳號，沒有追蹤。' },
    small: '一鍵清除瀏覽資料',
  },
};

const FONTS = {
  en: `'Segoe UI', system-ui, sans-serif`,
  zh_TW: `'Segoe UI', 'Microsoft JhengHei UI', 'Microsoft JhengHei', system-ui, sans-serif`,
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (font, css, body) => `<!doctype html><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; }
html, body { width: 100%; height: 100%; overflow: hidden; }
body { font-family: ${font}; -webkit-font-smoothing: antialiased; }
${css}</style>${body}`;

// A 1280x800 screenshot: caption on the left, Sweep on the right.
function screenshot({ font, dark, text, image, card }) {
  const c = dark
    ? { bg: 'linear-gradient(115deg, #181b1d 0%, #14201e 55%, #0f2622 100%)', fg: '#eef0f1', muted: '#c4cacd', dot: '#2dd4bf', shadow: '0 24px 60px rgba(0,0,0,.45)', edge: '1px solid rgba(255,255,255,.06)' }
    : { bg: 'linear-gradient(115deg, #f6f5f1 0%, #eef1ec 55%, #e1eee8 100%)', fg: '#1b1d1f', muted: '#454c52', dot: '#0f766e', shadow: '0 22px 56px rgba(24,48,42,.18)', edge: 'none' };
  return page(font, `
body { background: ${c.bg}; color: ${c.fg}; }
.copy { position: absolute; left: 76px; top: 0; bottom: 0; width: 580px; display: flex; flex-direction: column; justify-content: center; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 24px; font-weight: 600; margin-bottom: 30px; }
.brand svg { width: 34px; height: 34px; }
h1 { font-size: 54px; line-height: 1.16; font-weight: 700; letter-spacing: -0.01em; margin-bottom: 30px; }
ul { list-style: none; padding: 0; }
li { position: relative; padding-left: 28px; font-size: 22px; line-height: 1.35; color: ${c.muted}; margin-bottom: 18px; }
li::before { content: ''; position: absolute; left: 3px; top: 0.5em; width: 9px; height: 9px; border-radius: 50%; background: ${c.dot}; }
.shot { position: absolute; right: 72px; top: 50%; transform: translateY(-50%); width: ${card.width}px; height: ${card.height}px;
  border-radius: 18px; overflow: hidden; box-shadow: ${c.shadow}; border: ${c.edge}; background: ${card.bg}; }
.shot img { display: block; width: ${card.imageWidth}px; margin: ${card.inset}px auto 0; }`,
  `<div class="copy"><div class="brand">${logoSvg('#0f766e', '#fff')}Sweep</div><h1>${esc(text.title)}</h1>
<ul>${text.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>
<div class="shot"><img src="${image}"></div>`);
}

function marquee({ font, text, image }) {
  return page(font, `
body { background: linear-gradient(115deg, #12796f 0%, #0f6f66 50%, #0b5952 100%); color: #fff; }
.copy { position: absolute; left: 110px; top: 0; bottom: 0; width: 720px; display: flex; flex-direction: column; justify-content: center; }
.brand { display: flex; align-items: center; gap: 26px; font-size: 76px; font-weight: 700; margin-bottom: 26px; }
.brand svg { width: 104px; height: 104px; filter: drop-shadow(0 8px 18px rgba(0,0,0,.22)); }
h1 { font-size: 46px; line-height: 1.2; font-weight: 700; margin-bottom: 16px; }
p { font-size: 22px; color: rgba(255,255,255,.88); }
.shot { position: absolute; left: 900px; top: 50px; width: 390px; border-radius: 22px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.3); }
.shot img { display: block; width: 100%; }`,
  `<div class="copy"><div class="brand">${logoSvg('#fff', '#0f766e')}Sweep</div><h1>${esc(text.title)}</h1><p>${esc(text.sub)}</p></div>
<div class="shot"><img src="${image}"></div>`);
}

function small({ font, text }) {
  return page(font, `
body { background: linear-gradient(115deg, #12796f 0%, #0f6f66 50%, #0b5952 100%); color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; }
svg { width: 92px; height: 92px; filter: drop-shadow(0 6px 14px rgba(0,0,0,.25)); margin-bottom: 14px; }
h1 { font-size: 40px; font-weight: 800; line-height: 1.1; margin-bottom: 14px; text-shadow: 0 2px 6px rgba(0,0,0,.2); }
p { font-size: 16px; color: rgba(255,255,255,.92); }`,
  `${logoSvg('#fff', '#0f766e')}<h1>Sweep</h1><p>${esc(text)}</p>`);
}

async function makeLocale(locale) {
  const text = TEXT[locale];
  const font = FONTS[locale];
  const out = path.join(ROOT, 'store', 'images', locale);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `sweep-images-${locale}-`));
  fs.mkdirSync(out, { recursive: true });
  // The default selection, two whitelisted sites and automatic cleaning on.
  const chrome = await start(locale, { settings: { whitelist: ['github.com', 'google.com'], useWhitelist: true, autoClean: true } });
  try {
    // Sweep's own pages, at 2x.
    for (const dark of [false, true]) {
      const popup = await chrome.openPage('popup.html', { width: 380, height: 800, dark });
      await popup.shot(path.join(work, dark ? 'popup-dark.png' : 'popup-light.png'), await popup.box('body'));
      await popup.close();
    }
    const settings = await chrome.openPage('options.html', { width: 700 });
    const body = await settings.box('body');
    // The whole page is too tall to read at this size, so show the part the
    // caption is about: the whitelist card (with its one-click sites) and the
    // sync card below it.
    // Cut halfway into the gaps, so no edge of the neighbouring cards shows.
    const [above, whitelist, sync, below] = await Promise.all([2, 3, 4, 5].map((n) => settings.box(`section.card:nth-of-type(${n})`)));
    const top = (above.y + above.height + whitelist.y) / 2;
    const bottom = (sync.y + sync.height + below.y) / 2;
    const crop = { x: body.x, y: top, width: body.width, height: bottom - top };
    await settings.shot(path.join(work, 'settings.png'), crop);
    const pageBg = await settings.evaluate(`getComputedStyle(document.body).backgroundColor`);
    await settings.close();

    // Popups keep their natural 380px width scaled by 1.31, as in earlier images.
    const popupCard = { width: 498, height: Math.round(498 / 380 * (await sizeOf(path.join(work, 'popup-light.png'))).height / 2), imageWidth: 498, inset: 0, bg: 'transparent' };
    // The settings page is scaled to fit 720px of height.
    const settingsScale = Math.min(0.84, 720 / crop.height);
    const settingsCard = { width: Math.round(crop.width * settingsScale), height: Math.round(crop.height * settingsScale), imageWidth: Math.round(crop.width * settingsScale), inset: 0, bg: pageBg };

    const jobs = [
      ['1-popup.png', 1280, 800, screenshot({ font, dark: false, text: text.popup, image: 'popup-light.png', card: popupCard })],
      ['2-settings.png', 1280, 800, screenshot({ font, dark: false, text: text.settings, image: 'settings.png', card: settingsCard })],
      ['3-dark.png', 1280, 800, screenshot({ font, dark: true, text: text.dark, image: 'popup-dark.png', card: popupCard })],
      ['promo-marquee-1400x560.png', 1400, 560, marquee({ font, text: text.marquee, image: 'popup-light.png' })],
      ['promo-small-440x280.png', 440, 280, small({ font, text: text.small })],
    ];
    for (const [name, width, height, html] of jobs) {
      const htmlFile = path.join(work, name.replace('.png', '.html'));
      fs.writeFileSync(htmlFile, html);
      await chrome.render(htmlFile, path.join(out, name), width, height);
      console.log(`Wrote ${path.relative(ROOT, path.join(out, name))}`);
    }
  } finally {
    await chrome.quit();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// Width and height of a PNG, from its header.
async function sizeOf(file) {
  const b = fs.readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

(async () => {
  const locales = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TEXT);
  for (const locale of locales) {
    if (!TEXT[locale]) throw new Error(`No captions for ${locale}. Known: ${Object.keys(TEXT).join(', ')}`);
    await makeLocale(locale);
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
