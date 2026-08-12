// ==UserScript==
// @name         Unit Price Helper – Amazon
// @namespace    https://github.com/W-Floyd/UnitPriceHelper/
// @version      1.2
// @description  Automatically display unit price for items when shopping on Amazon.
// @author       W-Floyd
// @homepageURL  https://github.com/W-Floyd/UnitPriceHelper
// @source       https://github.com/W-Floyd/UnitPriceHelper
// @supportURL   https://github.com/W-Floyd/UnitPriceHelper/issues
// @downloadURL  https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/userscript/UnitPriceHelper.user.js
// @updateURL    https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/userscript/UnitPriceHelper.user.js
// @match        https://www.amazon.com/*
// @grant        none
// ==/UserScript==

/*
 * Unit Price Helper - Amazon
 *
 * A fork of https://github.com/yzhu27/UnitPriceHelper by SE22 Group 7
 * (Pinxiang Wang, Jiayuan Huang, Yuheng Zhu, Mengzhe Wang, Yiran Zhu),
 * MIT License, Copyright (c) 2022 Yang. The original project is archived at
 * https://doi.org/10.5281/zenodo.7151932
 *
 * This fork adds Amazon support and sorting by unit price.
 */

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

// ─── Unit families ────────────────────────────────────────────────────────────

/*
 * Which base units unit prices are converted to before they are compared.
 *   'us'     -> weight $/lb, volume $/fl oz, length $/ft, area $/sq ft
 *   'metric' -> weight $/kg, volume $/L,     length $/m,  area $/sq m
 * Counts are always per item. This only affects sorting; each badge still
 * shows the unit the listing itself used.
 */
const UNIT_SYSTEM = 'us';

/*
 * Every unit expressed in one reference unit per family: grams, millilitres,
 * items, millimetres, square millimetres. Two listings are only ever ranked
 * against each other when they share a family, so $/fl oz is never compared
 * with $/ct.
 */
const UNIT_DEFS = (() => {
  const defs = {};
  const define = (family, size, names) => {
    names.forEach(name => { defs[name] = { family, size }; });
  };

  define('weight', 1, ['g', 'gr', 'gram', 'grams']);
  define('weight', 1000, ['kg', 'kilogram', 'kilograms']);
  define('weight', 28.349523125, ['oz', 'ounce', 'ounces']);
  define('weight', 453.59237, ['lb', 'lbs', 'pound', 'pounds']);

  define('volume', 1, ['ml', 'milliliter', 'milliliters']);
  define('volume', 1000, ['l', 'liter', 'liters', 'litre', 'litres']);
  define('volume', 29.5735295625, ['fl oz', 'fl. oz', 'floz', 'fluid ounce', 'fluid ounces']);
  define('volume', 473.176473, ['pt', 'pint', 'pints']);
  define('volume', 946.352946, ['qt', 'quart', 'quarts']);
  define('volume', 3785.411784, ['gal', 'gallon', 'gallons']);

  // 'pack' and 'pcs' canonicalize to 'ea' and 'ct', which mean the same thing
  define('count', 1, ['ct', 'count', 'counts', 'ea', 'each', 'pack', 'packs', 'pk',
    'pc', 'pcs', 'piece', 'pieces', 'unit', 'units', 'box', 'boxes', 'bag', 'bags',
    'can', 'cans', 'bottle', 'bottles', 'roll', 'rolls', 'set', 'sets']);
  define('count', 12, ['dozen', 'dozens']);

  define('length', 25.4, ['in', 'inch', 'inches']);
  define('length', 304.8, ['ft', 'foot', 'feet']);
  define('length', 914.4, ['yd', 'yard', 'yards']);
  define('length', 1000, ['m', 'meter', 'meters', 'metre', 'metres']);

  define('area', 645.16, ['sq in']);
  define('area', 92903.04, ['sq ft']);
  define('area', 1000000, ['sq m']);

  return defs;
})();

const BASE_UNITS = {
  us: {
    weight: { unit: 'lb', size: 453.59237 },
    volume: { unit: 'fl oz', size: 29.5735295625 },
    count: { unit: 'ea', size: 1 },
    length: { unit: 'ft', size: 304.8 },
    area: { unit: 'sq ft', size: 92903.04 },
  },
  metric: {
    weight: { unit: 'kg', size: 1000 },
    volume: { unit: 'L', size: 1000 },
    count: { unit: 'ea', size: 1 },
    length: { unit: 'm', size: 1000 },
    area: { unit: 'sq m', size: 1000000 },
  },
};

/** Resolves a raw or canonical unit string to its family definition. */
function lookupUnit(rawUnit) {
  if (typeof rawUnit !== 'string') return null;
  // 'Fl. Oz.' and 'fl oz' have to collapse onto the same key
  const key = rawUnit.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  return UNIT_DEFS[key] || null;
}

/**
 * Converts a price-per-unit into a price per configured base unit.
 * Returns { family, unit, price }, or null when the unit is not comparable.
 */
