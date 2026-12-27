import { PLATFORMS, PLATFORM_IDS, CONDITIONS, LIMITS, parseListingLink } from '../lib/platforms.js';
import { parseHashtags, parsePrice, priceText } from '../lib/format.js';
import { parseJson, parseCsv } from '../lib/importer.js';
import { getPhotos, putPhotos, deletePhotos } from '../lib/db.js';
import { listItems, getItem, saveItem, deleteItem, getDraft, saveDraft, toDelist } from '../lib/store.js';

const $ = (id) => document.getElementById(id);
const h = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c !== null && c !== undefined));
  return el;
};
const button = (text, onclick, props = {}) => h('button', { type: 'button', textContent: text, onclick, ...props });

const TEXT_FIELDS = ['title', 'description', 'brand', 'size', 'color', 'category', 'hashtags', 'condition', 'price'];

// ---- form state -------------------------------------------------------------------------------
let itemId = crypto.randomUUID();
let photos = [];
let queue = [];

$('condition').append(...CONDITIONS.map((c) => h('option', { value: c, textContent: c })));
$('platforms').append(
  ...PLATFORM_IDS.map((p) =>
    h('label', {}, h('input', { type: 'checkbox', name: 'platform', value: p, checked: true }), PLATFORMS[p].label))
);

const chosenPlatforms = () => [...document.querySelectorAll('[name="platform"]:checked')].map((c) => c.value);
const rawForm = () => Object.fromEntries(TEXT_FIELDS.map((f) => [f, $(f).value]));

function setForm(values, platforms) {
  for (const f of TEXT_FIELDS) $(f).value = values[f] ?? '';
  if (platforms) for (const c of document.querySelectorAll('[name="platform"]')) c.checked = platforms.includes(c.value);
  clearErrors();
  updateHints();
}

/** Item fields -> strings for the inputs. */
const toInputs = (item) => ({
  ...item,
  price: item.price ? priceText(item.price) : '',
  hashtags: (item.hashtags ?? []).map((t) => `#${t}`).join(' '),
});

let draftTimer;
function draftChanged() {
  updateHints();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 300);
}
const persistDraft = () => saveDraft({ itemId, form: rawForm(), platforms: chosenPlatforms() });

function updateHints() {
  $('title-count').textContent = `${$('title').value.length}/${LIMITS.title}`;
  const price = parsePrice($('price').value);
  const platforms = chosenPlatforms();
  $('price-hint').hidden = !(platforms.includes('poshmark') && price && !Number.isInteger(price));

  // Tell the seller when Depop will cut text.
  const text = rawForm();
  const full = [text.title, text.description].join('\n\n').length + parseHashtags(text.hashtags).join(' #').length;
  const max = PLATFORMS.depop.descriptionMax;
  $('depop-hint').hidden = !(platforms.includes('depop') && full > max);
  $('depop-hint').textContent = `Depop allows ${max} characters including title and hashtags, so the end of this will be cut there.`;
}

// ---- photos -----------------------------------------------------------------------------------
// Sites reliably accept JPEG and PNG. Anything else Chrome can open is converted to JPEG.
async function toPhoto(file) {
  if (['image/jpeg', 'image/png'].includes(file.type)) return { name: file.name, type: file.type, blob: file };
  const bitmap = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  return { name: `${file.name.replace(/\.[^.]+$/, '')}.jpg`, type: 'image/jpeg', blob };
}

async function addPhotos(files) {
  const problems = [];
  const added = [];
  for (const file of files) {
    if (photos.length + added.length >= LIMITS.photos) {
      problems.push(`Only ${LIMITS.photos} photos fit. The rest were not added.`);
      break;
    }
    try {
      added.push(await toPhoto(file));
    } catch {
      problems.push(/\.hei[cf]$/i.test(file.name)
        ? `${file.name}: Chrome cannot open HEIC. Export it as JPEG first.`
        : `${file.name} is not an image Chrome can open.`);
    }
  }
  photos = [...photos, ...added];
  await photosChanged();
  showMessage('form-msg', problems.join('\n'), 'bad');
}

async function photosChanged() {
  renderPhotos();
  await putPhotos(itemId, photos);
  await persistDraft();
}

