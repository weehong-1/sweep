'use strict';

// Background music for the promo video, made from scratch with the Web Audio
// API: a light, upbeat loop in D major at 104 BPM (D - A - Bm - G), with a soft
// pad, a plucked arpeggio, bass, quiet drums and a bell melody, ending on D.
// Runs in a browser page. Exposes `SweepMusic`.
(() => {
  const BPM = 104;
  const BEAT = 60 / BPM;
  const BAR = 4 * BEAT;
  // Chord tones (MIDI) around middle C, and the bass root, for D, A, Bm, G.
  const CHORDS = [
    { tones: [62, 66, 69], bass: 38 },
    { tones: [61, 64, 69], bass: 45 },
    { tones: [62, 66, 71], bass: 47 },
    { tones: [62, 67, 71], bass: 43 },
  ];
  // One bar of melody for each chord: [beat, note].
  const MELODY = [
    [[0, 74], [0.75, 76], [1.5, 78], [2.5, 76]],
    [[0, 76], [0.75, 73], [1.5, 69], [2.5, 73]],
    [[0, 74], [0.75, 73], [1.5, 71], [2.5, 74]],
    [[0, 71], [0.75, 74], [1.5, 79], [2.5, 78]],
  ];
  const ARP = [0, 1, 2, 1, 0, 2, 1, 2];
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

  // Renders `seconds` of music (the last bar is a held D chord) to an AudioBuffer.
  async function render(seconds, sampleRate = 48000) {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    const bars = Math.max(2, Math.round((seconds - 0.6) / BAR));

    const master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
    master.gain.setValueAtTime(0, 0);
    master.gain.linearRampToValueAtTime(0.9, 0.5);
    master.gain.setValueAtTime(0.9, seconds - 1.6);
    master.gain.linearRampToValueAtTime(0, seconds);

    // A dotted-eighth echo for the plucks and bells.
    const echo = ctx.createDelay(1);
    echo.delayTime.value = BEAT * 0.75;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    echo.connect(feedback).connect(echo);
    echo.connect(wet).connect(master);

    const noise = ctx.createBuffer(1, sampleRate, sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const envelope = (gain, t, peak, attack, release) => {
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
    };
    const voice = (type, freq, t, peak, attack, release, { pan = 0, cutoff = 0, send = false } = {}) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      envelope(gain, t, peak, attack, release);
      let node = osc;
      if (cutoff) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        node = node.connect(filter);
      }
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      node.connect(gain).connect(panner).connect(master);
      if (send) panner.connect(echo);
      osc.start(t);
      osc.stop(t + attack + release + 0.05);
    };
    const hit = (t, { type, freq, q = 1, peak, release }) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      envelope(gain, t, peak, 0.002, release);
      src.connect(filter).connect(gain).connect(master);
      src.start(t);
      src.stop(t + release + 0.05);
    };
    const kick = (t, peak = 0.55) => {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      const gain = ctx.createGain();
      envelope(gain, t, peak, 0.003, 0.3);
      osc.connect(gain).connect(master);
      osc.start(t);
      osc.stop(t + 0.4);
    };

    for (let bar = 0; bar < bars; bar++) {
      const last = bar === bars - 1;
      const chord = CHORDS[last ? 0 : bar % 4];
      const t0 = bar * BAR;
      const hold = last ? seconds - t0 : BAR;

      // Pad: two slightly detuned saws per tone, filtered soft.
      for (const tone of chord.tones) {
        for (const detune of [-0.15, 0.15]) {
          voice('sawtooth', hz(tone + detune), t0, last ? 0.03 : 0.022, 0.35, hold + 0.4, { cutoff: 1100, pan: detune * 2 });
        }
      }
      if (last) {
        voice('sine', hz(chord.bass), t0, 0.2, 0.01, hold, { cutoff: 500 });
        voice('sine', hz(74), t0, 0.07, 0.004, 2.2, { send: true });
        voice('sine', hz(81), t0 + BEAT * 0.5, 0.05, 0.004, 2, { send: true, pan: 0.3 });
        kick(t0, 0.45);
        continue;
      }

      // Plucked arpeggio in eighths, quieter in the first bar.
      const notes = chord.tones.map((n) => n + 12);
      ARP.forEach((step, i) => {
        voice('triangle', hz(notes[step]), t0 + i * BEAT / 2, bar === 0 ? 0.05 : 0.08, 0.004, 0.34, { send: true, pan: i % 2 ? 0.25 : -0.25 });
      });
      if (bar >= 1) {
        voice('sine', hz(chord.bass), t0, 0.2, 0.01, BEAT * 1.6, { cutoff: 500 });
        voice('sine', hz(chord.bass), t0 + 2 * BEAT, 0.18, 0.01, BEAT * 1.6, { cutoff: 500 });
      }
      if (bar >= 2) {
        for (let beat = 0; beat < 4; beat++) {
          if (beat % 2 === 0) kick(t0 + beat * BEAT);
          hit(t0 + (beat + 0.5) * BEAT, { type: 'highpass', freq: 7500, peak: 0.05, release: 0.05 });
        }
      }
      if (bar >= 4) {
        for (const beat of [1, 3]) hit(t0 + beat * BEAT, { type: 'bandpass', freq: 1900, q: 0.8, peak: 0.09, release: 0.14 });
        for (const [beat, note] of MELODY[bar % 4]) {
          voice('sine', hz(note), t0 + beat * BEAT, 0.065, 0.004, 0.9, { send: true });
          voice('sine', hz(note + 12), t0 + beat * BEAT, 0.015, 0.004, 0.5, { send: true });
        }
      }
    }
    return ctx.startRendering();
  }

  // 16-bit PCM WAV of an AudioBuffer.
  function wav(buffer) {
    const channels = buffer.numberOfChannels;
    const frames = buffer.length;
    const out = new DataView(new ArrayBuffer(44 + frames * channels * 2));
    const text = (offset, s) => [...s].forEach((c, i) => out.setUint8(offset + i, c.charCodeAt(0)));
    text(0, 'RIFF'); out.setUint32(4, 36 + frames * channels * 2, true); text(8, 'WAVE');
    text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, channels, true);
    out.setUint32(24, buffer.sampleRate, true); out.setUint32(28, buffer.sampleRate * channels * 2, true);
    out.setUint16(32, channels * 2, true); out.setUint16(34, 16, true);
    text(36, 'data'); out.setUint32(40, frames * channels * 2, true);
    const data = [...Array(channels)].map((_, c) => buffer.getChannelData(c));
    let offset = 44;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < channels; c++) {
        out.setInt16(offset, Math.max(-1, Math.min(1, data[c][i])) * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([out.buffer], { type: 'audio/wav' });
  }

  globalThis.SweepMusic = { render, wav, BAR, BEAT };
})();
