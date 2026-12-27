# Clothing Cross-Lister

A Chrome extension that fills in one clothing item on Poshmark, Depop, Vinted and eBay (US) at the same price, using the accounts you are already signed in to. It has no server, and your data stays in your browser.

**It never publishes.** You review each tab and press the site's own List button.

> **Status:** tested against mock listing pages, not the live sites. The selectors and the four Create Listing URLs are informed guesses until you try them once. Expect to fix a few. See [Fixing a field that does not fill](#fixing-a-field-that-does-not-fill).

## Install

1. Get this repository onto your computer: on GitHub, **Code > Download ZIP**, then unzip it. Keep the folder somewhere permanent, because Chrome runs the extension from it.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the **`clothing-crosslister`** folder, the one that contains `manifest.json`.
5. Click the puzzle-piece icon in the toolbar and pin **Clothing Cross-Lister**. Click its icon to open the side panel.

Needs Chrome 116 or newer. After changing any file, click the reload icon on the extension's card.

## List an item

1. Sign in to each site in Chrome.
2. Fill in the form, or open **Paste JSON or import a CSV**. Try [`examples/item.json`](examples/item.json) or [`examples/items.csv`](examples/items.csv).
3. Drop in up to 16 photos. The first is the cover. Use JPEG or PNG; WebP is converted for you, and iPhone HEIC files must be exported as JPEG first.
4. Click **Open & Fill Selected Platforms**.
5. In each tab, the box at the bottom right shows what was filled, what needs you, and what was not found.
6. Publish each listing yourself, then paste its link under **Inventory**.

Good to know:

- **Vinted:** pick the category first. Brand and condition appear after that and then fill in.
- **eBay:** has two pages. On the first, search, pick a match and choose the condition. The second page is then filled. Choose Buy It Now.
- **Poshmark:** takes whole-dollar prices only, as far as I know, so use a whole number if you want all four to match.
- Anything you type yourself is left alone.

### What each site receives

| | Title | Description | Photos | Condition: NWT / Like New / Good / Fair |
|---|---|---|---|---|
| Poshmark | 80 characters | Hashtags removed | 16 | NWT / Like New / Good / Fair |
| Depop | No title box, so it becomes the first line of the description | 1,000 characters including title and up to 5 hashtags | First 8 | Brand new / Like new / Used - Good / Used - Fair |
| Vinted | 80 characters | As typed | All (site limit 20) | New with tags / Very good / Good / Satisfactory |
| eBay | 80 characters | As typed | All | You choose it on eBay's first page |

Category, size, color and shipping are always left to you, with your values shown and ready to copy.

### JSON format

```json
{
  "title": "Levi's 501 High Rise Straight Jeans",
  "description": "Classic 501s.\nWaist 14 in flat, inseam 28 in.",
  "brand": "Levi's",
  "size": "28",
  "color": "Blue",
  "condition": "Good",
  "category": "Women > Jeans",
  "price": 45,
  "hashtags": ["levis", "vintage", "denim"],
  "platforms": ["poshmark", "depop", "vinted", "ebay"]
}
```

`condition` is `NWT`, `Like New`, `Good` or `Fair`. `platforms` is optional. A list of items also works, and you then choose which one to load. CSV files use the same names as column headers.

## Mark something sold

In **Inventory**, click **Mark Sold** and choose where it sold. You get a checklist of the other sites to take it down from, with links where you saved them.

## Fixing a field that does not fill

All selectors are in [`clothing-crosslister/selectors.json`](clothing-crosslister/selectors.json), with notes at the top.

**Quickest way:** on the listing page, click **Copy field report** in the floating box and paste it to Claude Code with "fix selectors.json for this". It lists the page's form fields without anything you typed.

**By hand:**

1. On the listing page, right-click the field and choose **Inspect**.
2. In the highlighted HTML, look for a stable attribute, in this order: `data-testid`, `name`, `aria-label`, `id`, `placeholder`. Avoid classes like `css-1x2y3z`, which change often.
3. Write it as a selector, for example `input[data-testid='price-input']`.
4. Press Ctrl+F (Cmd+F on Mac) in the Elements panel and paste it. It should match exactly one element.
5. Put it **first** in that field's `css` list in `selectors.json`. Use single quotes inside the selector.
6. Reload the extension in `chrome://extensions`, then use **Open & Fill** again. Tabs that were already open keep the old version.

For photos, the real `<input type="file">` is usually hidden. Search the Elements panel for `input[type='file']`.

If a listing page has moved, change `createUrl`, and `listingPages` if the address no longer matches.

| Problem | Try |
|---|---|
| No box appears on the page | The address probably does not match `listingPages`. Copy the real one from the address bar |
| Text appears, then vanishes | Click **Retry unfilled** |
| Brand says "Pick the right one" | Click the site's suggestion. Many sites ignore typed text until you do |
| Dropdown opens, but nothing is chosen | Update `optionCss`, or the condition names in `lib/platforms.js` |

## How it is organized

```
clothing-crosslister/
  selectors.json      every selector and URL
  adapters/           one file per site: which fields to fill, and what is left to you
  content/engine.js   finds and fills fields, attaches photos, blocks publish buttons
  content/banner.js   the floating status box
  background.js       opens tabs and starts the right adapter in each
  lib/                formatting rules, JSON/CSV import, storage
  sidepanel/          the form and inventory
```

Item text is in `chrome.storage.local` and photos are in IndexedDB. Removing the extension deletes both.

## Tests

Optional, and only needed if you change the code. Requires Node 22.

```
npm install
npm test                    # rules, import, selectors.json
npm install --no-save playwright && npx playwright install chromium
npm run test:browser        # the real extension against mock pages (needs openssl)
```

## Site rules

Marketplaces restrict automation to varying degrees, and I have not reviewed their current terms. This tool only fills forms you opened and leaves publishing to you, but check each site's rules and avoid opening many listings in a rush.