let thumbUrls = [];
function renderPhotos() {
  thumbUrls.forEach((u) => URL.revokeObjectURL(u));
  thumbUrls = photos.map((p) => URL.createObjectURL(p.blob));
  $('photo-count').textContent = `${photos.length}/${LIMITS.photos}`;
  const move = (i, to) => {
    photos.splice(to, 0, ...photos.splice(i, 1));
    photosChanged();
  };
  $('thumbs').replaceChildren(
    ...photos.map((p, i) =>
      h('li', {},
        h('img', { src: thumbUrls[i], alt: `Photo ${i + 1}: ${p.name}` }),
        h('div', {},
          button('‹', () => move(i, i - 1), { disabled: i === 0, ariaLabel: `Move photo ${i + 1} earlier` }),
          button('×', () => { photos.splice(i, 1); photosChanged(); }, { ariaLabel: `Remove photo ${i + 1}` }),
          button('›', () => move(i, i + 1), { disabled: i === photos.length - 1, ariaLabel: `Move photo ${i + 1} later` }))))
  );
}

$('photo-add').onclick = () => $('photo-file').click();
$('photo-file').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  await addPhotos(files);
};
// Accept drops anywhere on the panel, so a near miss does not navigate away from the form.
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  if (!$('view-listing').hidden && e.dataTransfer.files.length) addPhotos([...e.dataTransfer.files]);
});

// ---- messages and validation --------------------------------------------------------------------
function showMessage(id, text, tone = '') {
  $(id).textContent = text;
  $(id).className = `msg ${tone}`;
  $(id).hidden = !text;
}

function clearErrors() {
  for (const f of TEXT_FIELDS) $(f).removeAttribute('aria-invalid');
  showMessage('form-msg', '');
}

/** Returns the item, or null after showing what is wrong. */
function readForm({ toList }) {
  clearErrors();
  const form = rawForm();
  const price = parsePrice(form.price);
  const problems = [];
  const need = (field, ok, text) => {
    if (ok) return;
    $(field).setAttribute('aria-invalid', 'true');
    problems.push([field, text]);
  };
  need('title', form.title.trim(), 'Add a title.');
  if (toList) need('description', form.description.trim(), 'Add a description.');
  need('price', price !== null, 'Enter a price like 45 or 45.50.');
  if (toList) need('condition', form.condition, 'Choose a condition.');
  const hashtags = parseHashtags(form.hashtags);
  need('hashtags', hashtags.length <= LIMITS.hashtags, `Use at most ${LIMITS.hashtags} hashtags.`);
  if (toList && !chosenPlatforms().length) problems.push(['open', 'Choose at least one site.']);
  if (problems.length) {
    showMessage('form-msg', problems.map(([, t]) => t).join('\n'), 'bad');
    $(problems[0][0]).focus();
    return null;
  }
  const trimmed = Object.fromEntries(TEXT_FIELDS.map((f) => [f, form[f].trim()]));
  return { ...trimmed, price, hashtags };
}

async function store(fields) {
  const existing = await getItem(itemId);
  const item = {
    createdAt: Date.now(), listed: {}, sold: null,
    ...existing, ...fields, id: itemId, photoCount: photos.length,
  };
  await putPhotos(itemId, photos);
  await saveItem(item);
  return item;
}

$('form').addEventListener('input', draftChanged);
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fields = readForm({ toList: true });
  if (!fields) return;
  $('open').disabled = true;
  try {
    await store(fields);
    const res = await chrome.runtime.sendMessage({ type: 'OPEN_PLATFORMS', itemId, platforms: chosenPlatforms() });
    if (res?.error) throw new Error(res.error);
    if (!photos.length) showMessage('form-msg', 'Opened without photos, because none were added.', 'warn');
  } catch (err) {
    showMessage('form-msg', `Could not open the listing tabs: ${err.message}`, 'bad');
  } finally {
    $('open').disabled = false;
  }
});

$('save').onclick = async () => {
  const fields = readForm({ toList: false });
  if (!fields) return;
  await store(fields);
  showMessage('form-msg', 'Saved to Inventory.');
};

/** Switches the form to another item. Photos of a never-saved draft are thrown away. */
async function switchTo(id, values, platforms) {
  if (id !== itemId && !(await getItem(itemId))) await deletePhotos(itemId);
  itemId = id;
  photos = await getPhotos(id);
  setForm(values, platforms);
  renderPhotos();
  await persistDraft();
  renderJobs();
}

$('new').onclick = async () => {
  const unsaved = !(await getItem(itemId)) && (photos.length || TEXT_FIELDS.some((f) => $(f).value));
  if (unsaved && !confirm('Clear this unsaved item?')) return;
  await switchTo(crypto.randomUUID(), {}, PLATFORM_IDS);
  $('title').focus();
};

