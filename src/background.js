'use strict';
// History Ghost — service worker. Detects adult pages and removes them from history.

// Chromium runs this file as a service worker and loads the two libraries here.
// Firefox runs it as an event page and loads them through manifest.json (background.scripts).
if (typeof importScripts === 'function') importScripts('lib/api.js', 'lib/text.js');

const DB_KEY = 'database';
const SETTINGS_KEY = 'settings';
const COMMUNITY_KEY = 'communityDomains';
const COMMUNITY_META_KEY = 'communityMeta';
const STATS_KEY = 'stats';
const LAST_SCAN_KEY = 'lastScan';

const DEFAULT_SETTINGS = { autoClean: true, scanPageText: true, communityList: false };

const COMMUNITY_META_URL = 'https://raw.githubusercontent.com/Bon-Appetit/porn-domains/main/meta.json';
const COMMUNITY_ALARM = 'history-ghost-community-refresh';
const COMMUNITY_MIN_DOMAINS = 50000;
const COMMUNITY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const HISTORY_LIMIT = 10000;   // Chrome's per-query cap is respected by splitting time ranges
const HISTORY_SPLIT_AT = 1000; // split a time window when a query returns this many items (Firefox caps lower than Chrome)
const DELETE_BATCH = 20;
const RECHECK_MS = 3000;
const MAX_TERMS = 20000;
const MAX_DOMAINS = 100000;

let runtime = null;            // compiled state: settings, matcher, domain sets
let runtimePromise = null;
let scanRunning = false;
const pendingDomainJobs = new Map();
const recentChecks = new Map();

// ---------- helpers ----------

function normalizeDomain(value) {
  if (typeof value !== 'string') return '';
  let host = value.trim().toLowerCase();
  if (!host || host.startsWith('#')) return '';
  try {
    host = host.includes('://') ? new URL(host).hostname : host.split(/[/?#]/, 1)[0];
  } catch (_) { return ''; }
  host = host.replace(/^\*\./, '').replace(/^www\./, '').replace(/\.$/, '');
  if (!host || host.length > 253 || !host.includes('.') || !/^[a-z0-9.-]+$/.test(host)) return '';
  if (host.includes('..')) return '';
  return host;
}

function uniqueStrings(list, transform = (x) => x) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item !== 'string') continue;
    const value = transform(item.trim());
    if (!value) continue;
    const key = value.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(value); }
  }
  return out;
}

// Validate and clean a database object (from storage, the built-in file, or an import)
function sanitizeDatabase(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kw = raw.keywords || {};
  const tier = (name) => ({
    en: uniqueStrings(kw[name]?.en, (x) => x.replace(/\s+/g, ' ')),
    fa: uniqueStrings(kw[name]?.fa, (x) => x.replace(/\s+/g, ' ')),
    finglish: uniqueStrings(kw[name]?.finglish, (x) => x.replace(/\s+/g, ' '))
  });
  const db = {
    schemaVersion: 2,
    name: 'History Ghost Database',
    keywords: { strong: tier('strong'), contextual: tier('contextual') },
    domains: uniqueStrings(raw.domains, normalizeDomain),
    allowDomains: uniqueStrings(raw.allowDomains, normalizeDomain)
  };
  const termCount = Object.values(db.keywords).reduce((n, t) => n + t.en.length + t.fa.length + t.finglish.length, 0);
  if (termCount > MAX_TERMS) throw new Error(`Too many words (max ${MAX_TERMS.toLocaleString('en-US')}).`);
  if (db.domains.length > MAX_DOMAINS) throw new Error(`Too many domains (max ${MAX_DOMAINS.toLocaleString('en-US')}).`);
  return db;
}

function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch (_) { return ''; }
}

// True if host or any parent domain is in the set
function inDomainSet(host, set) {
  if (!host) return '';
  const labels = host.split('.');
  let broadest = '';
  for (let i = 0; i < labels.length - 1; i++) {
    const candidate = labels.slice(i).join('.');
    if (set.has(candidate)) broadest = candidate;   // loop goes narrow -> broad, so the last hit is the broadest
  }
  return broadest;
}

function isAllowed(host, allow) {
  return Boolean(inDomainSet(host, allow));
}

// ---------- storage and runtime ----------

