'use strict';

// Records the promo video, store\video\sweep-demo.mp4 (1280x720, about 28 s),
// and its music, store\video\sweep-music.wav. Run it through
// make-promo-video.ps1, which builds first. Needs Node 22+ and Google Chrome,
// which runs headless with a throwaway profile; nothing is downloaded.
//
// 1. The real popup is driven in Chrome (clicks, typing) while a screencast
//    records it. Its timeline follows the music: one scene every two bars.
// 2. A blank page composites those frames with captions and a pointer, renders
//    the music (tools\store-media\music.js) and records both with MediaRecorder.
const fs = require('node:fs');
const path = require('node:path');
const { start, sleep } = require('./store-media/chrome');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'store', 'video');
const BAR = 4 * 60 / 104; // must match music.js
const DURATION = 12 * BAR + 0.7;

const SCENES = [
  { bar: 0, title: 'Clear browsing data in one click', sub: 'Pick how far back to go' },
  { bar: 2, title: 'Choose what to clear', sub: 'A dot marks what has something to clear' },
  { bar: 4, title: 'Keep the sites that matter', sub: 'Switch a site on and it is never cleared' },
  { bar: 8, title: 'Clean automatically', sub: 'Finishes the job the next time the browser starts' },
  { bar: 10, title: 'One click, and it is done', sub: 'Nothing about you is sent anywhere' },
];
const TAGLINE = 'Clear browsing data in one click';
const END_CARD = DURATION - 1.7;

// What the pointer does, at seconds into the video. `move` glides to an
// element (or a point), `click` presses where the pointer is.
const SCRIPT = [
  [0.7, 'move', '#range label:has(input[value="all"])'],
  [1.7, 'click'],
  [5.0, 'move', '.tile[data-type="cookies"] .name'],
  [5.9, 'click'],
  [6.6, 'move', '.tile[data-type="localStorage"] .name'],
  [7.4, 'click'],
  [9.7, 'move', 'button[data-look="history"]'],
  [10.5, 'click'],
  [11.1, 'move', '#siteList li[data-host="github.com"] input'],
  [11.9, 'click'],
  [12.4, 'move', '#siteList li[data-host="web.whatsapp.com"] input'],
  [13.2, 'click'],
  [13.7, 'move', '#keepInput'],
  [14.4, 'click'],
  [14.7, 'type', 'goo'],
  [16.3, 'clear'],
  [16.5, 'move', '#keepFilter label:nth-child(2)'],
  [17.3, 'click'],
  [17.6, 'move', '#detailBack'],
  [18.2, 'click'],
  [19.4, 'move', '#quick button[data-key="autoClean"]'],
  [20.3, 'click'],
  [23.6, 'move', '#run'],
  [24.6, 'click'],
  [25.6, 'move', { x: 330, y: 470 }],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = await start('en', {
    headless: true,
    settings: { range: 'day', whitelist: ['github.com', 'google.com'], useWhitelist: true, autoClean: false },
    history: { 'www.google.com': 12, 'github.com': 9, 'mail.google.com': 6, 'www.youtube.com': 5, 'web.whatsapp.com': 4, 'stackoverflow.com': 3, 'www.wikipedia.org': 2 },
  });
  try {
    // 1. Drive the popup and record it.
    const popup = await chrome.openPage('popup.html', { width: 380, height: 720 });
    const frames = [];
    const moves = [];
    const clicks = [];
    const heights = [];
    let t0 = 0;
    const now = () => (Date.now() - t0) / 1000;
    popup.on('Page.screencastFrame', ({ data, sessionId }) => {
      frames.push({ t: now(), url: 'data:image/jpeg;base64,' + data });
      popup.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    const height = async () => heights.push({ t: now(), h: await popup.evaluate('document.body.getBoundingClientRect().height') });
    const centre = async (selector) => {
      const b = await popup.box(selector);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const mouse = (type, { x, y }) => popup.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });

    let pos = { x: 330, y: 560 };
    t0 = Date.now();
    await popup.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 760, maxHeight: 1440, everyNthFrame: 1 });
    await height();
    for (const [at, action, arg] of SCRIPT) {
      while (now() < at) await sleep(5);
      if (action === 'move') {
        const to = typeof arg === 'string' ? await centre(arg) : arg;
        const move = { t0: now(), dur: 0.7, from: pos, to };
        moves.push(move);
        // Real mouse moves along the same path, so hover styles show.
        for (let p = 0; p <= 1; p = Math.min(1, (now() - move.t0) / move.dur)) {
          const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
          await mouse('mouseMoved', { x: pos.x + (to.x - pos.x) * e, y: pos.y + (to.y - pos.y) * e });
          if (p === 1) break;
          await sleep(16);
        }
        pos = to;
      } else if (action === 'click') {
        clicks.push({ t: now() });
        await mouse('mousePressed', pos);
        await sleep(60);
        await mouse('mouseReleased', pos);
        await sleep(80);
        await height();
      } else if (action === 'type') {
        for (const ch of arg) {
          await popup.send('Input.insertText', { text: ch });
          await sleep(170);
        }
      } else if (action === 'clear') {
        await popup.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await popup.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await popup.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await popup.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      }
    }
    while (now() < DURATION) {
      await sleep(200);
      if (now() > 25 && now() < 28) await height();
    }
    await popup.send('Page.stopScreencast');
    await popup.close();
    if (!frames.length) throw new Error('The screencast recorded no frames.');
    console.log(`Recorded ${frames.length} frames of the popup.`);

    // 2. Composite and record with music.
    const studio = await chrome.blankPage();
    for (const file of ['music.js', 'studio.js']) {
      await studio.evaluate(fs.readFileSync(path.join(__dirname, 'store-media', file), 'utf8'));
    }
    for (let i = 0; i < frames.length; i += 25) {
      await studio.evaluate(`SweepStudio.addFrames(${JSON.stringify(frames.slice(i, i + 25))})`);
    }
    const plan = {
      duration: DURATION,
      endCard: END_CARD,
      tagline: TAGLINE,
      scenes: SCENES.map((s) => ({ t: s.bar * BAR, title: s.title, sub: s.sub })),
      moves, clicks, heights,
      start: { x: 330, y: 560 },
      popup: { x: 712, scale: 1.16 },
    };
    console.log('Recording the video in real time...');
    const info = await studio.evaluate(`SweepStudio.record(${JSON.stringify(plan)})`);
    const ext = info.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    const pull = async (name) => {
      const total = await studio.evaluate(`SweepStudio.length('${name}')`);
      let text = '';
      for (let i = 0; i < total; i += 4_000_000) text += await studio.evaluate(`SweepStudio.piece('${name}', ${i}, 4000000)`);
      return Buffer.from(text, 'base64');
    };
    const videoFile = path.join(OUT, `sweep-demo.${ext}`);
    fs.writeFileSync(videoFile, await pull('video'));
    fs.writeFileSync(path.join(OUT, 'sweep-music.wav'), await pull('wav'));
    await studio.close();
    console.log(`Wrote ${path.relative(ROOT, videoFile)} (${info.mimeType}, ${(info.videoBytes / 1e6).toFixed(1)} MB)`);
    console.log(`Wrote store\\video\\sweep-music.wav (${(info.wavBytes / 1e6).toFixed(1)} MB)`);
  } finally {
    await chrome.quit();
  }
})().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
