// Unit tests for the text matcher (src/lib/text.js) against the real word list.
// Usage: node tools/test-matcher.mjs
// Test terms are read from src/database.json so no explicit words live in this file.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const load = (file) => readFileSync(srcDir + file, 'utf8');

const HGText = new Function(`${load('lib/text.js')}\nreturn HGText;`)();
const db = JSON.parse(load('database.json'));

const matcher = HGText.createMatcher(db.keywords);
const strong = [...db.keywords.strong.en, ...db.keywords.strong.fa, ...db.keywords.strong.finglish];
const contextual = [...db.keywords.contextual.en, ...db.keywords.contextual.fa, ...db.keywords.contextual.finglish];

const oneWord = (list, minLen = 4) => list.find((t) => !t.includes(' ') && t.length >= minLen && /^[a-z]+$/.test(t));
const phrase = (list) => list.find((t) => t.includes(' ') && t.length >= 6);

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}\n     ${err.message}`);
    process.exitCode = 1;
  }
}

test('database has the expected shape', () => {
  assert.equal(db.schemaVersion, 2);
  assert.ok(db.keywords.strong.en.length > 100);
  assert.ok(db.keywords.strong.fa.length > 100);
  assert.ok(db.keywords.strong.finglish.length > 50);
  assert.ok(db.keywords.contextual.en.length > 50);
  assert.ok(db.domains.length > 100);
  assert.ok(Array.isArray(db.allowDomains));
});

test('domains are normalized, unique and never collide with the allow list', () => {
  const seen = new Set();
  for (const domain of db.domains) {
    assert.equal(domain, domain.toLowerCase(), `${domain} is not lowercase`);
    assert.ok(!domain.startsWith('www.'), `${domain} still has www.`);
    assert.ok(domain.includes('.'), `${domain} is not a domain`);
    assert.ok(!seen.has(domain), `${domain} is duplicated`);
    seen.add(domain);
  }
  for (const domain of db.allowDomains) assert.ok(!seen.has(domain), `${domain} is both blocked and allowed`);
});

test('matcher size equals the number of distinct terms', () => {
  const count = (list) => new Set(list.map((t) => HGText.tokens(t).join(' ')).filter(Boolean)).size;
  assert.equal(matcher.size, count(strong) + count(contextual));
});

test('a strong term scores one strong hit', () => {
  const term = oneWord(strong);
  const s = matcher.score(`some prefix ${term} suffix`);
  assert.equal(s.strong, 1);
  assert.equal(s.contextual, 0);
});

test('a multi-word strong term is matched as a phrase', () => {
  const term = phrase(strong);
  assert.ok(term, 'no multi-word strong term in the list');
  assert.ok(matcher.score(term).strong >= 1);
});

test('one contextual term is not enough, two are', () => {
  const [a, b] = [oneWord(contextual, 3), contextual.filter((t) => !t.includes(' ')).slice(5, 9)];
  const other = b.find((t) => t !== a);
  assert.equal(matcher.score(a).contextual, 1);
  assert.equal(matcher.score(`${a} and ${other}`).contextual, 2);
});

test('neutral text scores nothing', () => {
  const s = matcher.score('The history of the internet, a short introduction for students');
  assert.deepEqual(s, { strong: 0, contextual: 0 });
});

test('leet digits inside a word are decoded', () => {
  const term = oneWord(strong).replace(/o/g, '0').replace(/i/g, '1').replace(/e/g, '3');
  assert.ok(/[013]/.test(term), 'term has no leet-able letter');
  assert.equal(matcher.score(term).strong, 1);
});

test('zero-width characters inside a word are ignored', () => {
  const term = oneWord(strong);
  const hidden = term.slice(0, 2) + '\u200c' + term.slice(2) + '\u200f';
  assert.equal(matcher.score(hidden).strong, 1);
});

test('spaced-out letters are joined again', () => {
  const term = oneWord(strong, 4);
  assert.equal(matcher.score(term.split('').join(' ')).strong, 1);
});

test('Arabic letter forms are mapped to Persian ones', () => {
  const term = db.keywords.strong.fa.find((t) => /[\u06cc\u06a9]/.test(t));
  assert.ok(term, 'no Persian term to test with');
  const arabic = term.replace(/\u06cc/g, '\u064a').replace(/\u06a9/g, '\u0643').replace(/\u0647/g, '\u0629');
  assert.notEqual(arabic, term);
  assert.ok(matcher.score(arabic).strong >= 1);
});

test('compound terms are found inside squashed text', () => {
  const term = oneWord(strong, 6);
  assert.equal(matcher.score(`xx${term}yy`).strong, 1);
});

test('percent-encoded URLs are decoded twice', () => {
  const term = oneWord(strong);
  const url = `https://example.com/?q=${encodeURIComponent(encodeURIComponent(term))}`;
  assert.ok(HGText.decodeUrl(url).includes(term));
  assert.equal(matcher.score(HGText.decodeUrl(url)).strong, 1);
});

test('tokens lowercases and strips punctuation', () => {
  assert.deepEqual(HGText.tokens('Hello, World!'), ['hello', 'world']);
});

console.log(`\n${passed} matcher tests passed`);
