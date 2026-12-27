import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { formatFor, stripHashtags, truncate, parsePrice, parseHashtags } from '../clothing-crosslister/lib/format.js';
import { parseJson, parseCsv, parseCondition } from '../clothing-crosslister/lib/importer.js';
import { PLATFORM_IDS, PLATFORMS, CONDITIONS, parseListingLink } from '../clothing-crosslister/lib/platforms.js';
import { toDelist } from '../clothing-crosslister/lib/store.js';

const root = new URL('../clothing-crosslister/', import.meta.url);
const item = {
  title: 'Vintage Levi 501', description: 'Great jeans #vintage\n\nsize #8 tag', brand: "Levi's",
  price: 45, condition: 'Like New', hashtags: ['denim', 'levis', '501', 'y2k', 'blue'],
};

test('every platform gets the same price', () => {
  for (const price of [45, 45.5]) {
    const prices = PLATFORM_IDS.map((p) => formatFor(p, { ...item, price }).price);
    assert.equal(new Set(prices).size, 1);
    assert.equal(Number(prices[0]), price);
  }
});

test('Poshmark strips hashtags but keeps "size #8", and truncates the title', () => {
  const out = formatFor('poshmark', { ...item, title: 'word '.repeat(30) });
  assert.equal(out.description, 'Great jeans\n\nsize #8 tag');
  assert.ok(out.title.length <= 80 && out.title.endsWith('word'));
  assert.equal(out.photoMax, 16);
});

test('Depop has title first, max 5 hashtags, max 1,000 characters and 8 photos', () => {
  const out = formatFor('depop', { ...item, description: 'lorem ipsum '.repeat(200) + '#extra' });
  assert.ok(out.description.length <= 1000);
  assert.ok(out.description.startsWith('Vintage Levi 501\n\n'));
  assert.ok(out.description.endsWith('#denim #levis #501 #y2k #blue'));
  assert.equal(out.description.match(/#/g).length, 5);
  assert.equal(out.photoMax, 8);
});

test('Vinted and eBay rules', () => {
  const labels = CONDITIONS.map((condition) => formatFor('vinted', { ...item, condition }).condition[0]);
  assert.deepEqual(labels, ['New with tags', 'Very good', 'Good', 'Satisfactory']);
  assert.equal(formatFor('vinted', item).photoMax, 20);
  assert.equal(formatFor('ebay', { ...item, title: 'x'.repeat(100) }).title.length, 80);
});

test('text helpers', () => {
  assert.equal(truncate('abc', 80), 'abc');
  assert.equal(truncate('x'.repeat(79) + '😀', 80), 'x'.repeat(79));
  assert.equal(stripHashtags('#a #b hello'), 'hello');
  assert.deepEqual(parseHashtags('#Denim, denim  #y2k'), ['Denim', 'y2k']);
  assert.equal(parsePrice('$1,045.50'), 1045.5);
  for (const bad of ['', '0', '-4', 'abc', '4.555', null]) assert.equal(parsePrice(bad), null);
});

test('JSON import: code fences, aliases and warnings', () => {
  const [{ item: a, warnings }] = parseJson('```json\n{"Title":"A","price":"$45","condition":"New with tags","tags":"#a #b","platforms":["Depop"]}\n```');
  assert.equal(a.price, 45);
  assert.equal(a.condition, 'NWT');
  assert.deepEqual(a.hashtags, ['a', 'b']);
  assert.deepEqual(a.platforms, ['depop']);
  assert.deepEqual(warnings, []);
  assert.equal(parseJson('{"title":"A","price":"x","condition":"weird"}')[0].warnings.length, 2);
  assert.throws(() => parseJson('nope'), /not valid JSON/);
  assert.throws(() => parseJson('[1]'), /Expected one item/);
  assert.equal(parseCondition('Pre-owned - Excellent'), 'Like New');
});

test('sample files import cleanly', () => {
  const read = (f) => readFileSync(new URL(`../examples/${f}`, import.meta.url), 'utf8');
  assert.deepEqual(parseJson(read('item.json'))[0].warnings, []);
  const rows = parseCsv(read('items.csv'));
  assert.equal(rows.length, 2);
  assert.match(rows[0].item.description, /leg\.\nWaist/);
  assert.match(rows[1].item.description, /"Nike Sportswear"/);
  assert.throws(() => parseCsv('a,b\n1,2'), /title/);
});

test('listing links must belong to the platform', () => {
  assert.equal(parseListingLink('ebay', 'www.ebay.com/itm/1'), 'https://www.ebay.com/itm/1');
  for (const bad of ['javascript:alert(1)//ebay.com', 'https://notebay.com/x', 'https://ebay.com.evil.io', 'hello world', '']) {
    assert.equal(parseListingLink('ebay', bad), null, bad);
  }
});

test('delist reminder leaves out the sold platform and finished ones', () => {
  const listed = { poshmark: {}, depop: {}, vinted: {} };
  assert.deepEqual(toDelist({ listed, sold: null }), []);
  assert.deepEqual(toDelist({ listed, sold: { platform: 'depop', delisted: ['vinted'] } }), ['poshmark']);
});

test('selectors.json matches the adapters and its own URLs', () => {
  const selectors = JSON.parse(readFileSync(new URL('selectors.json', root), 'utf8'));
  for (const p of PLATFORM_IDS) {
    const { createUrl, listingPages, fields } = selectors[p];
    assert.ok(listingPages.some((r) => new RegExp(r).test(createUrl)), p);
    const src = readFileSync(new URL(`adapters/${p}.js`, root), 'utf8');
    const keys = [...src.matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
    assert.deepEqual([...keys].sort(), Object.keys(fields).filter((k) => !k.startsWith('_')).sort(), p);
    assert.ok(PLATFORMS[p]);
  }
});

test('page code only clicks through safeClick and never submits', () => {
  const files = [...readdirSync(new URL('adapters/', root)).map((f) => `adapters/${f}`), 'content/engine.js', 'content/banner.js'];
  const all = files.map((f) => readFileSync(new URL(f, root), 'utf8')).join('\n');
  assert.equal(all.match(/\.click\(\)/g).length, 1);
  assert.doesNotMatch(all, /\.submit\(|requestSubmit|key: 'Enter'/);
});
