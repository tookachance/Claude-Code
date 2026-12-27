// Turns one item into the exact text each platform receives. Pure functions, no browser APIs.
import { PLATFORMS, LIMITS } from './platforms.js';

// A hashtag must start with a letter, so "size #8" is left alone.
const HASHTAG = /(^|\s)#(\p{L}[\p{L}\p{N}_]*)/gu;

/** Cuts at a word boundary when one is reasonably close to the limit. */
export function truncate(text, max) {
  const chars = String(text ?? '').trim();
  if (!max || chars.length <= max) return chars;
  let cut = chars.slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1); // never split an emoji
  if (/\S/.test(chars[max])) {
    const space = cut.search(/\s\S*$/);
    if (space > max * 0.7) cut = cut.slice(0, space);
  }
  return cut.trimEnd();
}

export function stripHashtags(text) {
  return String(text ?? '')
    .replace(HASHTAG, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Accepts "#a #b", "a, b" or an array. Returns unique tags without the "#". */
export function parseHashtags(input) {
  const parts = Array.isArray(input) ? input : String(input ?? '').split(/[\s,]+/);
  const seen = new Set();
  const tags = [];
  for (const part of parts) {
    const tag = String(part).replace(/[^\p{L}\p{N}_]/gu, '');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

/** "$1,045.50" -> 1045.5. Returns null when it is not a positive price. */
export function parsePrice(input) {
  const cleaned = String(input ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 ? n : null;
}

export function priceText(price) {
  return Number.isInteger(price) ? String(price) : price.toFixed(2);
}

export function formatFor(platform, item) {
  const rules = PLATFORMS[platform];
  const title = truncate(item.title, rules.titleMax ?? LIMITS.title);
  let description = String(item.description ?? '').trim();

  if (rules.stripHashtags) description = stripHashtags(description);

  if (rules.hashtagMax) {
    // Tags already typed in the description count towards the limit, so collect them all first.
    const inline = [...description.matchAll(HASHTAG)].map((m) => m[2]);
    const tags = parseHashtags([...parseHashtags(item.hashtags), ...inline])
      .slice(0, rules.hashtagMax)
      .map((t) => `#${t}`)
      .join(' ');
    let body = stripHashtags(description);
    if (rules.titleInDescription) body = [title, body].filter(Boolean).join('\n\n');
    // Shorten the body, never the hashtags.
    body = truncate(body, rules.descriptionMax - (tags ? tags.length + 2 : 0));
    description = [body, tags].filter(Boolean).join('\n\n');
  } else if (rules.descriptionMax) {
    description = truncate(description, rules.descriptionMax);
  }

  return {
    title: rules.stripHashtags ? stripHashtags(title) : title,
    description,
    brand: String(item.brand ?? '').trim(),
    price: priceText(item.price),
    condition: rules.conditions[item.condition] ?? [],
    size: String(item.size ?? '').trim(),
    color: String(item.color ?? '').trim(),
    category: String(item.category ?? '').trim(),
    photoMax: rules.photoMax,
  };
}
