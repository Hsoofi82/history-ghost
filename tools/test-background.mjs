// Functional tests for the background script (src/background.js).
// Runs the real service-worker code against a fake WebExtension API (storage, history,
// alarms, events, fetch) and checks what it does to a fake browsing history.
// Usage: node tools/test-background.mjs
// Test words and domains are read from src/database.json, so none are hard-coded here.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const read = (file) => readFileSync(srcDir + file, 'utf8');
const dbText = read('database.json');
const db = JSON.parse(dbText);

const expectedTerms = Object.values(db.keywords)
  .reduce((n, tier) => n + tier.en.length + tier.fa.length + tier.finglish.length, 0);

const strongAll = [...db.keywords.strong.en, ...db.keywords.strong.fa, ...db.keywords.strong.finglish];
const strongSet = new Set(strongAll.map((t) => t.toLowerCase()));
const oneWord = (list, minLen = 4) => list.find((t) => !t.includes(' ') && t.length >= minLen && /^[a-z]+$/.test(t));
const strongWord = oneWord(db.keywords.strong.en);
const contextualOnly = db.keywords.contextual.en.filter((t) => !t.includes(' ') && !strongSet.has(t.toLowerCase()));

// ---------- fake browser ----------

const history = [];      // { url, title, lastVisitTime }
const deleted = [];
const store = new Map();
const alarms = new Map();
const listeners = {};
const warnings = [];
const errors = [];
const responses = new Map(); // url -> body text used by the fake fetch

const add = (name) => ({ addListener: (fn) => { (listeners[name] ||= []).push(fn); } });
const fire = (name, ...args) => (listeners[name] || []).map((fn) => fn(...args));

const api = {
  storage: {
    local: {
      get: async (keys) => {
        const list = keys == null ? [...store.keys()] : Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const key of list) if (store.has(key)) out[key] = structuredClone(store.get(key));
        return out;
      },
      set: async (obj) => {
        const changes = {};
        for (const [key, value] of Object.entries(obj)) {
          changes[key] = { oldValue: store.get(key), newValue: value };
          store.set(key, structuredClone(value));
        }
        fire('storage.onChanged', changes, 'local');
      },
      remove: async (keys) => {
        const changes = {};
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          if (!store.has(key)) continue;
          changes[key] = { oldValue: store.get(key) };
          store.delete(key);
        }
        fire('storage.onChanged', changes, 'local');
      }
    },
    onChanged: add('storage.onChanged')
  },
  runtime: {
    getURL: (path) => `chrome-extension://test/${path}`,
    onInstalled: add('runtime.onInstalled'),
    onStartup: add('runtime.onStartup'),
    onMessage: add('runtime.onMessage'),
    lastError: null
  },
  history: {
    search: async ({ text, startTime, endTime, maxResults }) => {
      let items = history.filter((i) => i.lastVisitTime >= startTime && i.lastVisitTime <= endTime);
      if (text) {
        const needle = text.toLowerCase();
        items = items.filter((i) => `${i.url} ${i.title || ''}`.toLowerCase().includes(needle));
      }
      items.sort((a, b) => b.lastVisitTime - a.lastVisitTime);
      return items.slice(0, maxResults).map((i) => ({ id: i.url, url: i.url, title: i.title, lastVisitTime: i.lastVisitTime }));
    },
    deleteUrl: async ({ url }) => {
      const index = history.findIndex((i) => i.url === url);
      if (index >= 0) {
        history.splice(index, 1);
        deleted.push(url);
      }
    },
    onVisited: add('history.onVisited')
  },
  webNavigation: {
    onCommitted: add('webNavigation.onCommitted'),
    onHistoryStateUpdated: add('webNavigation.onHistoryStateUpdated')
  },
  tabs: { onUpdated: add('tabs.onUpdated') },
  alarms: {
    create: async (name, info) => { alarms.set(name, info); },
    clear: async (name) => { alarms.delete(name); },
    onAlarm: add('alarms.onAlarm')
  }
};

const fetchImpl = async (url) => {
  if (url === 'chrome-extension://test/database.json') {
    return { ok: true, status: 200, json: async () => JSON.parse(dbText), text: async () => dbText };
  }
  if (responses.has(url)) {
    const body = responses.get(url);
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  }
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
};

const context = vm.createContext({
  console: { log: () => {}, warn: (...a) => warnings.push(a.join(' ')), error: (...a) => errors.push(a.join(' ')) },
  URL, Date, setTimeout, clearTimeout, queueMicrotask, structuredClone,
  fetch: fetchImpl,
  importScripts: (...files) => { for (const file of files) vm.runInContext(read(file), context, { filename: file }); },
  chrome: api
});

