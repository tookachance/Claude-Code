// Parses pasted JSON or an imported CSV into form items. Pure functions, no browser APIs.
import { PLATFORM_IDS, LIMITS } from './platforms.js';
import { parseHashtags, parsePrice } from './format.js';

const ALIASES = {
  title: ['title', 'name', 'itemtitle'],
  description: ['description', 'desc', 'details'],
  brand: ['brand', 'designer'],
  size: ['size'],
  color: ['color', 'colour', 'colors'],
  condition: ['condition'],
  category: ['category', 'department'],
  price: ['price', 'listingprice', 'listprice'],
  hashtags: ['hashtags', 'tags'],
  platforms: ['platforms', 'sites'],
};

const CONDITION_ALIASES = {
  NWT: ['nwt', 'new with tags', 'new with tags nwt', 'brand new', 'new'],
  'Like New': ['like new', 'nwot', 'new without tags', 'excellent', 'very good', 'euc', 'used excellent', 'pre owned excellent'],
  Good: ['good', 'guc', 'used good', 'used', 'pre owned', 'pre owned good'],
  Fair: ['fair', 'satisfactory', 'poor', 'used fair', 'pre owned fair'],
};

export function parseCondition(text) {
  const key = String(text ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (!key) return '';
  return Object.keys(CONDITION_ALIASES).find((c) => CONDITION_ALIASES[c].includes(key)) ?? '';
}

/** Maps one loose object to form fields. Problems are returned as warnings, never thrown. */
export function normalizeItem(raw) {
  const byKey = {};
  for (const [k, v] of Object.entries(raw)) byKey[k.toLowerCase().replace(/[^a-z]/g, '')] = v;
  const pick = (field) => {
    const key = ALIASES[field].find((a) => byKey[a] !== undefined && byKey[a] !== null);
    return key ? byKey[key] : '';
  };
  const text = (field) => {
    const v = pick(field);
    return (Array.isArray(v) ? v.join(', ') : String(v)).trim();
  };

  const warnings = [];
  const item = {
    title: text('title'),
    description: text('description'),
    brand: text('brand'),
    size: text('size'),
    color: text('color'),
    category: text('category'),
    condition: parseCondition(pick('condition')),
    price: parsePrice(pick('price')),
    hashtags: parseHashtags(pick('hashtags')),
  };
  if (item.title.length > LIMITS.title) {
    warnings.push(`Title is ${item.title.length} characters. Sites will get the first ${LIMITS.title} unless you shorten it.`);
  }
  if (text('condition') && !item.condition) warnings.push(`Condition "${text('condition')}" was not recognized. Choose one.`);
  if (text('price') && item.price === null) warnings.push(`Price "${text('price')}" is not a valid amount.`);
  if (item.hashtags.length > LIMITS.hashtags) {
    warnings.push(`Only the first ${LIMITS.hashtags} hashtags were kept.`);
    item.hashtags = item.hashtags.slice(0, LIMITS.hashtags);
  }

  const wanted = pick('platforms');
  if (wanted) {
    const list = (Array.isArray(wanted) ? wanted : String(wanted).split(/[,;|]/)).map((p) => String(p).trim().toLowerCase());
    const known = PLATFORM_IDS.filter((p) => list.includes(p));
    if (known.length) item.platforms = known;
  }
  return { item, warnings };
}

export function parseJson(text) {
  // Copying from a chat often brings along ```json fences.
  const body = String(text).replace(/^\uFEFF/, '').trim().replace(/^```\w*\s*/, '').replace(/\s*```$/, '');
  let data;
  try {
    data = JSON.parse(body);
  } catch (e) {
    throw new Error(`That is not valid JSON (${e.message}).`);
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [data];
  if (!list.length || list.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) {
    throw new Error('Expected one item like {"title": "...", "price": 45}, or a list of them.');
  }
  return list.map(normalizeItem);
}

/** RFC 4180 rows: quoted fields may contain commas, doubled quotes and line breaks. */
export function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row);
      row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('The CSV has a quoted field that is never closed.');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

export function parseCsv(text) {
  const [header, ...rows] = csvRows(text);
  if (!header || !rows.length) throw new Error('The CSV needs a header row and at least one item row.');
  const keys = header.map((h) => h.trim());
  if (!keys.some((k) => ALIASES.title.includes(k.toLowerCase().replace(/[^a-z]/g, '')))) {
    throw new Error('The CSV header row needs a "title" column.');
  }
  return rows.map((r) => normalizeItem(Object.fromEntries(keys.map((k, i) => [k, r[i] ?? '']))));
}
