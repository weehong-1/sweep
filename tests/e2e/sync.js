'use strict';

// End-to-end checks for settings sync and backup files, run after the main
// scenario. The throwaway profile is not signed in to any account, so the
// browser keeps storage.sync on this computer; "another computer" is played by
// writing to storage.sync directly, the way the browser does when sync data
// arrives.
const { sleep } = require('./site');

const API = '(globalThis.browser ?? chrome)';

// Waits until `expression` (run in the page) is truthy, for up to `ms`.
async function until(page, expression, ms = 8000) {
  for (let waited = 0; waited < ms; waited += 250) {
    if (await page.eval(expression).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
}

const READ = `(async () => {
  const local = await ${API}.storage.local.get();
  const remote = SweepSync.decode(await ${API}.storage.sync.get(null));
  return {
    local,
    remote: remote && remote.settings,
    syncSwitch: document.getElementById('syncEnabled').checked,
    syncStatus: document.getElementById('syncStatus').textContent,
    syncError: document.getElementById('syncStatus').classList.contains('error'),
    backupStatus: document.getElementById('backupStatus').textContent,
    backupError: document.getElementById('backupStatus').classList.contains('error'),
    whitelistBox: document.getElementById('whitelist').value,
  };
})()`;

// Puts a file into the hidden file input, as choosing it in the dialog would.
const loadFile = (text) => `(() => {
  const input = document.getElementById('backupFile');
  const transfer = new DataTransfer();
  transfer.items.add(new File([${JSON.stringify(text)}], 'backup.json', { type: 'application/json' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
  return true;
})()`;

module.exports = async function syncScenario(d, check) {
  const page = await d.openExt('options.html');
  let view = await page.eval(READ);
  check('sync: off until switched on, and nothing is in the browser sync', !view.syncSwitch && view.local.syncEnabled === undefined && !view.remote, JSON.stringify({ switch: view.syncSwitch, remote: view.remote }));

  // Switching on with nothing synced yet: this computer's settings are the first copy.
  await page.click('#syncEnabled');
  const pushed = await until(page, `${API}.storage.local.get('syncState').then((s) => s.syncState?.ok === true)`);
  view = await page.eval(READ);
  check('sync: switching on copies the settings to the browser sync', pushed && view.local.syncEnabled === true && JSON.stringify(view.remote?.whitelist) === JSON.stringify(view.local.whitelist ?? []), JSON.stringify({ remote: view.remote, whitelist: view.local.whitelist }));
  check('sync: the card says when it last synced', view.syncStatus.length > 0 && !view.syncError && !/syncDone|\$1/.test(view.syncStatus), view.syncStatus);

  // A change here is copied up.
  const autoClean = view.local.autoClean === true;
  await page.click('#autoClean');
  const copied = await until(page, `(async () => SweepSync.decode(await ${API}.storage.sync.get(null))?.settings.autoClean === ${!autoClean})()`);
  check('sync: a change on this computer is copied to the browser sync', copied);

  // A change from "another computer" arrives.
  await page.eval(`(async () => {
    const remote = SweepSync.decode(await ${API}.storage.sync.get(null)).settings;
    const { items } = SweepSync.encode({ ...remote, range: 'week', whitelist: ['remote.test'], useWhitelist: true });
    await ${API}.storage.sync.set(items);
    return true;
  })()`);
  const arrived = await until(page, `${API}.storage.local.get(['whitelist', 'range']).then((s) => s.range === 'week' && s.whitelist?.join() === 'remote.test')`);
  view = await page.eval(READ);
  check('sync: a change from another computer reaches this one and the settings page', arrived && view.whitelistBox === 'remote.test', JSON.stringify({ whitelist: view.local.whitelist, range: view.local.range, box: view.whitelistBox }));

  // Export: catch the file instead of letting it download.
  await page.eval(`(() => {
    window.__exported = null;
    const make = URL.createObjectURL;
    URL.createObjectURL = (blob) => { blob.text().then((text) => { window.__exported = text; }); return make(blob); };
    HTMLAnchorElement.prototype.click = function () { window.__download = this.download; };
    return true;
  })()`);
  await page.click('#exportBackup');
  await until(page, `window.__exported !== null`, 3000);
  const exported = await page.eval(`({ text: window.__exported, name: window.__download })`);
  let file = null;
  try { file = JSON.parse(exported.text); } catch { /* checked below */ }
  check('backup: saving writes a dated Sweep settings file with the whitelist', file?.app === 'sweep' && file.settings.whitelist?.join() === 'remote.test' && /^sweep-settings-\d{4}-\d{2}-\d{2}\.json$/.test(exported.name || ''), JSON.stringify(exported).slice(0, 300));
  check('backup: the file holds no device-only data', file && !('cleanedAt' in file.settings) && !('syncEnabled' in file.settings), file && Object.keys(file.settings).join());

  // Import a changed copy of it.
  if (file) {
    file.settings.range = 'day';
    file.settings.whitelist = ['imported.test'];
    await page.eval(loadFile(JSON.stringify(file)));
    const imported = await until(page, `${API}.storage.local.get(['whitelist', 'range']).then((s) => s.range === 'day' && s.whitelist?.join() === 'imported.test')`);
    view = await page.eval(READ);
    check('backup: loading a file restores its settings', imported && view.whitelistBox === 'imported.test' && !view.backupError, JSON.stringify({ whitelist: view.local.whitelist, status: view.backupStatus }));
    const resynced = await until(page, `(async () => SweepSync.decode(await ${API}.storage.sync.get(null))?.settings.whitelist.join() === 'imported.test')()`);
    check('sync: settings loaded from a file are synced too', resynced);
  }

  await page.eval(loadFile('{"hello": "world"}'));
  await until(page, `document.getElementById('backupStatus').classList.contains('error')`, 3000);
  view = await page.eval(READ);
  check('backup: a file that is not a Sweep backup is refused and changes nothing', view.backupError && view.local.whitelist?.join() === 'imported.test', view.backupStatus);

  // Switched off: changes here stay here.
  await page.click('#syncEnabled');
  await sleep(500);
  await page.eval(`${API}.storage.local.set({ range: 'month' }).then(() => true)`);
  await sleep(2500);
  view = await page.eval(READ);
  check('sync: once switched off, changes are no longer copied', !view.syncSwitch && view.remote?.range === 'day' && view.syncStatus === '', JSON.stringify({ remote: view.remote?.range, status: view.syncStatus }));

  // A new install (after a format) has never been asked about sync. When its
  // browser brings synced settings, sync turns itself back on and restores them.
  await page.eval(`${API}.storage.local.remove(['syncEnabled', 'syncState']).then(() => true)`);
  await page.eval(`(async () => {
    const remote = SweepSync.decode(await ${API}.storage.sync.get(null)).settings;
    await ${API}.storage.sync.set(SweepSync.encode({ ...remote, range: 'hour' }).items);
    return true;
  })()`);
  const restored = await until(page, `${API}.storage.local.get(['syncEnabled', 'range']).then((s) => s.syncEnabled === true && s.range === 'hour')`);
  view = await page.eval(READ);
  check('sync: a new install that finds synced settings switches sync on and restores them', restored && view.syncSwitch, JSON.stringify({ enabled: view.local.syncEnabled, range: view.local.range }));

  await page.close();
};
