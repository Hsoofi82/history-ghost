'use strict';
// History Ghost popup: shows status and changes settings. All logic runs in the service worker.

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
let toastTimer = null;

function toast(text, kind = 'info') {
  const el = $('toast');
  el.textContent = text;
  el.className = `toast show ${kind === 'ok' ? 'ok' : kind === 'err' ? 'err' : 'info'}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

function send(command, payload = {}) {
  return new Promise((resolve, reject) => {
    HG.runtime.sendMessage({ command, ...payload }, (res) => {
      const err = HG.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!res || res.ok === false) return reject(new Error(res?.error || 'Request failed.'));
      resolve(res);
    });
  });
}

function formatDate(iso) {
  if (!iso) return 'never';
  return new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function render(state) {
  $('terms').textContent = fmt(state.counts.terms);
  $('domains').textContent = fmt(state.counts.builtInDomains + Math.max(0, state.counts.communityDomains));
  $('today').textContent = fmt(state.stats.todayRemoved);
  $('total').textContent = fmt(state.stats.totalRemoved);

  $('autoClean').checked = state.settings.autoClean;
  $('scanPageText').checked = state.settings.scanPageText;
  $('communityList').checked = state.settings.communityList;
  $('communityActions').classList.toggle('hidden', !state.settings.communityList);
  $('communityInfo').textContent = state.community
    ? `Community list: ${fmt(state.community.count)} domains, downloaded ${formatDate(state.community.fetchedAt)}`
    : (state.settings.communityList ? 'Community list: not downloaded yet' : 'Community list: off');

  $('sweep').disabled = state.isScanning;
  $('lastScan').textContent = state.lastScan
    ? `Last scan ${formatDate(state.lastScan.completedAt)}: ${fmt(state.lastScan.deleted)} removed of ${fmt(state.lastScan.matched)} matches.`
    : 'No full scan yet.';
}

async function load() {
  render((await send('getState')));
}

async function saveSetting(key, value) {
  try {
    await send('setSettings', { settings: { [key]: value } });
    await load();
  } catch (e) {
    toast(e.message, 'err');
    await load();
  }
}

$('autoClean').addEventListener('change', (e) => saveSetting('autoClean', e.target.checked));
$('scanPageText').addEventListener('change', (e) => saveSetting('scanPageText', e.target.checked));

$('communityList').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  e.target.disabled = true;
  try {
    await send('setSettings', { settings: { communityList: enabled } });
    if (enabled) {
      toast('Downloading community list…', 'info');
      const res = await send('refreshCommunity');
      toast(`Community list ready: ${fmt(res.count)} domains.`, 'ok');
    } else {
      toast('Community list removed from memory.', 'ok');
    }
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    e.target.disabled = false;
    await load();
  }
});

$('updateCommunity').addEventListener('click', async (e) => {
  e.target.disabled = true;
  toast('Updating community list…', 'info');
  try {
    const res = await send('refreshCommunity');
    toast(`Updated: ${fmt(res.count)} domains.`, 'ok');
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    e.target.disabled = false;
    await load();
  }
});

$('sweep').addEventListener('click', async (e) => {
  e.target.disabled = true;
  toast('Scanning your entire history…', 'info');
  try {
    const { result } = await send('sweepNow');
    toast(`Done: ${fmt(result.deleted)} removed (${fmt(result.matched)} matches).`, 'ok');
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    e.target.disabled = false;
    await load();
  }
});

$('exportBtn').addEventListener('click', async () => {
  try {
    const { database } = await send('exportDatabase');
    const blob = new Blob([JSON.stringify(database, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: 'history-ghost-words.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Word list exported.', 'ok');
  } catch (err) {
    toast(err.message, 'err');
  }
});

$('importBtn').addEventListener('click', () => $('importFile').click());

$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const database = JSON.parse(await file.text());
    const res = await send('importDatabase', { database });
    toast(`Imported: ${fmt(res.counts.terms)} words, ${fmt(res.counts.builtInDomains)} domains.`, 'ok');
    await load();
  } catch (err) {
    toast(err instanceof SyntaxError ? 'The file is not valid JSON.' : err.message, 'err');
  }
});

$('resetBtn').addEventListener('click', async () => {
  if (!confirm('Replace your word list with the built-in list?')) return;
  try {
    await send('resetDatabase');
    toast('Restored the built-in word list.', 'ok');
    await load();
  } catch (err) {
    toast(err.message, 'err');
  }
});

document.addEventListener('DOMContentLoaded', () => {
  load().catch((err) => toast(err.message, 'err'));
});