async function getSettings() {
  const { settings } = await HG.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function readDatabase() {
  const { database } = await HG.storage.local.get(DB_KEY);
  if (database) {
    const clean = sanitizeDatabase(database);
    if (clean) return clean;
  }
  // First run or after a reset: seed from the packaged file
  const res = await fetch(HG.runtime.getURL('database.json'));
  if (!res.ok) throw new Error('database.json is missing from the extension.');
  const seed = sanitizeDatabase(await res.json());
  await HG.storage.local.set({ [DB_KEY]: seed });
  return seed;
}

async function buildRuntime() {
  const [db, settings, stored] = await Promise.all([
    readDatabase(),
    getSettings(),
    HG.storage.local.get([COMMUNITY_KEY])
  ]);
  const domains = new Set(db.domains);
  if (settings.communityList && typeof stored[COMMUNITY_KEY] === 'string') {
    for (const line of stored[COMMUNITY_KEY].split('\n')) if (line) domains.add(line);
  }
  return {
    settings,
    matcher: HGText.createMatcher(db.keywords),
    domains,
    allow: new Set(db.allowDomains),
    counts: {
      terms: Object.values(db.keywords).reduce((n, t) => n + t.en.length + t.fa.length + t.finglish.length, 0),
      builtInDomains: db.domains.length,
      communityDomains: domains.size - db.domains.length
    }
  };
}

function getRuntime() {
  if (runtime) return Promise.resolve(runtime);
  if (!runtimePromise) {
    runtimePromise = buildRuntime()
      .then((r) => (runtime = r))
      .finally(() => { runtimePromise = null; });
  }
  return runtimePromise;
}

HG.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[DB_KEY] || changes[COMMUNITY_KEY] || changes[SETTINGS_KEY]) runtime = null;
});

// ---------- detection ----------

function decide(url, title, rt, pageMatch) {
  const host = hostOf(url);
  if (!host || isAllowed(host, rt.allow)) return null;

  const blocked = inDomainSet(host, rt.domains);
  if (blocked) return { kind: 'domain', domain: blocked };

  const s = rt.matcher.score(`${HGText.decodeUrl(url)} ${title || ''}`);
  if (s.strong >= 1 || s.contextual >= 2) return { kind: 'keyword' };

  if (pageMatch) return { kind: 'page' };
  return null;
}

// ---------- history operations ----------

async function deleteUrls(urls) {
  let ok = 0;
  for (let i = 0; i < urls.length; i += DELETE_BATCH) {
    const results = await Promise.allSettled(
      urls.slice(i, i + DELETE_BATCH).map((url) => HG.history.deleteUrl({ url }))
    );
    ok += results.filter((r) => r.status === 'fulfilled').length;
  }
  return ok;
}

// Fetch all history in a time window, splitting the window when a query hits the cap
async function collectHistory(text, startTime, endTime, depth = 0) {
  const results = await HG.history.search({ text: text || '', startTime, endTime, maxResults: HISTORY_LIMIT });
  if (results.length < HISTORY_SPLIT_AT || depth >= 30 || endTime - startTime <= 1000) return results;
  const mid = Math.floor((startTime + endTime) / 2);
  if (mid <= startTime || mid >= endTime) return results;
  const [older, newer] = await Promise.all([
    collectHistory(text, startTime, mid + 1, depth + 1),
    collectHistory(text, mid, endTime, depth + 1)
  ]);
  const byUrl = new Map();
  for (const item of [...older, ...newer]) if (item?.url) byUrl.set(item.url, item);
  return [...byUrl.values()];
}

// Remove every history entry for a blocked domain (and its subdomains)
function deleteDomainHistory(domain) {
  if (pendingDomainJobs.has(domain)) return pendingDomainJobs.get(domain);
  const job = (async () => {
    const items = await collectHistory(domain, 0, Date.now() + 1);
    const urls = [...new Set(items.map((i) => i.url).filter((u) => {
      const h = hostOf(u);
      return h === domain || h.endsWith('.' + domain);
    }))];
    return deleteUrls(urls);
  })().finally(() => pendingDomainJobs.delete(domain));
  pendingDomainJobs.set(domain, job);
  return job;
}

async function bumpStats(removed) {
  const today = new Date().toDateString();
  const { stats = {} } = await HG.storage.local.get(STATS_KEY);
  const sameDay = stats.today?.date === today;
  await HG.storage.local.set({
    [STATS_KEY]: {
      totalRemoved: (stats.totalRemoved || 0) + removed,
      today: { date: today, count: (sameDay ? stats.today.count : 0) + removed }
    }
  });
}

