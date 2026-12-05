'use strict';

const { api, t, IS_FIREFOX, COOKIE_PERMISSIONS } = Sweep;

// Switches take effect as soon as they are flipped. Only the whitelist, which
// is typed, waits for the Save button.
const SWITCH_KEYS = ['autoClean', 'updateCheck', 'useWhitelist'];

const els = {
  whitelist: document.getElementById('whitelist'),
  hint: document.getElementById('whitelistHint'),
  suggest: document.getElementById('suggest'),
  status: document.getElementById('status'),
  save: document.getElementById('save'),
  sync: document.getElementById('syncEnabled'),
  syncStatus: document.getElementById('syncStatus'),
  backupStatus: document.getElementById('backupStatus'),
  backupFile: document.getElementById('backupFile'),
};

// True while the whitelist box holds edits that have not been saved.
let whitelistDirty = false;

function setStatus(text, isError = false) {
  els.status.textContent = text;
  els.status.classList.toggle('error', isError);
}

function setLine(node, text, isError = false) {
  node.textContent = text;
  node.classList.toggle('error', isError);
}

// Firefox: settings synced or imported from elsewhere can bring a whitelist,
// but not the cookie permission it needs. Saving the list asks for it.
async function checkCookiePermission() {
  if (!IS_FIREFOX) return;
  const settings = await Sweep.loadSettings();
  if (!settings.useWhitelist || !settings.whitelist.length) return;
  if (!(await api.permissions.contains(COOKIE_PERMISSIONS))) setStatus(t('needCookiePermission'), true);
}

// ---- Sync ----

function renderSync(enabled, state) {
  els.sync.checked = enabled === true;
  if (enabled !== true) {
    setLine(els.syncStatus, '');
  } else if (!state) {
    setLine(els.syncStatus, t('syncWaiting'));
  } else if (state.ok) {
    const when = new Date(state.at).toLocaleString(api.i18n.getUILanguage(), { dateStyle: 'medium', timeStyle: 'short' });
    setLine(els.syncStatus, t('syncDone', [when]));
  } else {
    setLine(els.syncStatus, state.tooLarge ? t('syncTooLarge') : t('syncFailed', [state.error || '']), true);
  }
}

async function refreshSync() {
  const { syncEnabled, syncState } = await api.storage.local.get(['syncEnabled', 'syncState']);
  renderSync(syncEnabled, syncState);
}

// The background script does the copying when it sees the switch change.
async function saveSync(checked) {
  try {
    // A fresh state, so the line says "waiting" until the background answers.
    await api.storage.local.remove('syncState');
    await api.storage.local.set({ syncEnabled: checked });
  } catch (error) {
    setLine(els.syncStatus, error?.message || String(error), true);
  }
}

// ---- Backup file ----

