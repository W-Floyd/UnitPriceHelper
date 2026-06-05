// ==UserScript==
// @name         Unit Price Helper – Amazon
// @namespace    https://github.com/yzhu27/UnitPriceHelper/
// @version      1.1
// @description  Automatically display unit price for items when shopping on Amazon.
// @match        https://www.amazon.com/*
// @grant        none
// ==/UserScript==

/*
 * Amazon DOM notes (as of 2024):
 *
 * Search/listing pages  (/s?k=...)
 *   Price:  span.a-price > span.a-offscreen         e.g. "$3.49"
 *   Title:  span.a-size-base-plus, h2 a span        e.g. "Bounty Paper Towels, 6 Count"
 *
 * Product detail pages  (/dp/...)
 *   Price:  span.a-price.aok-align-center span.a-offscreen  (main price)
 *           OR  #corePriceDisplay_desktop_feature_div span.a-offscreen
 *   Title:  #productTitle
 *   Unit:   #unitCount, #unit_count_text, .unit-count-buybox  (when shown)
 *           OR parsed from title / bullet points
 *
 * Amazon sometimes already shows "($X.XX / Count)" in:
 *   #unitPrice  or  span[data-unit-price]
 * We skip items where that element is already present.
 *
 * Because Amazon renders content dynamically (React + lazy loading),
 * we use a MutationObserver to re-run after DOM mutations settle.
 */

const REGEX = {
  unit: 'gal|fl\\.?\\s*oz|oz|kg|lbs?|qt|ml|l(?=\\b)|ct|count|pack|pk|pcs?|pieces?|ea|each|sq\\s*ft|ft',
  float: '\\d+\\.?\\d*(?:\\s*-\\s*\\d+\\.?\\d*)?',
};

const UNIT_CANONICAL = {
  gal: 'gal', oz: 'oz', 'fl oz': 'fl oz', 'fl. oz': 'fl oz',
  kg: 'kg', lbs: 'lb', lb: 'lb', qt: 'qt',
  ml: 'ml', l: 'L',
  ct: 'ct', count: 'ct', pack: 'ea', pk: 'ea',
  pcs: 'ct', pc: 'ct', piece: 'ct', pieces: 'ct',
  ea: 'ea', each: 'ea',
  'sq ft': 'sq ft', ft: 'ft',
};

// ─── Page-type detection ──────────────────────────────────────────────────────

function getPageType() {
  const url = window.location.href;
  if (url.includes('/dp/') || url.includes('/gp/product/')) return 'detail';
  if (url.includes('/s?') || url.includes('/s/?') || url.includes('/search')) return 'search';
  return null;
}

// ─── Converter ───────────────────────────────────────────────────────────────

/**
 * Parses a raw price string ("$3.49", "3.49") and a product title/description
 * and returns { finalPrice, finalUnit } or null.
 */
function amazonConverter(priceRaw, titleRaw) {
  if (!priceRaw || !titleRaw) return null;

  // Strip currency symbol and commas
  const price = parseFloat(priceRaw.replace(/[^0-9.]/g, ''));
  if (isNaN(price) || price <= 0) return null;

  const title = titleRaw.toLowerCase().trim();
  const regFloat = REGEX.float;
  const regUnit = REGEX.unit;

  const matcher = new RegExp('(' + regFloat + ')[\\s-]*(' + regUnit + ')\\b', 'i');
  const match = matcher.exec(title);

  if (!match) return null;

  const qty = parseFloat(match[1]);
  const unit = match[2].toLowerCase().replace(/\s+/g, ' ').trim();
  const canon = UNIT_CANONICAL[unit] || unit;

  if (!qty || qty <= 0) return null;

  const unitPrice = price / qty;
  if (unitPrice <= 0 || unitPrice > 10000) return null;

  return {
    finalPrice: Math.round(unitPrice * 1000) / 1000,
    finalUnit: canon,
  };
}

// ─── Badge injection ──────────────────────────────────────────────────────────

const BADGE_CLASS = 'uph-unit-badge';
const BADGE_STYLE = [
  'display:inline-block',
  'font-size:12px',
  'font-weight:600',
  'color:#007600',       /* Amazon green */
  'background:#f0f9f0',
  'border:1px solid #c3e6c3',
  'border-radius:3px',
  'padding:1px 5px',
  'margin-left:6px',
  'vertical-align:middle',
  'white-space:nowrap',
].join(';');

function injectBadge(container, result) {
  // Don't double-inject
  if (container.querySelector('.' + BADGE_CLASS)) return;
  // Don't inject if Amazon already shows a unit price nearby
  if (container.closest('[id*="unitPrice"]') ||
    container.closest('[data-unit-price]')) return;

  const badge = document.createElement('span');
  badge.className = BADGE_CLASS;
  badge.setAttribute('style', BADGE_STYLE);
  badge.textContent = `$${result.finalPrice} / ${result.finalUnit}`;
  container.appendChild(badge);
}

// ─── Search/listing page logic ────────────────────────────────────────────────

