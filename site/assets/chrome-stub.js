// Fake WebExtension API for the popup preview on the landing page.
// The real src/popup.js runs against this stub, so every switch and button in the
// preview works. No browser data is read; all numbers are invented.

(() => {
  const params = new URLSearchParams(location.search);
  const now = Date.now();
  const days = (n) => new Date(now - n * 86400000).toISOString();

  const state = {
    settings: { autoClean: true, scanPageText: true, communityList: false },
    counts: { terms: 3055, builtInDomains: 423, communityDomains: 0 },
    stats: { totalRemoved: 1284, todayRemoved: 37 },
    lastScan: { completedAt: days(3), scanned: 8420, matched: 618, deleted: 612, failed: 6 },
    community: null,
    isScanning: false
  };

  if (params.has('community')) {
    state.settings.communityList = true;
    state.community = { source: 'Bon-Appetit/porn-domains', license: 'CC BY-SA 4.0', fetchedAt: days(2), count: 401234 };
    state.counts.communityDomains = 401234;
  }
  if (params.has('fresh')) {
    state.stats = { totalRemoved: 0, todayRemoved: 0 };
    state.lastScan = null;
  }

  const demoDatabase = {
    schemaVersion: 2,
    name: 'History Ghost Database (preview sample)',
    keywords: {
      strong: { en: ['example-strong-term'], fa: ['نمونه-قوی'], finglish: ['nemone-ghavi'] },
      contextual: { en: ['example-contextual-term'], fa: [], finglish: [] }
    },
    domains: ['example-blocked-site.test'],
    allowDomains: ['example-allowed-site.test']
  };

  const countTerms = (db) => Object.values(db.keywords || {})
    .reduce((n, tier) => n + (tier.en?.length || 0) + (tier.fa?.length || 0) + (tier.finglish?.length || 0), 0);

  function respond(msg) {
    switch (msg?.command) {
      case 'getState':
        return { ok: true, ...state };
      case 'setSettings': {
        const next = msg.settings || {};
        if (typeof next.autoClean === 'boolean') state.settings.autoClean = next.autoClean;
        if (typeof next.scanPageText === 'boolean') state.settings.scanPageText = next.scanPageText;
        if (typeof next.communityList === 'boolean') {
          state.settings.communityList = next.communityList;
          if (!next.communityList) {
            state.community = null;
            state.counts.communityDomains = 0;
          }
        }
        return { ok: true };
      }
      case 'refreshCommunity': {
        state.community = { source: 'Bon-Appetit/porn-domains', license: 'CC BY-SA 4.0', fetchedAt: new Date().toISOString(), count: 401234 };
        state.counts.communityDomains = 401234;
        return { ok: true, count: 401234 };
      }
      case 'sweepNow': {
        const deleted = 180 + Math.floor(Math.random() * 120);
        const result = {
          scanned: 8420 + Math.floor(Math.random() * 300),
          matched: deleted + 3,
          deleted,
          failed: 3,
          domainHits: Math.round(deleted * 0.6),
          keywordHits: deleted - Math.round(deleted * 0.6),
          completedAt: new Date().toISOString()
        };
        state.lastScan = result;
        state.stats.totalRemoved += deleted;
        state.stats.todayRemoved += deleted;
        return { ok: true, result };
      }
      case 'exportDatabase':
        return { ok: true, database: demoDatabase };
      case 'importDatabase': {
        const db = msg.database;
        if (!db || typeof db !== 'object') return { ok: false, error: 'The file is not a valid History Ghost database.' };
        state.counts.terms = countTerms(db);
        state.counts.builtInDomains = Array.isArray(db.domains) ? db.domains.length : 0;
        return { ok: true, counts: { ...state.counts } };
      }
      case 'resetDatabase':
        state.counts.terms = 3055;
        state.counts.builtInDomains = 423;
        return { ok: true, counts: { ...state.counts } };
      default:
        return { ok: false, error: 'Unknown command.' };
    }
  }

  const api = {
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        setTimeout(() => { if (callback) callback(respond(message)); }, 160);
      }
    }
  };

  globalThis.chrome = api;
  globalThis.HG = api;
})();
