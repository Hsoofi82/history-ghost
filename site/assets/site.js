// Landing page behaviour: install tabs, copy buttons, latest release and star count.

(() => {
  const REPO = 'Hsoofi82/history-ghost';
  const setText = (selector, text) => document.querySelectorAll(selector).forEach((el) => { el.textContent = text; });

  // ---------- install tabs ----------

  const groups = document.querySelectorAll('[data-tabs]');
  const detect = () => {
    const ua = navigator.userAgent;
    if (/Firefox\//.test(ua)) return 'firefox';
    if (/Edg\//.test(ua)) return 'edge';
    if (/OPR\//.test(ua)) return 'opera';
    if (/Vivaldi\//.test(ua)) return 'vivaldi';
    if (/Brave\//.test(ua)) return 'brave';
    if (/Chrome\//.test(ua)) return 'chrome';
    return '';
  };

  groups.forEach((group) => {
    const tabs = [...group.querySelectorAll('[role="tab"]')];
    const panels = [...group.querySelectorAll('[role="tabpanel"]')];
    const show = (id) => {
      tabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.tab === id)));
      panels.forEach((panel) => { panel.hidden = panel.id !== id; });
    };
    tabs.forEach((tab) => tab.addEventListener('click', () => show(tab.dataset.tab)));

    const fromHash = location.hash.replace('#', '');
    const start = tabs.find((tab) => tab.dataset.tab === fromHash)
      || tabs.find((tab) => tab.dataset.tab === detect())
      || tabs[0];
    if (start) show(start.dataset.tab);
  });

  // ---------- copy buttons ----------

  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const value = button.getAttribute('data-copy');
      try {
        await navigator.clipboard.writeText(value);
        const old = button.textContent;
        button.textContent = button.dataset.copied || 'Copied';
        setTimeout(() => { button.textContent = old; }, 1600);
      } catch {
        window.prompt('Copy this address:', value);
      }
    });
  });

  // ---------- latest release (falls back to the static links if GitHub is unreachable) ----------

  fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    .then((res) => (res.ok ? res.json() : null))
    .then((release) => {
      if (!release || !release.tag_name) return;
      const version = release.tag_name.replace(/^v/, '');
      setText('[data-release-tag]', release.tag_name);
      const base = `https://github.com/${REPO}/releases/download/${release.tag_name}/history-ghost-${version}`;
      document.querySelectorAll('[data-asset="chromium"]').forEach((el) => el.setAttribute('href', `${base}-chromium.zip`));
      document.querySelectorAll('[data-asset="firefox"]').forEach((el) => el.setAttribute('href', `${base}-firefox.zip`));
    })
    .catch(() => {});

  fetch(`https://api.github.com/repos/${REPO}`, { headers: { Accept: 'application/vnd.github+json' } })
    .then((res) => (res.ok ? res.json() : null))
    .then((repo) => {
      if (!repo || typeof repo.stargazers_count !== 'number') return;
      setText('[data-stars]', repo.stargazers_count.toLocaleString('en-US'));
    })
    .catch(() => {});
})();
