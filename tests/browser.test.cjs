// Loads the real extension in Chromium. The four sites are replaced with the mock pages in
// tests/fixtures, so this checks the extension's behaviour, NOT that selectors match the live sites.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const EXT = path.resolve(__dirname, '../clothing-crosslister');
const SHOTS = process.env.SHOTS; // optional folder for screenshots
const fixture = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ITEM = JSON.parse(fs.readFileSync(path.join(__dirname, '../examples/item.json'), 'utf8'));

let server, ctx, panel, base, signedOut = false, noDataAttributes = false;

const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out: ${what} (last: ${last})`);
};
const page = (host) => until(() => ctx.pages().find((p) => p.url().includes(host)), `${host} tab`);
const banner = (p) => p.locator('#clothing-crosslister-banner section');
const settled = (p) => until(async () => /filled,/.test(await banner(p).locator('b').innerText()), `banner on ${p.url()}`);
const shot = (p, name) => SHOTS && p.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
const closeSites = async () => { for (const p of ctx.pages()) if (/^https/.test(p.url())) await p.close(); };

async function newItem(overrides = {}, photos = 10) {
  await panel.locator('#tab-listing').click();
  await panel.locator('#new').click();
  await until(async () => (await panel.inputValue('#title')) === '', 'cleared form');
  if (!(await panel.locator('#json').isVisible())) await panel.locator('#import summary').click();
  await panel.fill('#json', JSON.stringify({ ...ITEM, ...overrides }));
  await panel.click('#json-fill');
  await until(async () => (await panel.inputValue('#title')) === ITEM.title, 'imported form');
  if (photos) {
    await panel.setInputFiles('#photo-file', Array.from({ length: photos }, (_, i) => ({ name: `p${i + 1}.png`, mimeType: 'image/png', buffer: PNG })));
    await until(async () => (await panel.locator('#thumbs li').count()) === Math.min(photos, 16), 'thumbnails');
  }
}

function serve(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const send = (body, type = 'text/html; charset=utf-8') => res.writeHead(200, { 'content-type': type }).end(body);
  const js = { '/react.js': 'react/umd/react.production.min.js', '/react-dom.js': 'react-dom/umd/react-dom.production.min.js' }[url.pathname];
  if (js) return send(fs.readFileSync(path.join(__dirname, '../node_modules', js)), 'text/javascript');
  if (url.hostname === 'poshmark.com' && url.pathname === '/create-listing') {
    if (signedOut) return res.writeHead(302, { location: '/login' }).end();
    const f = fixture('poshmark.html');
    return send(noDataAttributes ? f.replace(/data-(vv-name|test)="\w+"/g, '') : f);
  }
  if (url.pathname.startsWith('/products/create')) return send(fixture('depop.html'));
  if (url.pathname === '/items/new') return send(fixture('vinted.html'));
  if (url.pathname.startsWith('/sl/prelist')) return send(fixture('ebay-prelist.html'));
  if (url.pathname === '/lstng') return send(fixture('ebay-form.html'));
  return send(`<h1>${url.pathname}</h1>`);
}

test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xl-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=mock',
    '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
  server = https.createServer({ key: fs.readFileSync(`${dir}/key.pem`), cert: fs.readFileSync(`${dir}/cert.pem`) }, serve);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  // Every hostname resolves to the mock server, so nothing here can reach the real sites.
  ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium', headless: true, viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server',
      '--ignore-certificate-errors', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  base = `chrome-extension://${new URL(sw.url()).host}`;
  panel = await ctx.newPage();
  panel.on('dialog', (d) => d.accept());
  panel.on('pageerror', (e) => console.error('PANEL ERROR', e));
  await panel.setViewportSize({ width: 380, height: 1000 });
  await panel.goto(`${base}/sidepanel/index.html`);
  await panel.waitForSelector('body[data-ready]');
});
test.after(async () => { await ctx?.close(); server?.closeAllConnections(); server?.close(); });

test('form: validation, photo cap and whole-dollar warning', async () => {
  await panel.click('#open');
  assert.match(await panel.innerText('#form-msg'), /Add a title/);
  await newItem({ price: 45.5 }, 18);
  assert.equal(await panel.innerText('#photo-count'), '16/16');
  assert.match(await panel.innerText('#form-msg'), /Only 16 photos/);
  assert.ok(await panel.isVisible('#price-hint'));
});

test('draft and photos survive closing the panel', async () => {
  await newItem({}, 2);
  await panel.waitForTimeout(500);
  await panel.reload();
  await panel.waitForSelector('body[data-ready]');
  assert.equal(await panel.inputValue('#title'), ITEM.title);
  assert.equal(await panel.locator('#thumbs li').count(), 2);
});

