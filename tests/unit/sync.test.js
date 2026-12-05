'use strict';

// Unit tests for the pure parts of src/sync.js: cleaning settings that come
// from elsewhere, cutting them into sync items and putting them back together,
// and reading backup files. Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert/strict');

require('../../src/sync.js');
const { sanitize, encode, decode, backupText, parseBackup, TooLargeError } = globalThis.SweepSync;

const SETTINGS = {
  range: 'day',
  types: { history: true, cookies: false },
  autoClean: true,
  updateCheck: false,
  whitelist: ['keep.test', 'app.keep.test'],
  useWhitelist: true,
  keep: { history: ['news.test'], cookies: [] },
};

test('sanitize keeps known settings in a fixed order', () => {
  const shuffled = Object.fromEntries(Object.entries(SETTINGS).reverse());
  assert.equal(JSON.stringify(sanitize(shuffled)), JSON.stringify(SETTINGS));
});

test('sanitize drops what Sweep does not know or cannot use', () => {
  const out = sanitize({
    range: 'decade',
    types: { history: 'yes', cookies: true, 'bad key': true },
    autoClean: 1,
    whitelist: ['ok.test', 'not a host', 42, 'ok.test', 'nodot'],
    keep: { history: 'news.test', downloads: ['dl.test'] },
    cleanedAt: { history: 1 },
    keepWhatsApp: true,
    syncEnabled: true,
  });
  assert.deepEqual(out, {
    types: { cookies: true },
    whitelist: ['ok.test'],
    keep: { downloads: ['dl.test'] },
  });
  assert.deepEqual(sanitize(null), {});
  assert.deepEqual(sanitize('text'), {});
});

test('encode and decode round-trip the settings', () => {
  const { items, text } = encode(SETTINGS);
  const back = decode(items);
  assert.equal(back.text, text);
  assert.deepEqual(back.settings, SETTINGS);
});

test('long keep lists are cut into items under the 8 KB sync limit', () => {
  const keep = { history: Array.from({ length: 1500 }, (_, i) => `site${i}.example.test`) };
  const { items } = encode({ keep });
  const size = (key) => new TextEncoder().encode(key + JSON.stringify(items[key])).length;
  assert.ok(Object.keys(items).length > 3, 'expected several chunks');
  for (const key of Object.keys(items)) assert.ok(size(key) <= 8192, `${key} is ${size(key)} bytes`);
  assert.deepEqual(decode(items).settings.keep, keep);
});

test('settings over the total sync quota are refused', () => {
  const whitelist = Array.from({ length: 6000 }, (_, i) => `a-rather-long-site-name-${i}.example.test`);
  assert.throws(() => encode({ whitelist }), TooLargeError);
});

test('a mix of chunks from two saves is not read', () => {
  const keepA = { history: Array.from({ length: 1500 }, (_, i) => `a${i}.example.test`) };
  const keepB = { history: Array.from({ length: 1500 }, (_, i) => `b${i}.example.test`) };
  const a = encode({ keep: keepA }).items;
  const b = encode({ keep: keepB }).items;
  // The new meta and first chunk have arrived; the rest are still the old ones.
  const mixed = { ...a, settingsMeta: b.settingsMeta, 'settings.0': b['settings.0'] };
  assert.equal(decode(mixed), null);
  assert.equal(decode({ ...b, 'settings.1': undefined }), null);
  assert.equal(decode({}), null);
  assert.equal(decode(undefined), null);
});

test('a backup file loads back the same settings', () => {
  const text = backupText(SETTINGS, new Date('2026-12-05T00:00:00Z'));
  const data = JSON.parse(text);
  assert.equal(data.app, 'sweep');
  assert.equal(data.exportedAt, '2026-12-05T00:00:00.000Z');
  assert.deepEqual(parseBackup(text), SETTINGS);
});

test('a backup file leaves out what belongs to this device only', () => {
  const data = JSON.parse(backupText({ ...SETTINGS, cleanedAt: { history: 1 }, syncEnabled: true }));
  assert.deepEqual(Object.keys(data.settings), Object.keys(SETTINGS));
});

test('files that are not Sweep backups are refused', () => {
  assert.throws(() => parseBackup('not json'));
  assert.throws(() => parseBackup('{"app":"other","format":1,"settings":{"range":"day"}}'));
  assert.throws(() => parseBackup('{"app":"sweep","format":2,"settings":{"range":"day"}}'));
  assert.throws(() => parseBackup('{"app":"sweep","format":1,"settings":{"nothing":"useful"}}'));
});
