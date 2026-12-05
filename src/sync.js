'use strict';

// Settings sync and backup files. Exposes a single global, `SweepSync`.
//
// Sync rides the browser's own sync (`storage.sync`): Chrome syncs it through
// the user's Google account, Firefox through their Mozilla account. Sweep
// itself sends nothing anywhere. If the user is not signed in to the browser,
// the browser keeps the data on this device only.
//
// `storage.local` stays the one place the extension reads settings from. When
// sync is switched on, the background script copies the settings to
// `storage.sync` after every change, and copies them back when another device
// changes them. Whoever writes last wins.
//
// The browser limits one sync item to 8 KB, and keep lists can be longer, so
// the settings are saved as one JSON text cut into chunks, with a checksum.
// A device that receives some chunks before the others ignores the mix until
// the checksum matches.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;

  // The settings that travel between devices. Not: what was cleaned when, the
  // cached update check, or whether sync is on (each device chooses that).
  // The old keepWhatsApp / keepTelegram switches are left out: loadSettings
  // moves them into the whitelist, which is synced.
  const KEYS = ['range', 'types', 'autoClean', 'updateCheck', 'whitelist', 'useWhitelist', 'keep'];
  const BOOLEANS = ['autoClean', 'updateCheck', 'useWhitelist'];
  const RANGES = ['hour', 'day', 'week', 'month', 'all'];

  const FORMAT = 1;
  const META = 'settingsMeta';
  const CHUNK = 'settings.';
  // storage.sync counts an item as its key plus its value as JSON, at most 8192
  // bytes, and 102400 bytes in all. Leave room for the meta item.
  const ITEM_LIMIT = 8000;
  const TOTAL_LIMIT = 96000;

  const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
  const hosts = (list) => (Array.isArray(list) ? [...new Set(list.filter((h) => typeof h === 'string' && HOST.test(h)))] : []);

  // Keeps only settings Sweep knows, in a fixed order, with the right shapes.
  // Used on everything that comes from outside this device: synced data and
  // backup files. Unknown or malformed values are dropped, not guessed at.
  function sanitize(input) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    for (const key of KEYS) {
      const value = input[key];
      if (value === undefined) continue;
      if (key === 'range') {
        if (RANGES.includes(value)) out.range = value;
      } else if (key === 'types' || key === 'keep') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const map = {};
        for (const [id, item] of Object.entries(value)) {
          if (!/^[A-Za-z]+$/.test(id)) continue;
          if (key === 'types' && typeof item === 'boolean') map[id] = item;
          if (key === 'keep' && Array.isArray(item)) map[id] = hosts(item);
        }
        out[key] = map;
      } else if (key === 'whitelist') {
        if (Array.isArray(value)) out.whitelist = hosts(value);
      } else if (BOOLEANS.includes(key) && typeof value === 'boolean') {
        out[key] = value;
      }
    }
    return out;
  }

  // FNV-1a, enough to notice chunks from two different saves.
  function checksum(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  const itemSize = (key, value) => new TextEncoder().encode(key + JSON.stringify(value)).length;

  class TooLargeError extends Error {}

  // { settings } -> { text, items }: the sync items that hold them.
  // Throws TooLargeError when they do not fit the browser's sync quota.
  function encode(settings) {
    const text = JSON.stringify(sanitize(settings));
    const items = {};
    let n = 0;
    let total = 0;
    for (let i = 0; i < text.length;) {
      const key = CHUNK + n;
      let size = Math.min(ITEM_LIMIT, text.length - i);
      // Quotes and backslashes grow when the chunk is written as JSON.
      while (itemSize(key, text.slice(i, i + size)) > ITEM_LIMIT) size = Math.floor(size * 0.9);
      items[key] = text.slice(i, i + size);
      total += itemSize(key, items[key]);
      i += size;
      n++;
    }
    items[META] = { format: FORMAT, chunks: n, length: text.length, checksum: checksum(text) };
    total += itemSize(META, items[META]);
    if (total > TOTAL_LIMIT) throw new TooLargeError(`${total} bytes`);
    return { text, items };
  }

  // Sync items -> { text, settings }, or null when there is nothing whole to read.
  function decode(items) {
    const meta = items?.[META];
    if (!meta || meta.format !== FORMAT || !Number.isInteger(meta.chunks)) return null;
    let text = '';
    for (let i = 0; i < meta.chunks; i++) {
      const chunk = items[CHUNK + i];
      if (typeof chunk !== 'string') return null;
      text += chunk;
    }
    if (text.length !== meta.length || checksum(text) !== meta.checksum) return null;
    try {
      const settings = sanitize(JSON.parse(text));
      return { text: JSON.stringify(settings), settings };
    } catch {
      return null;
    }
  }

  // ---- Backup files ----

  function backupText(stored, now = new Date()) {
    return JSON.stringify({ app: 'sweep', format: FORMAT, exportedAt: now.toISOString(), settings: sanitize(stored) }, null, 2) + '\n';
  }

  // Throws when the text is not a Sweep backup.
  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('not JSON');
    }
    if (data?.app !== 'sweep' || data.format !== FORMAT || !data.settings || typeof data.settings !== 'object') {
      throw new Error('not a Sweep backup');
    }
    const settings = sanitize(data.settings);
    if (Object.keys(settings).length === 0) throw new Error('no settings');
    return settings;
  }

  // ---- Talking to the browser (background script and settings page) ----

  // Every setting with its default filled in, so a value nobody changed on
  // this device is synced too and does not lose to an older change elsewhere.
  const readLocal = async () => sanitize(globalThis.Sweep ? await globalThis.Sweep.loadSettings() : await api.storage.local.get(KEYS));

  async function setState(state) {
    await api.storage.local.set({ syncState: { at: Date.now(), ...state } });
  }

  // Copies this device's settings to sync, unless sync already holds the same.
  async function push() {
    const { items, text } = encode(await readLocal());
    const current = await api.storage.sync.get(null);
    if (decode(current)?.text === text) return false;
    await api.storage.sync.set(items);
    const stale = Object.keys(current).filter((key) => key.startsWith(CHUNK) && !(key in items));
    if (stale.length) await api.storage.sync.remove(stale);
    return true;
  }

  // Copies settings from sync to this device. Resolves to false when sync holds none.
  async function pull() {
    const remote = decode(await api.storage.sync.get(null));
    if (!remote) return false;
    const local = await readLocal();
    const changed = {};
    for (const [key, value] of Object.entries(remote.settings)) {
      if (JSON.stringify(local[key]) !== JSON.stringify(value)) changed[key] = value;
    }
    if (Object.keys(changed).length) await api.storage.local.set(changed);
    return true;
  }

  // Runs a sync step and records how it went for the settings page.
  async function run(step) {
    try {
      await step();
      await setState({ ok: true });
    } catch (error) {
      await setState({ ok: false, tooLarge: error instanceof TooLargeError, error: error?.message || String(error) });
    }
  }

  // Called when sync is switched on: settings already synced from another
  // device win; if there are none, this device's settings are the first copy.
  function start() {
    return run(async () => {
      if (!(await pull())) await push();
    });
  }

  // The background script calls this once at load.
  function listen() {
    let timer = null;
    // Answered once per load: undefined until the user (or a synced device) decides.
    const enabled = () => api.storage.local.get('syncEnabled').then((s) => s.syncEnabled);

    api.storage.onChanged.addListener(async (changes, area) => {
      if (area === 'local') {
        if (changes.syncEnabled) {
          if (changes.syncEnabled.newValue === true) start();
          return;
        }
        if (!KEYS.some((key) => changes[key])) return;
        if ((await enabled()) !== true) return;
        // Quick switch flips make one write, well inside the browser's write limits.
        clearTimeout(timer);
        timer = setTimeout(() => run(push), 1000);
      } else if (area === 'sync') {
        const on = await enabled();
        if (on === true) {
          await run(pull);
        } else if (on === undefined && decode(await api.storage.sync.get(null))) {
          // A new install (after a reinstall or a new computer) whose browser
          // brought synced settings with it: sync was on before, so keep it on.
          await api.storage.local.set({ syncEnabled: true });
        }
      }
    });

    // Changes may have arrived while the browser was closed.
    (async () => {
      const on = await enabled();
      if (on === true) {
        await start();
      } else if (on === undefined && decode(await api.storage.sync.get(null))) {
        await api.storage.local.set({ syncEnabled: true });
      }
    })().catch(() => {});
  }

  globalThis.SweepSync = { KEYS, sanitize, encode, decode, checksum, backupText, parseBackup, TooLargeError, readLocal, push, pull, start, listen };
})();