vm.runInContext(read('background.js'), context, { filename: 'background.js' });

// ---------- helpers ----------

async function send(command, payload = {}, sender = {}) {
  const listener = listeners['runtime.onMessage'][0];
  const res = await new Promise((resolve) => listener({ command, ...payload }, sender, resolve));
  if (!res) throw new Error(`${command}: no response`);
  if (res.ok === false) throw new Error(res.error);
  return res;
}

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const has = (url) => history.some((i) => i.url === url);
const addHistory = (url, title = '') => {
  if (!has(url)) history.push({ url, title, lastVisitTime: Date.now() - history.length * 1000 });
};
const visit = async (url, title = '') => {
  addHistory(url, title);
  fire('history.onVisited', { url, title });
  await flush();
};

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}\n     ${err.message}`);
    process.exitCode = 1;
  }
}

// ---------- tests ----------

await test('first run seeds the built-in word list', async () => {
  const state = await send('getState');
  assert.equal(state.counts.terms, expectedTerms);
  assert.equal(state.counts.builtInDomains, db.domains.length);
  assert.equal(state.counts.communityDomains, 0);
  assert.deepEqual({ ...state.settings }, { autoClean: true, scanPageText: true, communityList: false });
  assert.equal(state.stats.totalRemoved, 0);
  assert.equal(state.isScanning, false);
});

await test('a blocked domain is removed with every page on it, subdomains included', async () => {
  const host = db.domains[0];
  addHistory(`https://${host}/`, 'home');
  addHistory(`https://${host}/video/1`, 'clip');
  addHistory(`https://sub.${host}/x`, 'sub');
  addHistory('https://example.com/keep', 'keep');
  await visit(`https://${host}/video/2`, 'new');

  assert.ok(!has(`https://${host}/video/2`), 'visited page removed');
  assert.ok(!has(`https://${host}/`), 'older page removed');
  assert.ok(!has(`https://${host}/video/1`), 'older page removed');
  assert.ok(!has(`https://sub.${host}/x`), 'subdomain removed');
  assert.ok(has('https://example.com/keep'), 'unrelated page kept');

  const state = await send('getState');
  assert.equal(state.stats.totalRemoved, 4);
  assert.equal(state.stats.todayRemoved, 4);
});

await test('neutral pages are kept', async () => {
  await visit('https://en.wikipedia.org/wiki/Internet_history', 'History of the Internet');
  await visit('https://example.org/blog/how-browsers-store-history', 'How browsers store history');
  assert.ok(has('https://en.wikipedia.org/wiki/Internet_history'));
  assert.ok(has('https://example.org/blog/how-browsers-store-history'));
});

await test('one contextual word is kept, two remove the page', async () => {
  const [a, b] = [contextualOnly[0], contextualOnly[1]];
  await visit('https://example.org/one', a);
  assert.ok(has('https://example.org/one'), 'single contextual word kept');
  await visit('https://example.org/two', `${a} ${b}`);
  assert.ok(!has('https://example.org/two'), 'two contextual words removed');
});

await test('a strong word in the URL removes the page', async () => {
  await visit(`https://example.net/search?q=${strongWord}`, '');
  assert.ok(!has(`https://example.net/search?q=${strongWord}`));
});

await test('obfuscated strong words are caught', async () => {
  const leet = strongWord.replace(/o/g, '0').replace(/i/g, '1');
  const hidden = `${strongWord.slice(0, 2)}\u200c${strongWord.slice(2)}`;
  await visit(`https://example.net/a?q=${leet}`, '');
  await visit(`https://example.net/b?q=${encodeURIComponent(hidden)}`, '');
  assert.ok(!has(`https://example.net/a?q=${leet}`), 'leet digits caught');
  assert.ok(!has(`https://example.net/b?q=${encodeURIComponent(hidden)}`), 'zero-width joiner caught');
});

await test('allowed domains are never touched', async () => {
  const allow = db.allowDomains[0];
  const url = `https://${allow}/search?q=${strongWord}`;
  await visit(url, strongWord);
  assert.ok(has(url), 'allow list wins over the word list');
});

await test('a page-content match removes a page that looked clean', async () => {
  const url = 'https://example.org/clean-looking';
  addHistory(url, 'A neutral title');
  const res = await send('pageContentMatch', {}, { tab: { url, title: 'A neutral title' } });
  assert.equal(res.removed, 1);
  assert.ok(!has(url));
});