function processSearchPage() {
  const cards = document.querySelectorAll('[data-component-type="s-search-result"]');
  cards.forEach(card => {
    const priceEl = card.querySelector('span.a-price > span.a-offscreen');
    if (!priceEl) return;

    const titleEl = card.querySelector('h2 a span, span.a-size-base-plus, span.a-text-normal, h2');
    if (!titleEl) return;

    if (card.querySelector('[id*="unitPrice"]')) return;

    const result = amazonConverter(priceEl.textContent, titleEl.textContent);
    if (!result) return;

    const priceBlock = card.querySelector('span.a-price');
    if (priceBlock) injectBadge(priceBlock, result);
  });

  injectSortButton();
}

// ─── Sort by unit price ───────────────────────────────────────────────────────

const SORT_BTN_ID = 'uph-sort-btn';
let sortDirection = 'asc';

function getCardUnitPrice(card) {
  const badge = card.querySelector('.' + BADGE_CLASS);
  if (badge) {
    const m = /\$([\d.]+)/.exec(badge.textContent);
    if (m) return parseFloat(m[1]);
  }
  const priceEl = card.querySelector('span.a-price > span.a-offscreen');
  const titleEl = card.querySelector('h2 a span, span.a-size-base-plus, span.a-text-normal, h2');
  if (!priceEl || !titleEl) return null;
  const result = amazonConverter(priceEl.textContent, titleEl.textContent);
  return result ? result.finalPrice : null;
}

function sortByUnitPrice() {
  const cards = [...document.querySelectorAll('[data-component-type="s-search-result"]')];
  if (!cards.length) return;

  const container = cards[0].parentElement;
  const dir = sortDirection;

  cards
    .map(card => ({ card, price: getCardUnitPrice(card) }))
    .sort((a, b) => {
      if (a.price === null && b.price === null) return 0;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      return dir === 'asc' ? a.price - b.price : b.price - a.price;
    })
    .forEach(({ card }) => container.appendChild(card));

  sortDirection = dir === 'asc' ? 'desc' : 'asc';
  const btn = document.getElementById(SORT_BTN_ID);
  if (btn) btn.textContent = `Unit Price ${dir === 'asc' ? '↑' : '↓'}`;
}

function injectSortButton() {
  if (document.getElementById(SORT_BTN_ID)) return;

  const anchor = document.querySelector('.s-desktop-toolbar') ||
                 document.querySelector('.s-main-slot');
  if (!anchor) return;

  const btn = document.createElement('button');
  btn.id = SORT_BTN_ID;
  btn.textContent = 'Unit Price ↕';
  btn.setAttribute('style', [
    'cursor:pointer',
    'font-size:13px',
    'font-weight:600',
    'color:#007600',
    'background:#f0f9f0',
    'border:1px solid #c3e6c3',
    'border-radius:3px',
    'padding:4px 10px',
    'margin:4px 8px',
    'vertical-align:middle',
    'white-space:nowrap',
  ].join(';'));
  btn.addEventListener('click', sortByUnitPrice);
  anchor.insertAdjacentElement('beforebegin', btn);
}

// ─── Product detail page logic ────────────────────────────────────────────────

function processDetailPage() {
  // If Amazon already shows a unit price, bail out
  if (document.getElementById('unitPrice') ||
    document.querySelector('[data-unit-price]')) return;

  // Price – try several selectors in priority order
  const priceSelectors = [
    '#apex_price span.a-offscreen',
    '#corePriceDisplay_desktop_feature_div span.a-offscreen',
    '#apex_offerDisplay_desktop span.a-offscreen',
    'span.a-price.aok-align-center span.a-offscreen',
    'span.a-price span.a-offscreen',
  ];
  let priceText = null;
  let priceEl = null;
  for (const sel of priceSelectors) {
    const el = document.querySelector(sel);
    if (el && el.textContent.trim()) { priceEl = el; priceText = el.textContent; break; }
  }
  if (!priceText) return;

  // Title
  const titleEl = document.getElementById('productTitle');
  if (!titleEl) return;
  const titleText = titleEl.textContent;

  const result = amazonConverter(priceText, titleText);
  if (!result) return;

  // Inject into the price display block
  const container = priceEl ? priceEl.closest('span.a-price') : null;
  if (!container) return;
  injectBadge(container, result);
}

// ─── Main runner ──────────────────────────────────────────────────────────────

let debounceTimer = null;

function run() {
  const type = getPageType();
  if (type === 'search') processSearchPage();
  else if (type === 'detail') processDetailPage();
}

function debouncedRun() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(run, 600);
}

// Initial run
run();

// Re-run after Amazon's lazy rendering / infinite scroll mutations
const observer = new MutationObserver(debouncedRun);
observer.observe(document.body, { childList: true, subtree: true });

// Re-run on SPA navigation (Amazon navigates without full page reloads)
let lastUrl = location.href;
new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    debouncedRun();
  }
}).observe(document, { subtree: true, childList: true });

// Also re-run on scroll (for infinite-scroll result pages)
window.addEventListener('scroll', debouncedRun, { passive: true });

// ─── Exports for unit testing ─────────────────────────────────────────────────

if (typeof process === 'object' && typeof require === 'function') {
  module.exports = { amazonConverter, processSearchPage, processDetailPage };
}