// ---- import -------------------------------------------------------------------------------------
async function applyImport({ item, warnings }) {
  // Keep photos you already dropped in, unless the form is showing an item that is already saved.
  if (await getItem(itemId)) await switchTo(crypto.randomUUID(), {});
  setForm(toInputs(item), item.platforms);
  await persistDraft();
  showMessage('import-msg', warnings.length ? warnings.join('\n') : 'Form filled. Add photos and check the details.', warnings.length ? 'warn' : '');
}

async function importText(text, isCsv) {
  try {
    queue = isCsv ? parseCsv(text) : parseJson(text);
  } catch (e) {
    showMessage('import-msg', e.message, 'bad');
    return;
  }
  $('queue').hidden = queue.length < 2;
  $('queue-pick').replaceChildren(
    ...queue.map(({ item }, i) => h('option', { value: i, textContent: `${i + 1}. ${item.title || 'Untitled'}` })));
  await applyImport(queue[0]);
  if (queue.length < 2) $('import').open = false;
}

$('json-fill').onclick = () => importText($('json').value, false);
$('file-import').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const [file] = e.target.files;
  if (file) await importText(await file.text(), /\.csv$/i.test(file.name));
  e.target.value = '';
};
$('queue-pick').onchange = async (e) => {
  const next = queue[e.target.value];
  // Each imported row is its own item, so it must not inherit the previous row's photos.
  // Keep the previous row if you put work into it.
  if (photos.length || (await getItem(itemId))) {
    await store({ ...rawForm(), price: parsePrice($('price').value), hashtags: parseHashtags($('hashtags').value) });
  }
  await switchTo(crypto.randomUUID(), {});
  await applyImport(next);
};

// ---- progress of the open listing tabs --------------------------------------------------------------
async function renderJobs() {
  const session = await chrome.storage.session.get(null);
  const jobs = Object.entries(session)
    .filter(([k, j]) => k.startsWith('job:') && j.itemId === itemId)
    .map(([k, j]) => ({ tabId: Number(k.slice(4)), ...j }));
  $('progress').hidden = !jobs.length;
  const describe = (j) => {
    if (j.state === 'opening') return 'Opening…';
    if (j.state === 'waiting') return 'This is not the listing page. Sign in if asked, then open the site’s sell page in that tab.';
    if (j.state === 'failed') return 'The page did not load. Check your connection, then reload that tab.';
    if (j.state === 'done') return 'You left the listing page. If it is live, paste its link in Inventory.';
    const names = (...s) => j.fields.filter((f) => s.includes(f.status)).map((f) => f.label);
    const parts = [
      ['Filled', names('filled', 'kept')],
      ['Confirm', names('check')],
      ['Not found', names('missing')],
      ['Looking for', names('pending')],
    ].filter(([, n]) => n.length);
    return parts.map(([t, n]) => `${t}: ${n.join(', ')}`).join('. ') || 'Filling…';
  };
  $('jobs').replaceChildren(
    ...jobs.map((j) =>
      h('li', {},
        button(j.label, () => chrome.tabs.update(j.tabId, { active: true }), { className: 'link', title: 'Go to this tab' }),
        h('small', { textContent: describe(j) }))));
}

// ---- inventory --------------------------------------------------------------------------------------
let editing = null; // { id, platform } while a link is being pasted, or { id, selling: true }

async function renderInventory() {
  const items = await listItems();
  $('count').textContent = items.length ? `(${items.length})` : '';
  $('empty').hidden = items.length > 0;
  $('inventory').hidden = !items.length;
  $('inventory').tBodies.length && [...$('inventory').tBodies].forEach((b) => b.remove());
  $('inventory').append(...items.map(itemRows));
  $('inventory').querySelector('.paste input')?.focus();
}

const change = async (id, fn) => {
  const item = await getItem(id);
  if (!item) return;
  fn(item);
  await saveItem(item); // storage.onChanged redraws the table
};
const edit = (state) => { editing = state; renderInventory(); };

