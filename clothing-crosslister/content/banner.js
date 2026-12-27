// Floating status box shown on the listing page. Lives in a shadow root so site CSS cannot touch it.
(() => {
  if (XL.createBanner) return;

  const CSS = `
    :host { all: initial; }
    .box { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 320px; max-height: 70vh;
      display: flex; flex-direction: column; background: #fff; color: #1d2433; border: 1px solid #c9cfda;
      border-radius: 10px; box-shadow: 0 8px 28px rgba(20,28,45,.22); font: 13px/1.4 system-ui, sans-serif; }
    .box[hidden], .body[hidden] { display: none; }
    header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; }
    header b { flex: 1; font-size: 14px; }
    .body { overflow: auto; padding: 0 12px 12px; border-top: 1px solid #e6e9ef; }
    h3 { margin: 12px 0 4px; font-size: 12px; font-weight: 600; color: #566076; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: grid; grid-template-columns: 18px 1fr auto; gap: 4px 6px; padding: 4px 0; align-items: start; }
    li small { display: block; color: #566076; overflow-wrap: anywhere; }
    .filled i { color: #13713f; } .todo i { color: #9a5b00; } .missing i { color: #b3261e; } i { font-style: normal; font-weight: 700; }
    button { font: inherit; color: #1d2433; background: #f1f3f7; border: 1px solid #c9cfda; border-radius: 6px; padding: 3px 8px; cursor: pointer; }
    button:hover { background: #e4e8ef; }
    button:focus-visible { outline: 2px solid #2b5fd9; outline-offset: 1px; }
    .msg { margin: 10px 0 0; padding: 8px; background: #eef3ff; border-radius: 6px; }
    .foot { display: flex; gap: 6px; margin-top: 12px; }
    .safe { margin: 10px 0 0; color: #566076; }
  `;

  const h = (tag, props = {}, ...children) => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
    return el;
  };

  async function copy(text, button) {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = h('textarea', { value: text });
      document.body.append(area);
      area.select();
      ok = document.execCommand('copy');
      area.remove();
    }
    const old = button.textContent;
    button.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => { button.textContent = old; }, 1200);
  }

  XL.createBanner = ({ label, onRetry, report }) => {
    const host = h('div', { id: 'clothing-crosslister-banner' });
    const root = host.attachShadow({ mode: 'open' });
    const summary = h('b');
    const body = h('div', { className: 'body' });
    const toggle = h('button', { type: 'button', textContent: 'Hide' });
    toggle.onclick = () => {
      body.hidden = !body.hidden;
      toggle.textContent = body.hidden ? 'Show' : 'Hide';
    };
    const box = h('section', { className: 'box' }, h('header', {}, summary, toggle), body);
    box.setAttribute('aria-label', 'Clothing Cross-Lister status');
    summary.setAttribute('role', 'status');
    root.append(h('style', { textContent: CSS }), box);
    document.documentElement.append(host);

    const row = (cls, icon, name, note, value) => {
      let copyBtn = null;
      if (value) {
        copyBtn = h('button', { type: 'button', textContent: 'Copy' });
        copyBtn.setAttribute('aria-label', `Copy ${name}`);
        copyBtn.onclick = () => copy(value, copyBtn);
      }
      return h('li', { className: cls }, h('i', { textContent: icon }), h('div', {}, name, note ? h('small', { textContent: note }) : null), copyBtn);
    };
    const section = (title, rows) => (rows.length ? [h('h3', { textContent: title }), h('ul', {}, ...rows)] : []);

    return {
      render({ fields, manual, message }) {
        if (!host.isConnected) document.documentElement.append(host);
        box.hidden = false;
        const by = (...s) => fields.filter((f) => s.includes(f.status));
        const done = by('filled', 'kept');
        const check = by('check');
        const missing = by('missing');
        const pending = by('pending');
        const copyable = (f) => (f.key === 'photos' ? '' : f.hint);
        summary.textContent = pending.length
          ? `${label}: filling…`
          : `${label}: ${done.length} filled, ${check.length + missing.length + manual.length} for you`;

        const retry = h('button', { type: 'button', textContent: 'Retry unfilled' });
        retry.onclick = onRetry;
        const rep = h('button', { type: 'button', textContent: 'Copy field report' });
        rep.title = 'Copies a list of the form fields on this page, for fixing selectors.json';
        rep.onclick = () => copy(report(), rep);

        body.replaceChildren(
          ...(message ? [h('p', { className: 'msg', textContent: message })] : []),
          ...section('Filled', done.map((f) => row('filled', '✓', f.label, f.note))),
          ...section('Needs your confirmation', [
            ...check.map((f) => row('todo', '!', f.label, [f.note, f.hint].filter(Boolean).join('. Wanted: '), copyable(f))),
            ...manual.map((m) => row('todo', '!', m.label, [m.value, m.note].filter(Boolean).join('. '), m.value)),
          ]),
          ...section('Not found on this page', missing.map((f) => row('missing', '×', f.label, 'Paste it yourself, or update selectors.json', copyable(f)))),
          ...section('Still looking', pending.map((f) => row('', '…', f.label))),
          h('p', { className: 'safe', textContent: 'Nothing has been published. Review, then use the site’s own button.' }),
          h('div', { className: 'foot' }, retry, rep)
        );
      },
      hide() { box.hidden = true; },
      remove() { host.remove(); },
    };
  };
})();
