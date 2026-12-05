'use strict';

// Drives Chrome for the store-media tools: loads dist\chromium into a throwaway
// profile (through the end-to-end test launcher), puts Sweep into a realistic
// state, captures its pages, and renders HTML layouts to PNG.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { BROWSERS } = require('../../tests/e2e/browsers');
const { sleep } = require('../../tests/e2e/site');

const PORT = 9351; // the launcher's debugging port

// A DevTools session on one page target.
async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('DevTools connection failed.')); });
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method) listeners.get(m.method)?.(m.params);
    const p = m.id && pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  // `on` listens for one protocol event, such as Page.screencastFrame.
  return { send, evaluate, on: (method, fn) => listeners.set(method, fn), close: () => ws.close() };
}

const targets = async () => (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();

// Starts Chrome in the given UI language with Sweep loaded. The test sites are
// visited so cookies and site storage have something to clear; `settings` goes
// into Sweep's storage, and `history` (host -> number of pages) replaces the
// browsing history, added directly so nothing goes to the network.
async function start(locale, { settings = {}, history = null, headless = false } = {}) {
  const exe = BROWSERS.chrome.exe();
  if (!exe) throw new Error('Google Chrome was not found.');
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-media-'));
  // Pages may start audio without a click (the video's music).
  const args = [`--lang=${locale.replace('_', '-')}`, '--autoplay-policy=no-user-gesture-required'];
  if (headless) args.push('--headless=new', '--window-size=1400,1000');
  const browser = await BROWSERS.chrome.launch({ exe, extDir: BROWSERS.chrome.extDir, profileDir, args });

  for (const host of ['keep.test', 'tracker.test']) {
    const page = await browser.openSite(host, '/?seed');
    await page.close();
  }
  const setup = await browser.openExt('options.html');
  await setup.eval(`chrome.storage.local.set(${JSON.stringify(settings)})`);
  if (history) {
    const urls = Object.entries(history).flatMap(([host, pages]) => Array.from({ length: pages }, (_, i) => `https://${host}/${i ? 'page' + i : ''}`));
    await setup.eval(`chrome.history.deleteAll().then(() => Promise.all(${JSON.stringify(urls)}.map((url) => chrome.history.addUrl({ url }))))`);
  }
  await setup.close();

  // Opens an extension page at a given width and colour scheme, at 2x.
  async function openPage(file, { width, height = 1400, dark = false }) {
    const page = await browser.openExt(file);
    const target = (await targets()).filter((t) => t.url.endsWith('/' + file)).pop();
    const s = await attach(target);
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    await s.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
    await sleep(600);
    return {
      ...s,
      // The element's box in CSS pixels.
      box: (selector) => s.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`),
      async shot(file, clip) {
        const { data } = await s.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 }, captureBeyondViewport: true });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async close() { s.close(); await page.close(); },
    };
  }

  // Renders an HTML file at its exact size (1x) and saves it as PNG.
  async function render(htmlFile, pngFile, width, height) {
    const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const s = await attach(created);
    await s.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await s.send('Page.enable');
    await s.send('Page.navigate', { url: 'file:///' + path.resolve(htmlFile).replace(/\\/g, '/') });
    for (let i = 0; i < 50; i++) {
      await sleep(100);
      if (await s.evaluate(`document.readyState === 'complete' && [...document.images].every((i) => i.complete)`).catch(() => false)) break;
    }
    await s.evaluate('document.fonts.ready.then(() => true)');
    const { data } = await s.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
    fs.writeFileSync(pngFile, Buffer.from(data, 'base64'));
    s.close();
    await fetch(`http://127.0.0.1:${PORT}/json/close/${created.id}`).catch(() => {});
  }

  // A blank page of its own, for scripts that draw rather than load.
  async function blankPage() {
    const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const s = await attach(created);
    await s.send('Page.bringToFront');
    return { ...s, async close() { s.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${created.id}`).catch(() => {}); } };
  }

  async function quit() {
    await browser.quit();
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }

  return { browser, openPage, render, blankPage, quit };
}

// The Sweep icon as SVG (the same shapes as tools\make-icons.ps1), in any colours.
function logoSvg(tile, broom) {
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" rx="22" fill="${tile}"/>`
    + `<line x1="74" y1="18" x2="50" y2="50" stroke="${broom}" stroke-width="10" stroke-linecap="round"/>`
    + `<polygon points="36,40 62,60 46,86 14,62" fill="${broom}"/></svg>`;
}

module.exports = { start, logoSvg, sleep };
