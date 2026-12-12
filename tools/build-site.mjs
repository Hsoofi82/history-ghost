// Prepares the landing page for publishing (and for local preview).
//
// The interactive parts of the site use the extension's real code:
//   site/assets/text.js        <- src/lib/text.js      (matcher used by the detector demo)
//   site/assets/database.json  <- src/database.json    (real word and site list)
//   site/assets/popup.js       <- src/popup.js         (real popup logic)
//   site/assets/popup-demo.html <- src/popup.html with a fake `chrome` API instead of lib/api.js
//
// Usage: node tools/build-site.mjs
// The four generated files are listed in .gitignore; run this before opening site/index.html.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const assets = join(root, 'site', 'assets');

mkdirSync(assets, { recursive: true });

const copy = (from, to) => writeFileSync(join(assets, to), readFileSync(join(src, from)));

copy('lib/text.js', 'text.js');
copy('database.json', 'database.json');
copy('popup.js', 'popup.js');

// The preview runs popup.js against assets/chrome-stub.js instead of the real extension API.
const popup = readFileSync(join(src, 'popup.html'), 'utf8');
const marker = '<script src="lib/api.js"></script>';
if (!popup.includes(marker)) throw new Error('src/popup.html no longer loads lib/api.js; update tools/build-site.mjs');
writeFileSync(join(assets, 'popup-demo.html'), popup.replace(marker, '<script src="chrome-stub.js"></script>'));

const db = JSON.parse(readFileSync(join(src, 'database.json'), 'utf8'));
const terms = Object.values(db.keywords).reduce((n, t) => n + t.en.length + t.fa.length + t.finglish.length, 0);
console.log(`site assets ready: text.js, database.json (${terms} terms, ${db.domains.length} sites), popup.js, popup-demo.html`);
