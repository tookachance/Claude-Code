// Shared form-filling engine, injected into listing tabs before the site's adapter.
//
// The adapter lists WHAT to fill; selectors.json says WHERE; this file does the filling.
// It keeps watching the page, so fields that only appear later (for example after you pick
// a category) are filled when they show up.
//
// SAFETY: every click goes through safeClick(), which refuses anything that looks like a
// submit/publish button or a link. Nothing here submits a form or presses Enter.
(() => {
  if (globalThis.XL) return; // already injected into this document

  const TICK_MS = 1000;
  const MISSING_AFTER_MS = 10000; // report "not found" after this, but keep looking
  const REVERIFY_MS = 15000; // sites can wipe values while they finish loading
  const MAX_ATTEMPTS = 4;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) =>
    String(s ?? '').toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'")
      .replace(/\((required|optional)\)|[*:]/g, '').replace(/\s+/g, ' ').trim();
  const number = (s) => parseFloat(String(s ?? '').replace(/[^\d.]/g, ''));

  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v || Date.now() > end) return v || null;
      await sleep(100);
    }
  }

  // ---- what the user has done themselves --------------------------------------------------
  const userTyped = new WeakSet();
  let lastUserAction = 0;
  const watched = new WeakSet();
  function watchUser(doc) {
    if (watched.has(doc)) return;
    watched.add(doc);
    doc.addEventListener('input', (e) => e.isTrusted && userTyped.add(e.target), true);
    for (const type of ['pointerdown', 'keydown']) {
      doc.addEventListener(type, (e) => { if (e.isTrusted) lastUserAction = Date.now(); }, true);
    }
  }

  // ---- finding elements ---------------------------------------------------------------------
  const TEXT_LIKE =
    "input:not([type]), input[type='text'], input[type='number'], input[type='tel'], textarea, [contenteditable='true']";
  const PICKER_LIKE = `${TEXT_LIKE}, select, button, [role='combobox'], [role='button'], [aria-haspopup]`;

  const visible = (el) =>
    el.getClientRects().length > 0 && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden';

  function queryAll(css, cfg) {
    try {
      return [...document.querySelectorAll(css)];
    } catch {
      cfg.badSelector = css;
      return [];
    }
  }

  function labelText(el) {
    const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    const byId = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    return byId || [...(el.labels ?? [])].map((l) => l.textContent).join(' ');
  }

  /** Returns { el, via } for the first match, following the order documented in selectors.json. */
  function find(cfg, kind) {
    if (kind === 'photos') {
      for (const css of cfg.css ?? []) {
        const el = queryAll(css, cfg).find((e) => e.matches("input[type='file']") && !e.disabled);
        if (el) return { el, via: css };
      }
      return null;
    }

    const wanted = kind === 'choice' || kind === 'typeahead' ? PICKER_LIKE : TEXT_LIKE;
    const usable = (el) => visible(el) && !el.disabled && !(kind === 'text' && el.readOnly);

    for (const css of cfg.css ?? []) {
      for (const hit of queryAll(css, cfg)) {
        // Allow a selector for a wrapper: use the control inside it.
        const el = hit.matches(wanted) ? hit : hit.querySelector(wanted);
        if (el && usable(el)) return { el, via: css };
      }
    }

    for (const css of cfg.iframeBody ?? []) {
      for (const frame of queryAll(css, cfg)) {
        let body = null;
        try { body = frame.contentDocument?.body; } catch { /* cross-origin frame */ }
        if (body && visible(frame) && (body.isContentEditable || frame.contentDocument.designMode === 'on')) {
          watchUser(frame.contentDocument);
          return { el: body, via: css };
        }
      }
    }

    // Fallbacks scan the page, so skip site search bars and navigation.
    const pool = [...document.querySelectorAll(wanted)].filter(
      (el) => usable(el) && !el.closest("[role='search'], header, nav")
    );
    const strategies = [
      ['name', (el) => el.getAttribute('name'), false],
      ['ariaLabel', (el) => el.getAttribute('aria-label'), true],
      ['placeholder', (el) => el.getAttribute('placeholder'), true],
      ['label', labelText, true],
    ];
    for (const [key, read, allowContains] of strategies) {
      for (const text of cfg[key] ?? []) {
        const target = norm(text);
        const exact = pool.find((el) => norm(read(el)) === target);
        if (exact) return { el: exact, via: `${key} "${text}"` };
        if (!allowContains) continue;
        // "contains" must be unambiguous: "price" must not pick between item and shipping price.
        const partial = pool.filter((el) => norm(read(el)).includes(target));
        if (partial.length === 1) return { el: partial[0], via: `${key} contains "${text}"` };
      }
    }
    return null;
  }

  // ---- changing elements --------------------------------------------------------------------
  const FORBIDDEN = /\b(publish|submit|post|upload|save|continue|next|checkout|buy|delete)\b|^(list|sell)\b/;

  function safeClick(el) {
    const control = el.closest("button, a, input, [role='button']");
    if (control) {
      const words = norm(`${control.getAttribute('aria-label') ?? ''} ${control.textContent}`);
      const submits = ['submit', 'image'].includes(control.type) && (control.form || control.getAttribute('type'));
      if (submits || control.matches('a[href]') || FORBIDDEN.test(norm(control.textContent)) || FORBIDDEN.test(words)) {
        return false;
      }
    }
    const opts = { bubbles: true, cancelable: true, composed: true, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
    return true;
  }

  const isEditable = (el) => el.isContentEditable || (el.tagName === 'BODY' && el.ownerDocument.designMode === 'on');
  const readText = (el) => (isEditable(el) ? el.innerText : el.value ?? el.textContent);

  function setText(el, text, { blur = true } = {}) {
    if (isEditable(el)) {
      const doc = el.ownerDocument;
      el.replaceChildren();
      text.split('\n').forEach((line, i) => {
        if (i) el.append(doc.createElement('br'));
        if (line) el.append(doc.createTextNode(line));
      });
    } else {
      // React and Vue override .value on the element itself; use the browser's own setter.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text);
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (blur) {
      el.dispatchEvent(new FocusEvent('blur'));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    }
  }

  function matches(field, el) {
    const now = readText(el);
    if (field.numeric) return number(now) === number(field.text);
    const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
    return flat(now) === flat(field.text);
  }

  const visibleOptions = (cfg) =>
    (cfg.optionCss ?? ["[role='option']"]).flatMap((css) => queryAll(css, cfg)).filter(visible);
  const optionLabel = (el) => norm((el.innerText ?? el.textContent).trim().split('\n')[0]);

  /** Waits for options that were not on screen before, and returns the one with an exact label. */
  const newOption = (cfg, before, labels, ms) =>
    waitFor(() => {
      const fresh = visibleOptions(cfg).filter((o) => !before.has(o));
      for (const label of labels) {
        const hit = fresh.find((o) => optionLabel(o) === norm(label));
        if (hit) return hit;
      }
      return null;
    }, ms);

  /** True when the control currently displays one of the labels as a whole line ("Good" is not "Very good"). */
  const shows = (el, labels) => {
    if (!el.isConnected) return false;
    const lines = String(el.value || el.innerText || '').split('\n').map(norm);
    return labels.some((l) => lines.includes(norm(l)));
  };

  // ---- one filler per kind of field. Each returns { status, note } ---------------------------
  async function fillText(field, el) {
    field.text = field.value;
    let note = '';
    if (el.maxLength > 0 && field.text.length > el.maxLength) {
      field.text = field.text.slice(0, el.maxLength).trimEnd();
      note = `Shortened to this site's ${el.maxLength}-character limit`;
    }
    setText(el, field.text);
    await sleep(300);
    const after = find(field.cfg, 'text')?.el;
    if (after && matches(field, after)) return { status: 'filled', note };
    field.attempts++;
    if (field.attempts < MAX_ATTEMPTS) return { status: 'pending' };
    const now = after ? readText(after).trim().slice(0, 30) : '';
    return { status: 'check', note: now ? `The site changed this to "${now}"` : 'The site did not keep the text' };
  }

  async function fillTypeahead(field, el) {
    const cfg = field.cfg;
    if (shows(el, [field.value])) return { status: 'check', note: 'Already entered. Confirm it is right' };
    const before = new Set(visibleOptions(cfg));
    let box = el;
    if (el.readOnly || !el.matches(TEXT_LIKE)) {
      // The control opens a panel that has its own search box.
      const inputs = new Set([...document.querySelectorAll(TEXT_LIKE)].filter(visible));
      if (!safeClick(el)) return { status: 'check', note: 'Pick this yourself' };
      box = await waitFor(
        () => [...document.querySelectorAll(TEXT_LIKE)].find((i) => visible(i) && !i.readOnly && !inputs.has(i)), 1500);
      if (!box) return { status: 'check', note: 'Opened, but no search box appeared. Pick it yourself' };
    }
    box.focus();
    setText(box, field.value, { blur: false });
    const option = await newOption(cfg, before, [field.value], 3500);
    if (option && safeClick(option)) {
      await sleep(300);
      if (shows(el, [field.value])) return { status: 'filled' };
      return { status: 'check', note: 'Picked from the list. Confirm it is right' };
    }
    return { status: 'check', note: 'Typed, but no exact suggestion. Pick the right one' };
  }

  async function fillChoice(field, el) {
    const labels = field.value;
    if (shows(el, labels) && el.tagName !== 'SELECT') return { status: 'filled' };
    if (el.tagName === 'SELECT') {
      const opts = [...el.options];
      const hit = labels.map((l) => opts.find((o) => norm(o.textContent) === norm(l))).find(Boolean);
      if (!hit) return { status: 'check', note: 'No matching choice. Pick it yourself' };
      setText(el, hit.value);
      await sleep(200);
      return el.value === hit.value ? { status: 'filled' } : { status: 'check', note: 'Confirm it is right' };
    }
    if (el.matches('input') && el.value) return { status: 'kept', note: `Already set to "${el.value}"` };
    const before = new Set(visibleOptions(field.cfg));
    if (!safeClick(el)) return { status: 'check', note: 'Pick this yourself' };
    const option = await newOption(field.cfg, before, labels, 2500);
    if (option && safeClick(option)) {
      await sleep(300);
      return shows(el, labels) ? { status: 'filled' } : { status: 'check', note: 'Picked from the list. Confirm it is right' };
    }
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    return { status: 'check', note: 'No matching choice found. Pick it yourself' };
  }

  async function loadPhotos(count) {
    const files = [];
    for (let index = 0; index < count; index++) {
      const p = await chrome.runtime.sendMessage({ type: 'GET_PHOTO', index });
      if (!p?.base64) throw new Error(p?.error ?? 'photo missing');
      const bytes = Uint8Array.from(atob(p.base64), (c) => c.charCodeAt(0));
      files.push(new File([bytes], p.name, { type: p.type }));
    }
    return files;
  }

  async function fillPhotos(field, first) {
    let files;
    try {
      files = await loadPhotos(field.value);
    } catch (e) {
      return { status: 'check', note: `Could not read the saved photos (${e.message})` };
    }
    const give = (input, list) => {
      const dt = new DataTransfer();
      list.forEach((f) => dt.items.add(f));
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const target = find(field.cfg, 'photos')?.el ?? first;
    let sent = 0;
    if (target.multiple) {
      give(target, files);
      sent = files.length;
    } else {
      // One photo per input: walk through the slots, looking again each time the page redraws.
      const used = new WeakSet();
      for (const file of files) {
        const all = [...document.querySelectorAll("input[type='file']")].filter((i) => !i.disabled);
        const input = all.find((i) => !used.has(i) && !i.files.length) ?? (all.length === 1 ? all[0] : null);
        if (!input) break;
        used.add(input);
        give(input, [file]);
        sent++;
        await sleep(700);
      }
    }
    if (sent < files.length) return { status: 'check', sent, note: `Sent ${sent} of ${files.length}. Add the rest by hand` };
    return { status: 'filled', note: `${sent} sent. Check that all thumbnails appear` };
  }

  const FILLERS = { text: fillText, typeahead: fillTypeahead, choice: fillChoice, photos: fillPhotos };

  // ---- a paste-ready description of the page's form, for fixing selectors ----------------------
  function fieldReport(adapter, fields) {
    const attrs = ['type', 'id', 'name', 'data-testid', 'data-test', 'data-vv-name', 'aria-label', 'placeholder', 'role', 'accept'];
    const describe = (el) => {
      const parts = attrs.filter((a) => el.getAttribute(a)).map((a) => `${a}="${el.getAttribute(a)}"`);
      if (el.multiple) parts.push('multiple');
      const label = norm(labelText(el));
      return `<${el.tagName.toLowerCase()} ${parts.join(' ')}>${label ? `  label: ${label}` : ''}${el.matches("input[type='file']") || visible(el) ? '' : '  (hidden)'}`;
    };
    const controls = document.querySelectorAll(
      "input:not([type='hidden']), textarea, select, iframe, [contenteditable='true'], [role='combobox'], button[aria-haspopup]"
    );
    return [
      `Clothing Cross-Lister field report: ${adapter.id}`,
      `Page: ${location.origin}${location.pathname}`,
      '',
      ...fields.map((f) => `${f.key}: ${f.status}${f.via ? ` (matched by ${f.via})` : ''}${f.cfg.badSelector ? ` INVALID SELECTOR: ${f.cfg.badSelector}` : ''}`),
      '',
      'Form controls on the page (no values included):',
      ...[...controls].map(describe),
    ].join('\n');
  }

  // ---- main loop ------------------------------------------------------------------------------
  let started = false;

  async function start(adapter) {
    if (started) return;
    started = true;
    let job;
    try {
      job = await chrome.runtime.sendMessage({ type: 'GET_JOB' });
    } catch { /* extension was reloaded */ }
    if (!job || job.platform !== adapter.id) return;

    watchUser(document);
    const pages = job.listingPages.map((p) => new RegExp(p));
    const onListingPage = () => pages.some((p) => p.test(location.href));
    const draftKey = adapter.draftKey?.() ?? null;
    // Sites that save drafts keep our values across a reload, so do not fill (or attach) twice.
    const resume = adapter.savesDraft && job.formFilled && job.draftKey === draftKey;
    let formFilled = Boolean(job.formFilled);

    const fields = adapter
      .fields(job.payload)
      .filter((f) => (Array.isArray(f.value) ? f.value.length : f.value))
      .map((f) => ({
        ...f,
        cfg: job.selectors[f.key] ?? {},
        status: 'pending',
        note: '',
        attempts: 0,
        ...(resume && !f.step ? job.fields?.find((s) => s.key === f.key) : {}),
      }));
    const active = () => fields.filter((f) => (f.step ? f.step() : !adapter.preStep?.()));
    const manual = () => adapter.manual(job.payload).filter((m) => (m.step ? m.step() : !adapter.preStep?.()));

    let began = Date.now();
    let step = Boolean(adapter.preStep?.());
    let lastReport = '';
    let busy = false;
    let stopped = false;

    const banner = XL.createBanner({
      label: job.label,
      onRetry() {
        began = Date.now();
        for (const f of active()) {
          // Photos that were already sent would be attached twice.
          if (!['filled', 'kept'].includes(f.status) && !f.sent) Object.assign(f, { status: 'pending', attempts: 0, note: '' });
        }
        lastUserAction = 0;
        tick();
      },
      report: () => fieldReport(adapter, fields),
    });

    function publish() {
      const view = active().map(({ key, label, status, note, via, value, kind }) => ({
        key, label, status, note, via,
        hint: Array.isArray(value) ? value[0] : kind === 'photos' ? `${value} photos` : value,
      }));
      const todo = manual();
      const next = JSON.stringify([view, todo]);
      if (next === lastReport) return;
      lastReport = next;
      banner.render({ fields: view, manual: todo, message: adapter.message?.() });
      chrome.runtime.sendMessage({
        type: 'REPORT',
        formFilled,
        draftKey,
        fields: view.map(({ hint, ...rest }) => rest),
      }).catch(stop);
    }

    function stop() {
      stopped = true;
      clearInterval(timer);
      banner.remove();
    }

    async function tick() {
      if (busy || stopped) return;
      if (!onListingPage()) {
        // After the form was filled, leaving means you published or cancelled: never refill.
        if (formFilled) stop(); else banner.hide();
        return;
      }
      busy = true;
      try {
        const nowStep = Boolean(adapter.preStep?.());
        if (nowStep !== step) { step = nowStep; began = Date.now(); }
        for (const field of active()) {
          const hit = () => find(field.cfg, field.kind);
          if (field.status === 'filled') {
            const recent = field.at && Date.now() - field.at < REVERIFY_MS && field.attempts < MAX_ATTEMPTS;
            const el = field.kind === 'text' && recent && hit()?.el;
            if (!el || userTyped.has(el) || matches(field, el)) continue;
            field.attempts++; // the site wiped it; fall through and fill again
          } else if (!['pending', 'missing'].includes(field.status)) continue;

          const found = hit();
          if (!found) {
            if (Date.now() - began > MISSING_AFTER_MS) field.status = 'missing';
            continue;
          }
          const { el, via } = found;
          field.via = via;
          if (userTyped.has(el)) {
            Object.assign(field, { status: 'kept', note: 'You typed here, so it was left alone' });
            continue;
          }
          // Do not open menus while you are clicking around.
          if (['choice', 'typeahead'].includes(field.kind) && Date.now() - lastUserAction < 2000) continue;
          const result = await FILLERS[field.kind](field, el);
          Object.assign(field, { note: '', ...result, at: Date.now() });
          if (!field.step && ['filled', 'check'].includes(field.status)) formFilled = true;
          publish();
        }
        publish();
      } catch (e) {
        console.warn('[Clothing Cross-Lister]', e);
      } finally {
        busy = false;
      }
    }

    const timer = setInterval(tick, TICK_MS);
    // Background tabs are throttled; catch up as soon as you look at the tab.
    document.addEventListener('visibilitychange', tick);
    publish();
    tick();
  }

  globalThis.XL = { start };
})();