function itemRows(item) {
  const link = (p) => item.listed?.[p]?.link;
  const links = h('ul', { className: 'links' }, ...PLATFORM_IDS.map((p) => {
    const name = PLATFORMS[p].label;
    const paste = () => edit({ id: item.id, platform: p });
    return h('li', {}, ...(link(p)
      ? [h('a', { href: link(p), target: '_blank', rel: 'noreferrer', textContent: name }), ' ',
         button('Edit', paste, { className: 'link', ariaLabel: `Edit ${name} link` })]
      : [button(`Add ${name} link`, paste, { className: 'link' })]));
  }));

  const body = h('tbody', {}, h('tr', {},
    h('td', {}, item.title || 'Untitled', item.sold
      ? h('div', { className: 'sold-tag', textContent: `Sold on ${PLATFORMS[item.sold.platform].label}` }) : null),
    h('td', { textContent: item.price ? `$${priceText(item.price)}` : '' }),
    h('td', {}, links)));

  const extra = h('td', { colSpan: 3 });
  body.append(h('tr', { className: 'actions' }, extra));

  if (editing?.id === item.id && editing.platform) extra.append(pasteForm(item, editing.platform, link(editing.platform)));
  if (editing?.id === item.id && editing.selling) {
    extra.append(h('p', { className: 'hint', textContent: 'Where did it sell?' }),
      h('div', { className: 'row' },
        ...PLATFORM_IDS.map((p) => button(PLATFORMS[p].label, async () => {
          editing = null;
          await change(item.id, (i) => { i.sold = { platform: p, at: Date.now(), delisted: [] }; });
        })),
        button('Cancel', () => edit(null))));
    return body;
  }

  if (item.sold) extra.append(...reminder(item));
  extra.append(h('div', { className: 'row' },
    item.sold
      ? button('Undo sold', () => change(item.id, (i) => { i.sold = null; }))
      : button('Mark Sold', () => edit({ id: item.id, selling: true })),
    button('Open in form', async () => {
      await switchTo(item.id, toInputs(item));
      showTab('listing');
    }),
    button('Delete', async () => {
      if (!confirm(`Delete "${item.title}" and its photos from this extension? Live listings are not affected.`)) return;
      await deleteItem(item.id);
      await deletePhotos(item.id);
      if (item.id === itemId) await switchTo(crypto.randomUUID(), {}, PLATFORM_IDS);
    }, { ariaLabel: `Delete ${item.title}` })));
  return body;
}

function pasteForm(item, platform, current) {
  const name = PLATFORMS[platform].label;
  const input = h('input', { value: current ?? '', placeholder: `Paste the ${name} link`, ariaLabel: `${name} link` });
  const err = h('p', { className: 'err', hidden: true });
  const form = h('form', { className: 'paste' }, input, h('button', { type: 'submit', textContent: 'Save' }), button('Cancel', () => edit(null)));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const url = input.value.trim() && parseListingLink(platform, input.value);
    if (url === null) {
      err.textContent = `That is not a ${name} link.`;
      err.hidden = false;
      return;
    }
    editing = null;
    await change(item.id, (i) => {
      // Saving an empty box clears a wrong link; the site stays marked as opened.
      i.listed = { ...i.listed, [platform]: { link: url || '' } };
    });
    renderInventory();
  };
  return h('div', {}, form, err);
}

function reminder(item) {
  const others = Object.keys(item.listed ?? {}).filter((p) => p !== item.sold.platform);
  if (!others.length) return [];
  const left = toDelist(item).length;
  return [h('div', { className: 'remind', role: 'group', ariaLabel: 'Delist reminder' },
    h('p', { textContent: left ? 'Take it down on these sites, then tick them off:' : 'Taken down everywhere else.' }),
    ...others.map((p) => {
      const url = item.listed[p].link;
      const box = h('input', { type: 'checkbox', checked: item.sold.delisted.includes(p) });
      box.onchange = () => change(item.id, (i) => {
        const set = new Set(i.sold.delisted);
        if (box.checked) set.add(p); else set.delete(p);
        i.sold.delisted = [...set];
      });
      return h('label', {}, box, h('span', {}, url
        ? h('a', { href: url, target: '_blank', rel: 'noreferrer', textContent: PLATFORMS[p].label })
        : `${PLATFORMS[p].label} (opened, no link saved)`));
    }))];
}

// ---- tabs and startup -------------------------------------------------------------------------------
function showTab(name) {
  for (const t of ['listing', 'inventory']) {
    $(`view-${t}`).hidden = t !== name;
    $(`tab-${t}`).setAttribute('aria-selected', String(t === name));
  }
}
$('tab-listing').onclick = () => showTab('listing');
$('tab-inventory').onclick = () => showTab('inventory');

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session') renderJobs();
  else if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('item:'))) renderInventory();
});

const draft = await getDraft();
if (draft) {
  itemId = draft.itemId;
  photos = await getPhotos(itemId);
  setForm(draft.form, draft.platforms);
}
renderPhotos();
updateHints();
renderJobs();
renderInventory();
document.body.dataset.ready = 'true';
