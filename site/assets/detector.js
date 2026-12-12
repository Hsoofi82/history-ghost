// Interactive detector for the landing page.
// Runs the extension's own matcher (assets/text.js, copied from src/lib/text.js)
// and the real word list (assets/database.json) on whatever you type, using the
// same rules as src/background.js. Nothing you type leaves this page.

(() => {
  const $ = (id) => document.getElementById(id);
  const urlEl = $('demo-url');
  const titleEl = $('demo-title');
  const textEl = $('demo-text');
  const result = $('demo-result');
  if (!urlEl || !result) return;

  const fa = document.documentElement.lang === 'fa';
  const T = fa ? {
    loading: 'در حال بارگذاری',
    loadingRule: 'در حال بارگذاری لیست واژه‌ها…',
    loadFailed: 'لیست بارگذاری نشد',
    loadFailedRule: (msg) => `بارگذاری assets/database.json ناموفق بود (${msg}).`,
    needUrl: 'آدرس لازم است',
    removed: 'از تاریخچه حذف می‌شود',
    kept: 'در تاریخچه می‌ماند',
    ruleNeedUrl: 'یک آدرس کامل که با http:// یا https:// شروع شود وارد کنید.',
    ruleAllow: (d) => `لیست مجاز: ${d} هرگز دست نمی‌خورد.`,
    ruleSite: (d) => `لیست سایت‌ها: ${d} با همه زیردامنه‌هایش حذف می‌شود.`,
    ruleStrong: 'یک واژه (یا عبارت) قوی در آدرس یا عنوان پیدا شد.',
    ruleContextual: 'دو واژه زمینه‌ای متفاوت در آدرس یا عنوان پیدا شد.',
    rulePage: 'متن قابل‌مشاهده صفحه شبیه محتوای بزرگسال است.',
    ruleNone: 'چیزی منطبق نشد: صفحه در تاریخچه می‌ماند.',
    reasonAllow: 'لیست مجاز بر همه قوانین دیگر اولویت دارد.',
    reasonStrong: (n) => `واژه‌های قوی: ${n} (یکی کافی است).`,
    reasonContextual: (n) => `واژه‌های زمینه‌ای: ${n} (دو مورد لازم است).`,
    reasonPage: (s, c) => `متن صفحه: ${s} قوی، ${c} زمینه‌ای.`,
    reasonOne: 'یک واژه زمینه‌ای کافی نیست؛ صفحه می‌ماند.',
    domainHit: 'منطبق',
    domainAllowed: 'مجاز',
    domainNo: 'خیر',
    pageOff: 'خاموش',
    timing: (terms, sites, ms) => `بررسی با ${terms} واژه و ${sites} سایت در ${ms} میلی‌ثانیه. هیچ‌چیز ارسال نشد.`
  } : {
    loading: 'LOADING',
    loadingRule: 'Loading the word list…',
    loadFailed: 'LIST NOT LOADED',
    loadFailedRule: (msg) => `Could not load assets/database.json (${msg}).`,
    needUrl: 'NEED AN ADDRESS',
    removed: 'REMOVED FROM HISTORY',
    kept: 'KEPT',
    ruleNeedUrl: 'Type a full address that starts with http:// or https://.',
    ruleAllow: (d) => `Allow list: ${d} is never touched.`,
    ruleSite: (d) => `Site list: ${d} is removed with all of its subdomains.`,
    ruleStrong: 'A strong word (or phrase) was found in the address or title.',
    ruleContextual: 'Two different contextual words were found in the address or title.',
    rulePage: 'The visible text of the page looks like adult content.',
    ruleNone: 'Nothing matched: the page stays in your history.',
    reasonAllow: 'The allow list wins over every other rule.',
    reasonStrong: (n) => `Strong words found: ${n} (one is enough).`,
    reasonContextual: (n) => `Contextual words found: ${n} (two are required).`,
    reasonPage: (s, c) => `Page text: ${s} strong, ${c} contextual.`,
    reasonOne: 'One contextual word is not enough; the page is kept.',
    domainHit: 'hit',
    domainAllowed: 'allowed',
    domainNo: 'no',
    pageOff: 'off',
    timing: (terms, sites, ms) => `Checked against ${terms} terms and ${sites} sites in ${ms} ms. Nothing was sent anywhere.`
  };

  let database = null; // Promise<{ matcher, domains, allow }>

  // Assets are resolved next to this script, so the demo works from any page (root or /fa/).
  const assetsBase = document.currentScript
    ? new URL('.', document.currentScript.src).href
    : new URL('assets/', location.href).href;

  const build = (db) => ({
    matcher: HGText.createMatcher(db.keywords),
    domains: new Set(db.domains),
    allow: new Set(db.allowDomains),
    // The size of the list as shipped, so the number matches the one quoted on the page.
    terms: Object.values(db.keywords).reduce((n, t) => n + t.en.length + t.fa.length + t.finglish.length, 0)
  });

  const load = () => {
    if (!database) {
      database = fetch(new URL('database.json', assetsBase))
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
        .then(build);
    }
    return database;
  };

  const hostOf = (url) => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    } catch { return ''; }
  };

  // True for the host and every parent domain; returns the broadest match.
  const inDomainSet = (host, set) => {
    if (!host) return '';
    const labels = host.split('.');
    let broadest = '';
    for (let i = 0; i < labels.length - 1; i++) {
      const candidate = labels.slice(i).join('.');
      if (set.has(candidate)) broadest = candidate;
    }
    return broadest;
  };

  const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const showReasons = (reasons) => {
    const list = $('demo-reasons');
    if (!list) return;
    list.textContent = '';
    for (const reason of reasons) {
      const li = document.createElement('li');
      li.textContent = reason;
      list.appendChild(li);
    }
  };

  async function analyse() {
    const url = urlEl.value.trim();
    const title = titleEl.value.trim();
    const pageText = textEl ? textEl.value.trim() : '';
    const started = performance.now();

    let runtime;
    try {
      runtime = await load();
    } catch (err) {
      result.className = 'verdict';
      setText('demo-badge', T.loadFailed);
      setText('demo-rule', T.loadFailedRule(err.message));
      return;
    }

    const { matcher, domains, allow, terms } = runtime;
    const host = hostOf(url);
    const reasons = [];
    let removed = false;
    let rule = T.ruleNone;

    const urlScore = matcher.score(`${HGText.decodeUrl(url)} ${title}`);
    const pageScore = pageText ? matcher.score(pageText.slice(0, 20000)) : null;
    const allowed = host ? inDomainSet(host, allow) : '';
    const blocked = allowed ? '' : inDomainSet(host, domains);

    if (!host) {
      rule = T.ruleNeedUrl;
    } else if (allowed) {
      rule = T.ruleAllow(allowed);
      reasons.push(T.reasonAllow);
    } else if (blocked) {
      removed = true;
      rule = T.ruleSite(blocked);
    } else if (urlScore.strong >= 1) {
      removed = true;
      rule = T.ruleStrong;
      reasons.push(T.reasonStrong(urlScore.strong));
    } else if (urlScore.contextual >= 2) {
      removed = true;
      rule = T.ruleContextual;
      reasons.push(T.reasonContextual(urlScore.contextual));
    } else if (pageScore && (pageScore.strong >= 3 || (pageScore.strong >= 2 && pageScore.contextual >= 2) || pageScore.contextual >= 6)) {
      removed = true;
      rule = T.rulePage;
      reasons.push(T.reasonPage(pageScore.strong, pageScore.contextual));
    } else if (urlScore.contextual === 1) {
      reasons.push(T.reasonOne);
    }

    result.className = `verdict ${!host ? '' : removed ? 'is-removed' : 'is-kept'}`.trim();
    setText('demo-badge', !host ? T.needUrl : removed ? T.removed : T.kept);
    setText('demo-rule', rule);
    setText('demo-strong', String(urlScore.strong));
    setText('demo-contextual', String(urlScore.contextual));
    setText('demo-domain', blocked ? T.domainHit : allowed ? T.domainAllowed : T.domainNo);
    setText('demo-page', pageScore ? `${pageScore.strong} / ${pageScore.contextual}` : T.pageOff);
    showReasons(reasons);

    const elapsed = (performance.now() - started).toFixed(1);
    setText('demo-time', T.timing(terms.toLocaleString('en-US'), domains.size.toLocaleString('en-US'), elapsed));
  }

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(analyse, 180);
  };

  for (const el of [urlEl, titleEl, textEl]) if (el) el.addEventListener('input', schedule);

  document.querySelectorAll('[data-example]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const [url, title, text] = chip.getAttribute('data-example').split('|');
      urlEl.value = url || '';
      titleEl.value = title || '';
      if (textEl) textEl.value = text || '';
      analyse();
    });
  });

  setText('demo-badge', T.loading);
  setText('demo-rule', T.loadingRule);
  analyse();
})();