async function exportBackup() {
  try {
    const text = SweepSync.backupText(await Sweep.loadSettings());
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `sweep-settings-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setLine(els.backupStatus, t('backupExported'));
  } catch (error) {
    setLine(els.backupStatus, error?.message || String(error), true);
  }
}

async function importBackup() {
  const file = els.backupFile.files[0];
  els.backupFile.value = '';
  if (!file) return;
  let settings;
  try {
    settings = SweepSync.parseBackup(await file.text());
  } catch {
    setLine(els.backupStatus, t('backupInvalid'), true);
    return;
  }
  try {
    // The whitelist box shows the imported list, even over unsaved typing.
    whitelistDirty = false;
    await Sweep.saveSettings(settings);
    setLine(els.backupStatus, t('backupImported'));
    await checkCookiePermission();
  } catch (error) {
    setLine(els.backupStatus, error?.message || String(error), true);
  }
}

async function saveSwitch(key, checked) {
  try {
    await Sweep.saveSettings({ [key]: checked });
    setStatus(t('statusSaved'));
  } catch (error) {
    setStatus(error?.message || String(error), true);
  }
}

async function saveWhitelist() {
  // parseWhitelist is synchronous on purpose: Firefox only allows
  // permissions.request() while the click is still being handled.
  const { domains, invalid } = Sweep.parseWhitelist(els.whitelist.value);
  if (invalid.length) {
    setStatus(`${t('errInvalid')} ${invalid.join(', ')}`, true);
    return;
  }

  try {
    let granted = true;
    if (IS_FIREFOX) {
      if (domains.length) {
        granted = await api.permissions.request(COOKIE_PERMISSIONS);
      } else {
        await api.permissions.remove(COOKIE_PERMISSIONS);
      }
    }
    // Saving a list turns it on; saving an empty one turns it off.
    await Sweep.saveSettings({ whitelist: domains, useWhitelist: domains.length > 0 });
    whitelistDirty = false;
    els.whitelist.value = domains.join('\n');
    renderSuggest();
    setStatus(t(granted ? 'statusSaved' : 'errCookiePermission'), !granted);
  } catch (error) {
    setStatus(error?.message || String(error), true);
  }
}

// ---- Suggested whitelist entries ----
// One button per web app in Sweep.SUGGESTED_SITES. A click adds its host to the
// box and saves the list; the button stays lit while the host is listed.
const suggestButtons = Sweep.SUGGESTED_SITES.map(({ name, host }) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.host = host;
  button.title = host;
  button.addEventListener('click', () => {
    const { domains } = Sweep.parseWhitelist(els.whitelist.value);
    if (domains.includes(host)) return;
    els.whitelist.value = [els.whitelist.value.trim(), host].filter(Boolean).join('\n');
    saveWhitelist();
  });
  button.dataset.name = name;
  els.suggest.append(button);
  return button;
});
els.suggest.hidden = suggestButtons.length === 0;

function renderSuggest() {
  const { domains } = Sweep.parseWhitelist(els.whitelist.value);
  for (const button of suggestButtons) {
    const listed = domains.includes(button.dataset.host);
    button.textContent = `${listed ? '✓' : '+'} ${button.dataset.name}`;
    button.disabled = listed;
  }
}

for (const node of document.querySelectorAll('[data-i18n]')) {
  node.textContent = t(node.dataset.i18n);
}
els.hint.textContent = t(IS_FIREFOX ? 'whitelistHintFirefox' : 'whitelistHintChromium');
// The update check names who it contacts, which depends on the browser.
SweepUpdate.detect().then((browser) => {
  const noteKey = { chrome: 'updateNoteChrome', brave: 'updateNoteBrave', firefox: 'updateNoteFirefox' }[browser.id] || 'updateNoteUnsupported';
  document.getElementById('updateCheckNote').textContent = t(noteKey);
  document.getElementById('updateCheck').disabled = !browser.id;
}, () => {});
document.documentElement.lang = api.i18n.getUILanguage();
document.title = `${t('extName')} · ${t('optTitle')}`;

for (const key of SWITCH_KEYS) {
  const box = document.getElementById(key);
  box.addEventListener('change', () => saveSwitch(key, box.checked));
}
els.whitelist.addEventListener('input', () => { whitelistDirty = true; renderSuggest(); });
els.save.addEventListener('click', saveWhitelist);
els.sync.addEventListener('change', () => saveSync(els.sync.checked));
document.getElementById('syncEnabledNote').textContent = t(IS_FIREFOX ? 'syncNoteFirefox' : 'syncNoteChromium');
document.getElementById('exportBackup').addEventListener('click', exportBackup);
document.getElementById('importBackup').addEventListener('click', () => els.backupFile.click());
els.backupFile.addEventListener('change', importBackup);

// Follow changes made elsewhere (the popup's buttons, another settings tab).
api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const key of SWITCH_KEYS) {
    if (changes[key]) document.getElementById(key).checked = changes[key].newValue === true;
  }
  if (changes.whitelist && !whitelistDirty) {
    els.whitelist.value = (changes.whitelist.newValue || []).join('\n');
    renderSuggest();
  }
  if (changes.whitelist || changes.useWhitelist) checkCookiePermission();
  if (changes.syncEnabled || changes.syncState) refreshSync();
});

refreshSync();

// If the background script is from an older build, this reloads the extension.
Sweep.ensureFresh();

Sweep.loadSettings().then(
  (settings) => {
    for (const key of SWITCH_KEYS) document.getElementById(key).checked = settings[key];
    els.whitelist.value = settings.whitelist.join('\n');
    renderSuggest();
    checkCookiePermission();
  },
  (error) => setStatus(error?.message || String(error), true),
);
