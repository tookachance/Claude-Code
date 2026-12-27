// Service worker: opens the listing tabs, injects the adapters and passes them their data.
// Each tab has one job in chrome.storage.session under "job:<tabId>", so nothing is lost when
// Chrome puts this worker to sleep.
import { PLATFORMS, PLATFORM_IDS } from './lib/platforms.js';
import { formatFor } from './lib/format.js';
import { getPhotos } from './lib/db.js';
import { getItem, saveItem } from './lib/store.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

const loadSelectors = async () => (await fetch(chrome.runtime.getURL('selectors.json'))).json();

const jobKey = (tabId) => `job:${tabId}`;
const getJob = async (tabId) => (await chrome.storage.session.get(jobKey(tabId)))[jobKey(tabId)];
const setJob = (tabId, job) => chrome.storage.session.set({ [jobKey(tabId)]: job });

// Page-load events and progress reports arrive at the same time, so job changes go one after another.
let lastChange = Promise.resolve();
function changeJob(tabId, changes) {
  const run = async () => {
    const job = await getJob(tabId);
    if (!job) return undefined;
    const next = { ...job, ...changes(job) };
    await setJob(tabId, next);
    return next;
  };
  lastChange = lastChange.then(run, run);
  return lastChange;
}

const isListingPage = (url, patterns) => patterns.some((p) => new RegExp(p).test(url ?? ''));

async function openPlatforms(itemId, platforms) {
  const item = await getItem(itemId);
  if (!item) throw new Error('That item is no longer saved.');
  const selectors = await loadSelectors();
  const photoCount = (await getPhotos(itemId)).length;

  // Drop results from earlier runs of this item so the panel only shows the new tabs.
  const session = await chrome.storage.session.get(null);
  const old = Object.keys(session).filter((k) => k.startsWith('job:') && session[k].itemId === itemId);
  await chrome.storage.session.remove(old);

  const chosen = PLATFORM_IDS.filter((p) => platforms.includes(p));
  const listed = { ...item.listed };
  for (const p of chosen) listed[p] ??= { link: '' };
  await saveItem({ ...item, listed });

  for (const [i, platform] of chosen.entries()) {
    const site = selectors[platform];
    const payload = formatFor(platform, item);
    payload.photoCount = Math.min(photoCount, payload.photoMax);
    const tab = await chrome.tabs.create({ url: site.createUrl, active: i === 0 });
    await setJob(tab.id, {
      itemId, platform, payload,
      label: PLATFORMS[platform].label,
      listingPages: site.listingPages,
      selectors: site.fields,
      state: 'opening',
      fields: [],
      formFilled: false,
      draftKey: null,
    });
    // The page may have finished loading before the job was saved.
    const now = await chrome.tabs.get(tab.id);
    if (now.status === 'complete') await pageLoaded(tab.id, now.url);
  }
}

/** Works out what a tab's current URL means for its job. */
const updateState = (tabId, url) =>
  changeJob(tabId, (j) => {
    if (j.state === 'done') return {};
    if (isListingPage(url, j.listingPages)) return { state: 'filling' };
    // Before filling this is usually a sign-in page; afterwards it means you published or left.
    return { state: j.formFilled ? 'done' : 'waiting' };
  });

async function pageLoaded(tabId, url) {
  const job = await updateState(tabId, url);
  if (job?.state !== 'filling') return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/engine.js', 'content/banner.js', `adapters/${job.platform}.js`],
    });
  } catch (e) {
    console.warn(`Could not start on ${job.label}:`, e);
    await changeJob(tabId, () => ({ state: 'failed' })); // reloading the tab tries again
  }
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'complete' || (change.url && tab.status === 'complete')) pageLoaded(tabId, tab.url);
  else if (change.url) updateState(tabId, change.url); // notice leaving the form right away
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(jobKey(tabId)));

async function photoAsBase64(tabId, index) {
  const job = await getJob(tabId);
  const photo = job && (await getPhotos(job.itemId))[index];
  if (!photo) return { error: 'photo not found' };
  const bytes = new Uint8Array(await photo.blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: photo.name, type: photo.type, base64: btoa(binary) };
}

const HANDLERS = {
  // From the side panel
  OPEN_PLATFORMS: (msg) => openPlatforms(msg.itemId, msg.platforms).then(() => ({ ok: true })),
  // From listing tabs
  GET_JOB: (_msg, tabId) => getJob(tabId),
  GET_PHOTO: (msg, tabId) => photoAsBase64(tabId, msg.index),
  REPORT: (msg, tabId) =>
    changeJob(tabId, () => ({ fields: msg.fields, formFilled: msg.formFilled, draftKey: msg.draftKey })).then(() => null),
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const handler = HANDLERS[msg?.type];
  if (!handler) return false;
  if (msg.type === 'OPEN_PLATFORMS' && !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
  handler(msg, sender.tab?.id).then(reply, (e) => reply({ error: e.message }));
  return true; // reply later
});