await test('a full scan removes everything already stored, splitting large histories', async () => {
  const neutral = [];
  for (let i = 0; i < 1200; i++) {
    neutral.push(`https://example.com/page/${i}`);
    addHistory(neutral[i], `Page ${i}`);
  }
  const blockedHost = db.domains[1];
  const blocked = [`https://${blockedHost}/`, `https://${blockedHost}/a`, `https://www.${blockedHost}/b`];
  for (const url of blocked) addHistory(url, 'x');
  const keywordUrl = `https://example.net/?q=${strongWord}`;
  addHistory(keywordUrl, '');
  const allowUrl = `https://${db.allowDomains[0]}/page`;
  addHistory(allowUrl, 'allowed');

  const before = history.length;
  const { result } = await send('sweepNow');

  assert.equal(result.scanned, before, 'every entry was scanned');
  assert.equal(result.matched, blocked.length + 1);
  assert.equal(result.deleted, result.matched);
  assert.equal(result.failed, 0);
  assert.ok(result.domainHits >= blocked.length);
  assert.equal(result.keywordHits, 1);
  for (const url of [...blocked, keywordUrl]) assert.ok(!has(url), `${url} removed`);
  for (const url of [allowUrl, ...neutral.slice(0, 5)]) assert.ok(has(url), `${url} kept`);

  const state = await send('getState');
  assert.equal(state.lastScan.deleted, result.deleted);
  assert.equal(state.lastScan.scanned, before);
});

await test('the optional community list adds domains and refuses foreign addresses', async () => {
  const lines = [];
  for (let i = 0; i < 50000; i++) lines.push(`site${i}.example`);
  responses.set('https://raw.githubusercontent.com/Bon-Appetit/porn-domains/main/block.txt', lines.join('\n'));
  responses.set(
    'https://raw.githubusercontent.com/Bon-Appetit/porn-domains/main/meta.json',
    JSON.stringify({ blocklist: { raw_url: 'https://raw.githubusercontent.com/Bon-Appetit/porn-domains/main/block.txt' } })
  );

  const res = await send('refreshCommunity');
  assert.equal(res.count, 50000);

  await send('setSettings', { settings: { communityList: true } });
  assert.ok(alarms.has('history-ghost-community-refresh'), 'weekly refresh scheduled');

  const state = await send('getState');
  assert.equal(state.counts.communityDomains, 50000);
  assert.equal(state.community.count, 50000);

  await visit('https://site7.example/page', 'unknown site');
  assert.ok(!has('https://site7.example/page'), 'community domain removed');
  await visit('https://site8.example/page', 'unknown site');
  assert.ok(!has('https://site8.example/page'), 'community domain removed');

  responses.set(
    'https://raw.githubusercontent.com/Bon-Appetit/porn-domains/main/meta.json',
    JSON.stringify({ blocklist: { raw_url: 'https://evil.example/list.txt' } })
  );
  await assert.rejects(() => send('refreshCommunity'), /Unexpected source address/);

  await send('setSettings', { settings: { communityList: false } });
  assert.ok(!alarms.has('history-ghost-community-refresh'), 'refresh cancelled');
  const off = await send('getState');
  assert.equal(off.counts.communityDomains, 0);
  assert.equal(off.community, null);
});

await test('auto-clean can be switched off', async () => {
  await send('setSettings', { settings: { autoClean: false } });
  const host = db.domains[2];
  await visit(`https://${host}/still-here`, '');
  assert.ok(has(`https://${host}/still-here`), 'nothing removed while auto-clean is off');
  await send('setSettings', { settings: { autoClean: true } });
});

await test('import and reset replace the word list', async () => {
  const custom = {
    keywords: {
      strong: { en: ['alphaword'], fa: [], finglish: [] },
      contextual: { en: [], fa: [], finglish: [] }
    },
    domains: ['blocked.example'],
    allowDomains: []
  };
  const imported = await send('importDatabase', { database: custom });
  assert.equal(imported.counts.terms, 1);
  assert.equal(imported.counts.builtInDomains, 1);

  await visit('https://blocked.example/page', '');
  assert.ok(!has('https://blocked.example/page'), 'custom domain removed');

  const exported = await send('exportDatabase');
  assert.equal(exported.database.domains[0], 'blocked.example');

  await assert.rejects(() => send('importDatabase', { database: null }), /not a valid/);

  const reset = await send('resetDatabase');
  assert.equal(reset.counts.terms, expectedTerms);
  assert.equal(reset.counts.builtInDomains, db.domains.length);
});

await test('unknown commands are rejected', async () => {
  await assert.rejects(() => send('somethingElse'), /Unknown command/);
});

await test('nothing was logged as an error', async () => {
  assert.deepEqual(errors, []);
});

console.log(`\n${passed} background tests passed`);
if (warnings.length) console.log(`(${warnings.length} handled warnings)`);