// Handle one visited page in real time
async function handlePage(url, title = '', pageMatch = false) {
  if (!url) return 0;
  const rt = await getRuntime();
  if (!rt.settings.autoClean) return 0;

  const key = `${url}|${title}|${pageMatch ? 'p' : ''}`;
  const now = Date.now();
  const last = recentChecks.get(key);
  recentChecks.set(key, now);
  if (recentChecks.size > 1000) recentChecks.clear();
  if (last && now - last < RECHECK_MS) return 0;

  const hit = decide(url, title, rt, pageMatch);
  if (!hit) return 0;

  let removed = await deleteUrls([url]);
  if (hit.kind === 'domain') removed += await deleteDomainHistory(hit.domain);
  if (removed > 0) await bumpStats(removed);
  return removed;
}

// Full history scan triggered from the popup
async function runSweep() {
  if (scanRunning) throw new Error('A scan is already running.');
  scanRunning = true;
  try {
    const rt = await getRuntime();
    const items = await collectHistory('', 0, Date.now() + 1);

    const toDelete = new Set();
    const blockedDomains = new Set();
    let domainHits = 0;
    let keywordHits = 0;

    for (const item of items) {
      if (!item.url) continue;
      const hit = decide(item.url, item.title || '', rt, false);
      if (!hit) continue;
      toDelete.add(item.url);
      if (hit.kind === 'domain') { blockedDomains.add(hit.domain); domainHits++; } else keywordHits++;
    }

    // Second pass: every URL on a blocked domain goes too
    if (blockedDomains.size) {
      for (const item of items) {
        if (!item.url || toDelete.has(item.url)) continue;
        const domain = inDomainSet(hostOf(item.url), blockedDomains);
        if (domain && !isAllowed(hostOf(item.url), rt.allow)) toDelete.add(item.url);
      }
    }

    const removed = await deleteUrls([...toDelete]);
    const result = {
      scanned: items.length,
      matched: toDelete.size,
      deleted: removed,
      failed: toDelete.size - removed,
      domainHits,
      keywordHits,
      completedAt: new Date().toISOString()
    };
    await HG.storage.local.set({ [LAST_SCAN_KEY]: result });
    if (removed > 0) await bumpStats(removed);
    return result;
  } finally {
    scanRunning = false;
  }
}

// ---------- community domain list (opt-in) ----------

function parseDomainList(text) {
  const seen = new Set();
  const domains = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.split('#', 1)[0].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const domain = normalizeDomain(parts[parts.length - 1]);
    if (!domain || domain === 'localhost' || seen.has(domain)) continue;
    seen.add(domain);
    domains.push(domain);
  }
  return domains;
}

async function refreshCommunityList() {
  const metaRes = await fetch(COMMUNITY_META_URL, { cache: 'no-store' });
  if (!metaRes.ok) throw new Error(`Could not read source metadata (HTTP ${metaRes.status}).`);
  const meta = await metaRes.json();
  const rawUrl = meta?.blocklist?.raw_url;
  const url = new URL(rawUrl || '');
  if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' ||
      !url.pathname.startsWith('/Bon-Appetit/porn-domains/')) {
    throw new Error('Unexpected source address; refused for safety.');
  }

  const listRes = await fetch(url.toString(), { cache: 'no-store' });
  if (!listRes.ok) throw new Error(`Could not download the domain list (HTTP ${listRes.status}).`);
  const domains = parseDomainList(await listRes.text());
  if (domains.length < COMMUNITY_MIN_DOMAINS) {
    throw new Error(`Downloaded list looks invalid (${domains.length} domains).`);
  }

  await HG.storage.local.set({
    [COMMUNITY_KEY]: domains.join('\n'),
    [COMMUNITY_META_KEY]: {
      source: 'Bon-Appetit/porn-domains',
      license: 'CC BY-SA 4.0',
      fetchedAt: new Date().toISOString(),
      count: domains.length
    }
  });
  runtime = null;
  return domains.length;
}

async function setCommunityEnabled(enabled) {
  const settings = await getSettings();
  settings.communityList = enabled;
  await HG.storage.local.set({ [SETTINGS_KEY]: settings });
  if (enabled) {
    await HG.alarms.create(COMMUNITY_ALARM, { periodInMinutes: 7 * 24 * 60 });
  } else {
    await HG.alarms.clear(COMMUNITY_ALARM);
    await HG.storage.local.remove([COMMUNITY_KEY, COMMUNITY_META_KEY]); // free the memory
  }
  runtime = null;
}

