// Builds the two extension packages from src/:
//   dist/chromium/  + dist/history-ghost-<version>-chromium.zip  (Chrome, Edge, Brave, Opera, Vivaldi, Arc, Yandex)
//   dist/firefox/   + dist/history-ghost-<version>-firefox.zip   (Firefox and Firefox-based browsers)
//
// Usage: node tools/build.mjs
// No dependencies. Nothing outside dist/ is written.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');
const distDir = join(root, 'dist');

const baseManifest = JSON.parse(readFileSync(join(srcDir, 'manifest.json'), 'utf8'));
const version = baseManifest.version;

// ---------- file helpers ----------

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const toPosix = (p) => p.split(sep).join('/');

// ---------- manifests ----------

// Firefox runs Manifest V3 background code as an event page (`scripts`), has no
// `minimum_chrome_version`, and needs an add-on id so storage.local is persisted.
function firefoxManifest(m) {
  const out = { ...m };
  delete out.minimum_chrome_version;
  out.background = { scripts: ['lib/api.js', 'lib/text.js', 'background.js'] };
  out.browser_specific_settings = {
    gecko: {
      id: 'history-ghost@hsoofi82.github.io',
      strict_min_version: '115.0'
    }
  };
  return out;
}

// ---------- zip writer (no dependencies) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const dosTime = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
const dosDate = (d) => (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

// files: [{ name, data }] -> Buffer of a standard ZIP archive
function createZip(files) {
  const now = new Date();
  const time = dosTime(now);
  const date = dosDate(now);
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.data);
    const deflated = deflateRawSync(file.data, { level: 9 });
    const useDeflate = deflated.length < file.data.length;
    const body = useDeflate ? deflated : file.data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 file names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, directory, end]);
}

// ---------- build ----------

const sourceFiles = walk(srcDir).sort();
const result = [];

// Sanity checks: everything the manifests point to must exist in the package,
// and the store description must fit the Chrome Web Store limit.
const packed = new Set(sourceFiles.map((full) => toPosix(relative(srcDir, full))));
const referenced = [
  baseManifest.background.service_worker,
  baseManifest.action.default_popup,
  ...Object.values(baseManifest.icons),
  ...Object.values(baseManifest.action.default_icon),
  ...baseManifest.content_scripts.flatMap((script) => script.js),
  ...firefoxManifest(baseManifest).background.scripts
].filter(Boolean);
for (const file of referenced) {
  if (!packed.has(file)) throw new Error(`manifest.json refers to a missing file: ${file}`);
}
if (baseManifest.description.length > 132) {
  throw new Error(`description is ${baseManifest.description.length} characters; the Chrome Web Store allows 132`);
}

for (const target of ['chromium', 'firefox']) {
  const outDir = join(distDir, target);
  mkdirSync(outDir, { recursive: true });

  const zipEntries = [];
  for (const full of sourceFiles) {
    const rel = toPosix(relative(srcDir, full));
    const data = rel === 'manifest.json' && target === 'firefox'
      ? Buffer.from(JSON.stringify(firefoxManifest(baseManifest), null, 2) + '\n', 'utf8')
      : readFileSync(full);

    const dest = join(outDir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    zipEntries.push({ name: rel, data });
  }

  const zipName = `history-ghost-${version}-${target}.zip`;
  const zipPath = join(distDir, zipName);
  const zip = createZip(zipEntries);
  writeFileSync(zipPath, zip);
  result.push({ target, files: zipEntries.length, zipName, bytes: zip.length });
}

for (const r of result) {
  console.log(`${r.target.padEnd(9)} ${String(r.files).padStart(2)} files  ->  dist/${r.zipName}  (${(r.bytes / 1024).toFixed(1)} KB)`);
}
console.log(`version ${version}`);
