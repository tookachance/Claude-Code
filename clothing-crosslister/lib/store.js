// Inventory text metadata in chrome.storage.local, one key per item so writes never clobber each other.
//
// item:<id> = { id, title, description, brand, size, color, condition, category, price, hashtags,
//               photoCount, createdAt,
//               listed: { depop: { link: 'https://...' | '' } },     platforms opened or linked
//               sold: null | { platform, at, delisted: ['vinted'] } }
const PREFIX = 'item:';

export async function listItems() {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(PREFIX))
    .map(([, v]) => v)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export const getItem = async (id) => (await chrome.storage.local.get(PREFIX + id))[PREFIX + id];
export const saveItem = (item) => chrome.storage.local.set({ [PREFIX + item.id]: item });
export const deleteItem = (id) => chrome.storage.local.remove(PREFIX + id);

export const getDraft = async () => (await chrome.storage.local.get('draft')).draft;
export const saveDraft = (draft) => chrome.storage.local.set({ draft });

/** Platforms that still need to be taken down after a sale. */
export function toDelist(item) {
  if (!item.sold) return [];
  return Object.keys(item.listed ?? {}).filter(
    (p) => p !== item.sold.platform && !item.sold.delisted.includes(p)
  );
}
