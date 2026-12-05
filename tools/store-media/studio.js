'use strict';

// Puts the promo video together in a browser page: the recorded popup frames on
// the right, scene captions on the left, a drawn mouse pointer, an end card, and
// the music from music.js, recorded in real time with MediaRecorder.
// Exposes `SweepStudio`. Frames arrive as data: URLs so the canvas stays
// origin-clean and can be recorded.
(() => {
  const W = 1280;
  const H = 720;
  const FPS = 30;
  const TEAL = '#0f766e';
  const FONT = `'Segoe UI', system-ui, sans-serif`;
  const frames = []; // { t, url, image? }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  document.body.style.margin = '0';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');

  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const clamp = (x) => Math.max(0, Math.min(1, x));

  function logo(x, y, size, tile, broom) {
    const s = size / 100;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = tile;
    ctx.beginPath();
    ctx.roundRect(0, 0, 100, 100, 22);
    ctx.fill();
    ctx.strokeStyle = broom;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(74, 18);
    ctx.lineTo(50, 50);
    ctx.stroke();
    ctx.fillStyle = broom;
    ctx.beginPath();
    ctx.moveTo(36, 40); ctx.lineTo(62, 60); ctx.lineTo(46, 86); ctx.lineTo(14, 62);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function wrap(text, maxWidth) {
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
    return lines;
  }

  // The newest frame at time t, decoding a few ahead so playback never waits.
  function frameAt(t) {
    let i = frames.length - 1;
    while (i > 0 && frames[i].t > t) i--;
    for (let j = i; j < Math.min(frames.length, i + 6); j++) {
      if (!frames[j].image) {
        const image = new Image();
        image.src = frames[j].url;
        frames[j].image = image;
        image.decode().catch(() => {});
      }
    }
    for (let j = 0; j < i - 8; j++) frames[j].image = null; // let old ones go
    let k = i;
    while (k > 0 && !(frames[k].image && frames[k].image.complete)) k--;
    return frames[k]?.image;
  }

  function draw(t, plan) {
    const { scenes, moves, clicks, heights, duration, popup } = plan;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f6f5f1');
    bg.addColorStop(0.55, '#eef1ec');
    bg.addColorStop(1, '#e1eee8');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Captions, cross-fading between scenes.
    const index = scenes.reduce((found, scene, i) => (scene.t <= t ? i : found), 0);
    const scene = scenes[index];
    const sceneEnd = scenes[index + 1]?.t ?? duration;
    const fadeOut = index === scenes.length - 1 ? 1 : clamp((sceneEnd - t) / 0.3);
    const alpha = Math.min(clamp((t - scene.t) / 0.45), fadeOut);
    const rise = (1 - ease(clamp((t - scene.t) / 0.45))) * 14;
    const left = 96;
    logo(left, 214, 32, TEAL, '#fff');
    ctx.fillStyle = '#1b1d1f';
    ctx.font = `600 22px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText('Sweep', left + 46, 231);
    ctx.globalAlpha = alpha;
    ctx.font = `700 44px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    const lines = wrap(scene.title, 520);
    lines.forEach((line, i) => ctx.fillText(line, left, 318 + rise + i * 54));
    ctx.font = `400 21px ${FONT}`;
    ctx.fillStyle = '#4b5258';
    ctx.fillText(scene.sub, left, 318 + rise + lines.length * 54 + 6);
    ctx.globalAlpha = 1;

    // Progress: one dash per scene.
    scenes.forEach((_, i) => {
      ctx.fillStyle = i === index ? TEAL : '#cdd6d1';
      ctx.beginPath();
      ctx.roundRect(left + i * 38, 566, i === index ? 30 : 22, 5, 2.5);
      ctx.fill();
    });

    // The popup, in a card whose height follows the page.
    const h = (() => {
      let i = heights.length - 1;
      while (i > 0 && heights[i].t > t) i--;
      const now = heights[i];
      const before = heights[i - 1];
      if (!before) return now.h;
      return before.h + (now.h - before.h) * ease(clamp((t - now.t) / 0.2));
    })();
    const scale = popup.scale;
    const x = popup.x;
    const cardH = h * scale;
    const y = (H - cardH) / 2;
    const image = frameAt(t);
    ctx.save();
    ctx.shadowColor = 'rgba(24,48,42,.2)';
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = '#f4f3ee';
    ctx.beginPath();
    ctx.roundRect(x, y, 380 * scale, cardH, 18);
    ctx.fill();
    ctx.restore();
    if (image) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, 380 * scale, cardH, 18);
      ctx.clip();
      const dsf = image.naturalWidth / 380;
      ctx.drawImage(image, 0, 0, image.naturalWidth, Math.min(image.naturalHeight, h * dsf), x, y, 380 * scale, Math.min(image.naturalHeight / dsf, h) * scale);
      ctx.restore();
    }

    // The pointer and a ring where it clicks.
    let pos = plan.start;
    for (const m of moves) {
      if (m.t0 > t) break;
      const p = ease(clamp((t - m.t0) / m.dur));
      pos = { x: m.from.x + (m.to.x - m.from.x) * p, y: m.from.y + (m.to.y - m.from.y) * p };
    }
    const px = x + pos.x * scale;
    const py = y + pos.y * scale;
    for (const c of clicks) {
      const age = t - c.t;
      if (age < 0 || age > 0.5) continue;
      ctx.strokeStyle = `rgba(15,118,110,${0.45 * (1 - age / 0.5)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px, py, 8 + age * 44, 0, Math.PI * 2);
      ctx.stroke();
    }
    const pressed = clicks.some((c) => t >= c.t && t - c.t < 0.12);
    const pointerAlpha = Math.min(clamp((t - 0.3) / 0.4), clamp((plan.endCard - t) / 0.3));
    if (pointerAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = pointerAlpha;
      ctx.translate(px, py);
      ctx.scale(pressed ? 1.05 : 1.2, pressed ? 1.05 : 1.2);
      ctx.shadowColor = 'rgba(0,0,0,.3)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, 17); ctx.lineTo(4.4, 13); ctx.lineTo(7.4, 19.6);
      ctx.lineTo(10.2, 18.4); ctx.lineTo(7.4, 12); ctx.lineTo(12.6, 12); ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#1b1d1f';
      ctx.lineWidth = 1.3;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // End card.
    const end = clamp((t - plan.endCard) / 0.6);
    if (end > 0) {
      ctx.globalAlpha = ease(end);
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#12796f');
      g.addColorStop(1, '#0b5952');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      logo(W / 2 - 52, 196, 104, '#fff', TEAL);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = `700 64px ${FONT}`;
      ctx.fillText('Sweep', W / 2, 392);
      ctx.font = `400 26px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.fillText(plan.tagline, W / 2, 446);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
  }

  let result = null;

  async function record(plan) {
    const music = await SweepMusic.render(plan.duration);
    const wavBlob = SweepMusic.wav(music);

    const audio = new AudioContext({ sampleRate: music.sampleRate });
    const destination = audio.createMediaStreamDestination();
    const source = audio.createBufferSource();
    source.buffer = music;
    source.connect(destination);

    const stream = new MediaStream([...canvas.captureStream(FPS).getVideoTracks(), ...destination.stream.getAudioTracks()]);
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
    const chunks = [];
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));

    // Let the first frames decode before the clock starts.
    frameAt(0);
    await new Promise((resolve) => setTimeout(resolve, 500));
    draw(0, plan);
    // Without an audio device (headless) resume() may never settle; don't wait on it.
    await Promise.race([audio.resume(), new Promise((resolve) => setTimeout(resolve, 1000))]);
    if (audio.state !== 'running') throw new Error(`The audio context is ${audio.state}; the music cannot be recorded.`);
    recorder.start(1000);
    source.start();
    const startAt = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        const t = (performance.now() - startAt) / 1000;
        draw(Math.max(0, t), plan);
        if (t >= plan.duration) resolve(); else setTimeout(tick, 1000 / (FPS * 2));
      };
      tick();
    });
    recorder.stop();
    await stopped;
    await audio.close();

    const toBase64 = (blob) => new Promise((resolve) => {
      const reader = new FileReader();
      // The type can hold commas itself (codecs=avc1...,mp4a...).
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(';base64,') + 8));
      reader.readAsDataURL(blob);
    });
    const video = new Blob(chunks, { type: mimeType });
    result = { video: await toBase64(video), wav: await toBase64(wavBlob) };
    return { mimeType, videoBytes: video.size, wavBytes: wavBlob.size };
  }

  globalThis.SweepStudio = {
    addFrames(list) { frames.push(...list); return frames.length; },
    record,
    // Pieces of the finished files, so no one message is too large.
    piece(name, start, length) { return result[name].slice(start, start + length); },
    length(name) { return result[name].length; },
  };
})();