test('fills all four sites at the same price and never publishes', async () => {
  await newItem();
  await shot(panel, 'panel-form.png');
  await panel.click('#open');

  const posh = await page('poshmark.com');
  await settled(posh);
  const val = (p, s) => p.inputValue(s);
  assert.equal(await val(posh, '[data-vv-name=title]'), ITEM.title);
  assert.equal(await val(posh, '[data-vv-name=description]'), ITEM.description);
  assert.equal(await val(posh, '[data-vv-name=listingPrice]'), '45');
  assert.equal(await val(posh, '[data-vv-name=originalPrice]'), '');
  assert.equal(await val(posh, 'header [name=title]'), '');
  assert.equal(await val(posh, '#brand'), "Levi's");
  assert.equal(await posh.innerText('#cond'), 'Good');
  const names = await posh.evaluate(() => photoNames);
  assert.equal(names.length, 10);
  assert.equal(names[0], `p1.png:image/png:${PNG.length}`);
  await shot(posh, 'poshmark-banner.png');

  const depop = await page('depop.com');
  await depop.bringToFront();
  await until(() => depop.evaluate(() => photoNames.length === 8), '8 Depop photos', 20000);
  const text = await val(depop, '#d');
  assert.ok(text.startsWith(ITEM.title) && text.endsWith('#levis #vintage #denim #501 #straightleg'));
  assert.equal(await val(depop, '#p'), '45');
  assert.equal(await val(depop, '#s'), '');

  const vinted = await page('vinted.com');
  await vinted.bringToFront();
  await until(() => vinted.evaluate(() => state.price === '$45.00' && photoNames.length === 10), 'Vinted first pass');
  let state = await vinted.evaluate(() => window.state);
  assert.equal(state.title, ITEM.title);
  assert.equal(state.description, ITEM.description);
  assert.equal(state.brand, '');
  await vinted.click('#cat');
  await until(() => vinted.evaluate(() => window.state.condition === 'Good' && window.state.brand === "Levi's"), 'late Vinted fields');
  await shot(vinted, 'vinted-banner.png');

  const ebay = await page('ebay.com');
  await ebay.bringToFront();
  await until(async () => (await val(ebay, 'input')) === ITEM.title, 'eBay search box');
  await ebay.click('#go');
  await until(() => ebay.evaluate(() => window.photoNames?.length === 10), 'eBay photos');
  assert.equal(await val(ebay, '#t'), ITEM.title);
  assert.equal(await val(ebay, '#p'), '45');
  assert.equal(await val(ebay, '#st'), '');
  assert.equal((await ebay.frameLocator('iframe').locator('body').innerText()).trim(), ITEM.description);
  await settled(ebay);
  await ebay.waitForTimeout(500);
  // eBay keeps drafts: reloading must not attach the photos a second time.
  await ebay.reload();
  await settled(ebay);
  await ebay.waitForTimeout(1500);
  assert.equal(await ebay.evaluate(() => photoNames.length), 0);

  for (const p of [posh, depop, vinted, ebay]) assert.notEqual(await p.evaluate(() => window.published), true, p.url());
  await until(async () => (await panel.locator('#jobs li').count()) === 4, 'progress list');
  await panel.locator('#progress').scrollIntoViewIfNeeded();
  await shot(panel, 'panel-progress.png');
});

test('does not overwrite what you typed', async () => {
  const posh = await page('poshmark.com');
  await posh.bringToFront();
  await posh.fill('[data-vv-name=title]', '');
  await posh.locator('[data-vv-name=title]').pressSequentially('My own title');
  await posh.waitForTimeout(2500);
  assert.equal(await posh.inputValue('[data-vv-name=title]'), 'My own title');
});

test('leaving the form after filling ends the job', async () => {
  const posh = await page('poshmark.com');
  await posh.goto('https://poshmark.com/closet/me');
  await posh.goto('https://poshmark.com/create-listing');
  await posh.waitForTimeout(2000);
  assert.equal(await posh.inputValue('[data-vv-name=title]'), '');
  assert.equal(await posh.locator('#clothing-crosslister-banner').count(), 0);
  await closeSites();
});

test('signed out: waits, then fills once you reach the form. Fallback strategies work', async () => {
  signedOut = true;
  noDataAttributes = true;
  await newItem({ platforms: ['poshmark'] }, 1);
  await panel.click('#open');
  const posh = await page('poshmark.com/login');
  await until(async () => /Sign in if asked/.test(await panel.innerText('#jobs')), 'sign-in hint');
  assert.equal(await posh.locator('#clothing-crosslister-banner').count(), 0);
  signedOut = false;
  await posh.goto('https://poshmark.com/create-listing');
  await settled(posh);
  assert.equal(await posh.inputValue('form [placeholder^="What are"]'), ITEM.title);
  assert.equal(await posh.inputValue('[placeholder^="Listing Price"]'), '45');
  assert.equal(await posh.inputValue('[placeholder^="Original"]'), '');
  // The condition box has nothing left to match on, so it must be reported, not guessed.
  assert.match(await banner(posh).innerText(), /Not found on this page[\s\S]*Condition/);
  await shot(posh, 'poshmark-missing.png');
  noDataAttributes = false;
  await closeSites();
});

test('inventory: paste a link, mark sold, get a delist reminder', async () => {
  await panel.bringToFront();
  await newItem({ platforms: ['poshmark', 'depop'] }, 1);
  await panel.click('#open');
  await page('depop.com');
  await closeSites();
  await panel.click('#tab-inventory');
  const row = panel.locator('#inventory tbody').first();
  await row.getByRole('button', { name: 'Add Depop link' }).click();
  await panel.fill('.paste input', 'https://evil.example/x');
  await panel.click('.paste [type=submit]');
  assert.match(await panel.innerText('.err'), /not a Depop link/);
  await panel.fill('.paste input', 'https://www.depop.com/products/me-levis/');
  await panel.click('.paste [type=submit]');
  await until(async () => (await row.getByRole('link', { name: 'Depop' }).getAttribute('href')) === 'https://www.depop.com/products/me-levis/', 'saved link');
  await row.getByRole('button', { name: 'Mark Sold' }).click();
  await row.getByRole('button', { name: 'Poshmark', exact: true }).click();
  const remind = row.locator('.remind');
  await until(async () => /Take it down/.test(await remind.innerText()), 'reminder');
  assert.match(await remind.innerText(), /Depop/);
  assert.doesNotMatch(await remind.innerText(), /Poshmark/);
  await shot(panel, 'panel-inventory.png');
  await remind.getByRole('checkbox').check();
  await until(async () => /Taken down everywhere/.test(await remind.innerText()), 'finished reminder');
});