// ---------- lifecycle ----------

async function ensureSetup() {
  await getRuntime();                              // seeds the database on first run
  const settings = await getSettings();
  await HG.storage.local.set({ [SETTINGS_KEY]: settings });
  if (settings.communityList) {
    await HG.alarms.create(COMMUNITY_ALARM, { periodInMinutes: 7 * 24 * 60 });
    const { communityMeta } = await HG.storage.local.get(COMMUNITY_META_KEY);
    const age = Date.now() - Date.parse(communityMeta?.fetchedAt || 0);
    if (!communityMeta || age > COMMUNITY_MAX_AGE_MS) {
      refreshCommunityList().catch((e) => console.warn('History Ghost list update:', e.message));
    }
  }
}

HG.runtime.onInstalled.addListener(() => { ensureSetup().catch(console.error); });
HG.runtime.onStartup.addListener(() => { ensureSetup().catch(console.error); });
HG.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === COMMUNITY_ALARM) refreshCommunityList().catch((e) => console.warn('History Ghost list update:', e.message));
});

// ---------- browser events (real time) ----------

HG.history.onVisited.addListener((item) => {
  handlePage(item.url, item.title || '').catch((e) => console.warn('History Ghost:', e.message));
});
HG.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId === 0) handlePage(d.url, '').catch((e) => console.warn('History Ghost:', e.message));
});
HG.webNavigation.onHistoryStateUpdated.addListener((d) => {
  if (d.frameId === 0) handlePage(d.url, '').catch((e) => console.warn('History Ghost:', e.message));
});
HG.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.title) handlePage(tab.url || info.url, tab.title || '').catch((e) => console.warn('History Ghost:', e.message));
});

// ---------- messages from the popup and content script ----------

async function handleMessage(msg, sender) {
  switch (msg?.command) {
    case 'getState': {
      const rt = await getRuntime();
      const stored = await HG.storage.local.get([STATS_KEY, LAST_SCAN_KEY, COMMUNITY_META_KEY]);
      const today = new Date().toDateString();
      return {
        settings: rt.settings,
        counts: rt.counts,
        stats: {
          totalRemoved: stored[STATS_KEY]?.totalRemoved || 0,
          todayRemoved: stored[STATS_KEY]?.today?.date === today ? stored[STATS_KEY].today.count : 0
        },
        lastScan: stored[LAST_SCAN_KEY] || null,
        community: stored[COMMUNITY_META_KEY] || null,
        isScanning: scanRunning
      };
    }
    case 'setSettings': {
      const current = await getSettings();
      const next = { ...current };
      for (const key of ['autoClean', 'scanPageText']) {
        if (typeof msg.settings?.[key] === 'boolean') next[key] = msg.settings[key];
      }
      await HG.storage.local.set({ [SETTINGS_KEY]: next });
      runtime = null;
      if (typeof msg.settings?.communityList === 'boolean' && msg.settings.communityList !== current.communityList) {
        await setCommunityEnabled(msg.settings.communityList);
      }
      return { ok: true };
    }
    case 'exportDatabase': {
      const { database } = await HG.storage.local.get(DB_KEY);
      return { ok: true, database: database || (await readDatabase()) };
    }
    case 'importDatabase': {
      const clean = sanitizeDatabase(msg.database);
      if (!clean) throw new Error('The file is not a valid History Ghost database.');
      await HG.storage.local.set({ [DB_KEY]: clean });
      runtime = null;
      const rt = await getRuntime();
      return { ok: true, counts: rt.counts };
    }
    case 'resetDatabase': {
      await HG.storage.local.remove(DB_KEY);
      runtime = null;
      const rt = await getRuntime();
      return { ok: true, counts: rt.counts };
    }
    case 'sweepNow':
      return { ok: true, result: await runSweep() };
    case 'refreshCommunity': {
      const count = await refreshCommunityList();
      return { ok: true, count };
    }
    case 'pageContentMatch': {
      const url = sender.tab?.url;
      const removed = await handlePage(url, sender.tab?.title || '', true);
      return { ok: true, removed };
    }
    default:
      throw new Error('Unknown command.');
  }
}

HG.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
  return true;
});
