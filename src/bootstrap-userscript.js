
// ─── Userscript bootstrap (Amazon) ────────────────────────────────────────────

const CARD_SELECTOR = '[data-component-type="s-search-result"]';
const PRICE_SELECTOR = 'span.a-price > span.a-offscreen';
const TITLE_SELECTOR = 'h2 a span, span.a-size-base-plus, span.a-text-normal, h2';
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
    'white-space:nowrap'
].join(';');

var sortDirection = 'asc';

/** Which kind of page we are on, or null when the script has nothing to do. */
function getPageType() {
    const url = window.location.href;
    if (url.includes('/dp/') || url.includes('/gp/product/')) return 'detail';
    if (url.includes('/s?') || url.includes('/s/?') || url.includes('/search')) return 'search';
    // /cart redirects to /gp/cart/view.html, but the script can load either
    if (url.includes('/gp/cart/') || /\/cart\/?($|[?#])/.test(url)) return 'cart';
    return null;
}

function injectBadge(container, result) {
    // Don't double-inject
    if (container.querySelector('.' + BADGE_CLASS)) return;
    // Don't inject if Amazon already shows a unit price nearby
    if (container.closest('[id*="unitPrice"]') || container.closest('[data-unit-price]')) return;

    const badge = document.createElement('span');
    badge.className = BADGE_CLASS;
    badge.setAttribute('style', BADGE_STYLE);
    badge.textContent = `$${result.finalPrice} / ${result.finalUnit}`;
    container.appendChild(badge);
}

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
    const priceEl = card.querySelector(PRICE_SELECTOR);
    const titleEl = card.querySelector(TITLE_SELECTOR);
    if (!priceEl || !titleEl) return null;

    const result = amazonConverter(priceEl.textContent, titleEl.textContent);
    return result ? normalizeUnitPrice(result.unitPrice, result.rawUnit) : null;
}

function processSearchPage() {
    document.querySelectorAll(CARD_SELECTOR).forEach(card => {
        const priceEl = card.querySelector(PRICE_SELECTOR);
        if (!priceEl) return;
        const titleEl = card.querySelector(TITLE_SELECTOR);
        if (!titleEl) return;
        if (card.querySelector('[id*="unitPrice"]')) return;

        const result = amazonConverter(priceEl.textContent, titleEl.textContent);
        if (!result) return;

        const priceBlock = card.querySelector('span.a-price');
        if (priceBlock) injectBadge(priceBlock, result);
    });

    injectSortButton();
}

function processDetailPage() {
    const priceEl = document.querySelector('#corePriceDisplay_desktop_feature_div span.a-offscreen')
        || document.querySelector('span.a-price.aok-align-center span.a-offscreen')
        || document.querySelector('span.a-price span.a-offscreen');
    const titleEl = document.querySelector('#productTitle');
    if (!priceEl || !titleEl) return;

    const unitEl = document.querySelector('#unitCount, #unit_count_text');
    const result = amazonConverter(priceEl.textContent, (unitEl ? unitEl.textContent + ' ' : '') + titleEl.textContent);
    if (!result) return;

    const container = priceEl.closest('span.a-price');
    if (!container) return;
    injectBadge(container, result);
}

/**
 * Badges every row of the cart, active items and saved for later alike, with the
 * price of one item out of the pack it is sold in.
 */
function processCartPage() {
    return eachCartRow(document, injectBadge);
}

/**
 * Ranks the listing by unit price, then flips direction for the next click.
 * Cards are grouped by container by rankAll, so a sponsored row rendered in its
 * own wrapper is never torn out of it.
 */
function sortByUnitPrice() {
    const cards = [...document.querySelectorAll(CARD_SELECTOR)];
    if (cards.length < 2) return 0;

    const dir = sortDirection;
    const ranked = rankAll(cards, getCardUnitPrice, dir === 'desc');

    sortDirection = dir === 'asc' ? 'desc' : 'asc';
    const btn = document.getElementById(SORT_CONTROL_ID);
    if (btn) btn.textContent = `Unit Price ${dir === 'asc' ? '↑' : '↓'}`;
    return ranked;
}

/**
 * Places the control next to Amazon's own "Sort by:" dropdown.
 *
 * Amazon's visible sort list is drawn by its own JavaScript from a hidden
 * <select class="a-native-dropdown">, so an appended <option> never shows up.
 * injectSortControl detects that and gives us a button beside the dropdown
 * instead of silently doing nothing.
 */
function injectSortButton() {
    return injectSortControl(document, sortByUnitPrice,
        document.querySelector('.s-main-slot')) != null;
}

// ─── Main runner ──────────────────────────────────────────────────────────────

let debounceTimer = null;

function run() {
    const type = getPageType();
    if (type === 'search') processSearchPage();
    else if (type === 'detail') processDetailPage();
    else if (type === 'cart') processCartPage();
}

function debouncedRun() {
    clearTimeout(debounceTimer);
    setTimeout(run, 600);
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
        processCartPage,
        getPageType,
        lookupUnit,
        normalizeUnitPrice,
        getCardUnitPrice,
        sortByUnitPrice,
        injectSortButton,
        reorderInPlace,
        rankAll,
        findVisibleSortSelect,
        findSortAnchor,
        SORT_CONTROL_ID,
        start
    };
}