function normalizeUnitPrice(price, rawUnit) {
  const value = typeof price === 'string' ? parseFloat(price) : price;
  if (typeof value !== 'number' || !isFinite(value) || value < 0) return null;

  const def = lookupUnit(rawUnit);
  if (!def) return null;

  const base = (BASE_UNITS[UNIT_SYSTEM] || BASE_UNITS.us)[def.family];
  return {
    family: def.family,
    unit: base.unit,
    price: value * (base.size / def.size),
  };
}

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
    // the matched unit before canonicalization, because UNIT_CANONICAL folds
    // 'fl oz' and 'oz' toward display names and loses the volume/weight split
    rawUnit: unit,
    // unrounded, so sorting does not collapse ties between cheap-per-unit items
    unitPrice,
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

/**
 * The card's unit price normalized to a base unit, as { family, unit, price },
 * or null when the listing has no comparable unit price.
 */
function getCardUnitPrice(card) {
  const badge = card.querySelector('.' + BADGE_CLASS);
  if (badge) {
    // badge reads "$3.99 / ea", so the unit comes back with the number
    const m = /\$([\d.]+)\s*\/\s*(.+)$/.exec(badge.textContent.trim());
    if (m) return normalizeUnitPrice(parseFloat(m[1]), m[2]);
  }
  const priceEl = card.querySelector('span.a-price > span.a-offscreen');
  const titleEl = card.querySelector('h2 a span, span.a-size-base-plus, span.a-text-normal, h2');
  if (!priceEl || !titleEl) return null;

  const result = amazonConverter(priceEl.textContent, titleEl.textContent);
  return result ? normalizeUnitPrice(result.unitPrice, result.rawUnit) : null;
}

/**
 * Rearranges cards without disturbing anything else in the container. The slots
 * the cards occupy are marked, the cards lifted out, then reinserted in the new
 * order, so the results header, "More results" rows, sponsored slots and the
 * pagination strip keep their positions instead of being left above the list.
 */
function reorderInPlace(container, currentCards, newOrder) {
  const markers = currentCards.map(card => {
    const marker = document.createComment('uph-slot');
    container.insertBefore(marker, card);
    return marker;
  });
  currentCards.forEach(card => container.removeChild(card));
  newOrder.forEach((card, i) => container.insertBefore(card, markers[i]));
  markers.forEach(marker => container.removeChild(marker));
}

/**
 * Ranks one container's cards. Only the family shared by most listings on the
 * page is ordered; anything in another family, or with no usable unit price,
 * keeps its relative order and is parked after the ranked cards.
 */
function sortContainer(container, cards, dir) {
  const entries = cards.map((card, i) => ({ card, i, unit: getCardUnitPrice(card) }));

  const counts = {};
  entries.forEach(e => {
    if (e.unit) counts[e.unit.family] = (counts[e.unit.family] || 0) + 1;
  });
  const dominant = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  if (!dominant) return 0;

  const ranked = entries.filter(e => e.unit && e.unit.family === dominant);
  const parked = entries.filter(e => !(e.unit && e.unit.family === dominant));

  ranked.sort((a, b) => {
    const delta = a.unit.price - b.unit.price;
    // equal unit prices keep Amazon's own ordering
    if (delta === 0) return a.i - b.i;
    return dir === 'asc' ? delta : -delta;
  });

  reorderInPlace(container, cards, [...ranked, ...parked].map(e => e.card));
  return ranked.length;
}

function sortByUnitPrice() {
  const cards = [...document.querySelectorAll('[data-component-type="s-search-result"]')];
  if (cards.length < 2) return 0;

  const dir = sortDirection;

  // group by parent: sponsored rows can sit in their own container, and moving a
  // card between containers would tear it out of the layout it belongs to
  const groups = new Map();
  cards.forEach(card => {
    const parent = card.parentElement;
    if (!parent) return;
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(card);
  });

  let ranked = 0;
  groups.forEach((groupCards, container) => {
    if (groupCards.length > 1) ranked += sortContainer(container, groupCards, dir);
  });

  sortDirection = dir === 'asc' ? 'desc' : 'asc';
  const btn = document.getElementById(SORT_BTN_ID);
  if (btn) btn.textContent = `Unit Price ${dir === 'asc' ? '↑' : '↓'}`;
  return ranked;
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

// Loaded as a module by the test suite rather than injected into a page. Under
// test the observers must not be attached: they would fire on the DOM the tests
// build and re-run everything mid-assertion.
const UNDER_TEST = typeof process === 'object' && typeof require === 'function';

function start() {
  // Initial run
  run();

  // Re-run after Amazon's lazy rendering / infinite scroll mutations
  new MutationObserver(debouncedRun)
    .observe(document.body, { childList: true, subtree: true });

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
}

if (!UNDER_TEST) start();

// ─── Exports for unit testing ─────────────────────────────────────────────────

if (UNDER_TEST) {
  module.exports = {
    amazonConverter,
    processSearchPage,
    processDetailPage,
    lookupUnit,
    normalizeUnitPrice,
    getCardUnitPrice,
    sortByUnitPrice,
    injectSortButton,
    reorderInPlace,
    start,
  };
}
