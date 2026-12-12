'use strict';
// History Ghost content script. Reads the visible text locally and reports only a yes/no result.
// The page text itself is never sent anywhere.

(async function historyGhostPageScan() {
  try {
    const { settings, database } = await HG.storage.local.get(['settings', 'database']);
    if (!database || settings?.scanPageText === false) return;

    const matcher = HGText.createMatcher(database.keywords);
    const text = (document.body?.textContent || '').slice(0, 20000);
    const s = matcher.score(text);

    const isAdult = s.strong >= 3 || (s.strong >= 2 && s.contextual >= 2) || s.contextual >= 6;
    if (isAdult) {
      // Callback form on purpose: Firefox's `chrome` namespace returns no promise for this call.
      HG.runtime.sendMessage({ command: 'pageContentMatch' }, () => { void HG.runtime.lastError; });
    }
  } catch (_) {
    // Restricted pages or an unloaded extension context: ignore silently
  }
})();
