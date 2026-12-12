'use strict';
// Shared text normalization and phrase matching.
// Loaded by the service worker (importScripts) and by the content script.

const HGText = (() => {
  const LEET_DIGITS = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

  // Remove invisible characters (including ZWNJ, which must be removed, not replaced by a space)
  function stripMarks(text) {
    return text.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u064b-\u065f\u0670\u0640]/g, '');
  }

  // Map Arabic letter forms to their Persian equivalents
  function mapArabic(text) {
    return text
      .replace(/\u064a|\u0649/g, '\u06cc')
      .replace(/\u0643/g, '\u06a9')
      .replace(/[\u0623\u0625\u0622]/g, '\u0627')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648');
  }

  // Symbols used inside words for obfuscation: b!tch, bi+ch, s$it
  function leetSymbols(text) {
    return text
      .replace(/(\p{L})!(?=\p{L})/gu, '$1i')
      .replace(/(\p{L})\$(?=\p{L})/gu, '$1s')
      .replace(/(\p{L})@(?=\p{L})/gu, '$1a')
      .replace(/(\p{L})\+(?=\p{L}|\s|$)/gu, '$1t');
  }

  // Split into words. Digits inside words are mapped (a55 -> ass); runs of single letters
  // of length 3+ are joined (f u c k -> fuck).
  function words(text) {
    const raw = text
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .map((w) => (/\p{L}/u.test(w) && /[0-9]/.test(w)
        ? w.replace(/[013457]/g, (c) => LEET_DIGITS[c])
        : w));

    const out = [];
    let run = '';
    const flush = () => {
      if (run.length >= 3) out.push(run);
      else for (const c of run) out.push(c);
      run = '';
    };
    for (const w of raw) {
      if (w.length === 1) { run += w; continue; }
      flush();
      out.push(w);
    }
    flush();
    return out;
  }

  function tokens(text) {
    const s = stripMarks(String(text ?? '').normalize('NFKC').toLowerCase());
    return words(leetSymbols(mapArabic(s)));
  }

  // Decode percent-encoding in a URL (up to twice); '+' is a space in query strings
  function decodeUrl(url) {
    let s = String(url || '').replace(/\+/g, ' ');
    for (let i = 0; i < 2; i++) {
      try {
        const d = decodeURIComponent(s);
        if (d === s) break;
        s = d;
      } catch (_) { break; }
    }
    return s;
  }

  // Build a phrase set: each term is a normalized word sequence, e.g. "sex toy"
  function phraseSet(list) {
    const set = new Set();
    let max = 1;
    for (const term of list || []) {
      const key = tokens(term).join(' ');
      if (!key || !/\p{L}/u.test(key)) continue;
      set.add(key);
      max = Math.max(max, key.split(' ').length);
    }
    return { set, max };
  }

  // Count distinct phrases from the set found in the word list
  function countPhrases(list, set, max) {
    if (!set.size) return 0;
    const found = new Set();
    for (let i = 0; i < list.length; i++) {
      let key = '';
      for (let n = 1; n <= max && i + n <= list.length; n++) {
        key = n === 1 ? list[i] : key + ' ' + list[i + n - 1];
        if (set.has(key)) found.add(key);
      }
    }
    return found.size;
  }

  // One compiled regex for long strong terms matched inside squashed text (e.g. "bigtitsporn")
  function compoundRegex(list) {
    const parts = new Set();
    for (const term of list || []) {
      const s = tokens(term).join('');
      if (s.length >= 6 && /\p{L}/u.test(s)) parts.add(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
    return parts.size ? new RegExp([...parts].join('|')) : null;
  }

  // keywords = { strong: {en, fa, finglish}, contextual: {en, fa, finglish} }
  function createMatcher(keywords) {
    const kw = keywords || {};
    const strongList = [...(kw.strong?.en || []), ...(kw.strong?.fa || []), ...(kw.strong?.finglish || [])];
    const ctxList = [...(kw.contextual?.en || []), ...(kw.contextual?.fa || []), ...(kw.contextual?.finglish || [])];
    const strong = phraseSet(strongList);
    const ctx = phraseSet(ctxList);
    const compound = compoundRegex(strongList);

    return {
      size: strong.set.size + ctx.set.size,
      // Returns { strong, contextual } hit counts for the given text
      score(text) {
        const list = tokens(text);
        let s = countPhrases(list, strong.set, strong.max);
        if (compound && compound.test(list.join(''))) s += 1;
        return { strong: s, contextual: countPhrases(list, ctx.set, ctx.max) };
      }
    };
  }

  return { tokens, decodeUrl, createMatcher };
})();
