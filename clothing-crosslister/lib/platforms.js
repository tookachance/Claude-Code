// Per-platform rules that are NOT page selectors (those are in selectors.json).
export const PLATFORM_IDS = ['poshmark', 'depop', 'vinted', 'ebay'];

export const CONDITIONS = ['NWT', 'Like New', 'Good', 'Fair'];

export const PLATFORMS = {
  poshmark: {
    label: 'Poshmark',
    titleMax: 80,
    photoMax: 16,
    stripHashtags: true,
    linkHosts: ['poshmark.com', 'posh.mk'],
    // First label is what you see in the banner; the rest are tried if the site words it differently.
    conditions: {
      NWT: ['New With Tags (NWT)', 'New With Tags', 'NWT'],
      'Like New': ['Like New'],
      Good: ['Good'],
      Fair: ['Fair'],
    },
  },
  depop: {
    label: 'Depop',
    descriptionMax: 1000, // includes the title line and hashtags
    photoMax: 8,
    hashtagMax: 5,
    titleInDescription: true, // Depop has no title field
    linkHosts: ['depop.com'],
    conditions: {
      NWT: ['Brand new'],
      'Like New': ['Like new'],
      Good: ['Used - Good', 'Good'],
      Fair: ['Used - Fair', 'Fair'],
    },
  },
  vinted: {
    label: 'Vinted',
    photoMax: 20,
    linkHosts: ['vinted.com'],
    conditions: {
      NWT: ['New with tags', 'New'],
      'Like New': ['Very good'],
      Good: ['Good'],
      Fair: ['Satisfactory'],
    },
  },
  ebay: {
    label: 'eBay',
    titleMax: 80,
    photoMax: 24,
    linkHosts: ['ebay.com', 'ebay.us'],
    conditions: {
      NWT: ['New with tags'],
      'Like New': ['Pre-owned - Excellent'],
      Good: ['Pre-owned - Good'],
      Fair: ['Pre-owned - Fair'],
    },
  },
};

export const LIMITS = { title: 80, photos: 16, hashtags: 5 };

/** Returns a normalized https URL if it belongs to the platform, else null. */
export function parseListingLink(platform, text) {
  let url;
  try {
    const raw = String(text).trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const ok = PLATFORMS[platform].linkHosts.some(
    (h) => url.hostname === h || url.hostname.endsWith(`.${h}`)
  );
  if (!ok) return null;
  url.protocol = 'https:';
  return url.href;
}
