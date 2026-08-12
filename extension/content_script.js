/*
 * GENERATED FILE - do not edit.
 *
 * Built from src/ by tools/build.js. Edit the sources there and run
 * `npm run build`. CI checks that this file matches its sources.
 */

/*
 * Unit Price Helper - shared core
 *
 * Single source of truth for both distribution targets. This file contains no
 * bootstrap: it defines configuration, converters, unit normalization, product
 * card discovery, ranking and sort-control placement, and nothing that touches
 * the page on load. `tools/build.js` concatenates it with one of the bootstraps
 * in src/ to produce extension/content_script.js and the userscript.
 *
 * Everything here is plain script scope, no imports, because both targets load
 * concatenated scripts rather than modules.
 */

// ─── Configuration ────────────────────────────────────────────────────────────

/*
 * Base units that unit prices are converted to before they are compared.
 *   'us'     -> weight $/lb, volume $/fl oz, length $/ft, area $/sq ft
 *   'metric' -> weight $/kg, volume $/L,     length $/m,  area $/sq m
 * Counts are always per item. This only affects ranking; each price tag still
 * shows the unit the listing itself used.
 */
var UNIT_SYSTEM = 'us';
/** Default ranking direction for the injected sort control. */
var UNIT_SORT_DESCENDING = false;

// ─── Unit vocabulary ──────────────────────────────────────────────────────────

/*
 * Patterns used by costcoConverter, which Costco and Target share. Left exactly
 * as they were: these strings decide how existing sites parse their titles, and
 * widening them changes behaviour well beyond Amazon.
 */
const REGEX = {
    unit: 'gal|g|kg|lbs|lb|fl oz|oz|qt|fl. oz|ml|litter|Litter|l|L',
    //longest alternatives first so '5pcs' matches 'pcs' rather than stopping at 'pc'.
    //Amazon sellers write quantities as '5PCS', '3Pack', '6-Pack' and '1Set'.
    quant: 'packs|pack|counts|count|pcs|pc|sets|set|ct|pk',
    float: "\\d+\\.?\\d*?(?:\\s*-\\s*\\d+\\.?\\d*?)?"
};
/** Patterns used by amazonConverter, which has to cope with freeform titles. */
const REGEX_AMAZON = {
    unit: 'gal|fl\\.?\\s*oz|oz|kg|lbs?|qt|ml|l(?=\\b)|ct|count|pack|pk|pcs?|pieces?|ea|each|sq\\s*ft|ft',
    float: '\\d+\\.?\\d*(?:\\s*-\\s*\\d+\\.?\\d*)?'
};
/** Display names, so '3 pk' and '3 pack' read the same on the page. */
const UNIT_CANONICAL = {
    gal: 'gal', oz: 'oz', 'fl oz': 'fl oz', 'fl. oz': 'fl oz',
    kg: 'kg', lbs: 'lb', lb: 'lb', qt: 'qt',
    ml: 'ml', l: 'L',
    ct: 'ct', count: 'ct', pack: 'ea', pk: 'ea',
    pcs: 'ct', pc: 'ct', piece: 'ct', pieces: 'ct',
    ea: 'ea', each: 'ea',
    'sq ft': 'sq ft', ft: 'ft'
};

// ─── Unit families ────────────────────────────────────────────────────────────

/*
 * Every unit either converter can emit, expressed in one reference unit per
 * family: grams, millilitres, items, millimetres, square millimetres. Two
 * listings are only ever ranked against each other when they share a family,
 * so $/fl oz is never compared with $/count.
 */
const UNIT_DEFS = (function () {
    var defs = {};
    function define(family, size, names) {
        names.forEach(function (name) { defs[name] = { family: family, size: size }; });
    }
    define('weight', 0.001, ['mg']);
    define('weight', 1, ['g', 'gr', 'gram', 'grams']);
    define('weight', 1000, ['kg', 'kilogram', 'kilograms']);
    define('weight', 28.349523125, ['oz', 'ounce', 'ounces']);
    define('weight', 453.59237, ['lb', 'lbs', 'pound', 'pounds']);

    define('volume', 1, ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres']);
    //'litter' is a misspelling the REGEX table above already accepts
    define('volume', 1000, ['l', 'liter', 'liters', 'litre', 'litres', 'litter']);
    define('volume', 29.5735295625, ['fl oz', 'fl ozs', 'floz', 'fluid ounce', 'fluid ounces']);
    define('volume', 473.176473, ['pt', 'pint', 'pints']);
    define('volume', 946.352946, ['qt', 'quart', 'quarts']);
    define('volume', 3785.411784, ['gal', 'gallon', 'gallons']);

    //'pack' and 'pcs' canonicalize to 'ea' and 'ct', which mean the same thing
    define('count', 1, ['ct', 'count', 'counts', 'ea', 'each', 'pack', 'packs', 'pk',
        'pkg', 'pc', 'pcs', 'piece', 'pieces', 'unit', 'units', 'box', 'boxes', 'bag',
        'bags', 'can', 'cans', 'bottle', 'bottles', 'roll', 'rolls', 'set', 'sets',
        'suit', 'suits']);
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
/** The unit each family is reported in, per configured system. */
const BASE_UNITS = {
    us: {
        weight: { unit: 'lb', size: 453.59237 },
        volume: { unit: 'fl oz', size: 29.5735295625 },
        count: { unit: 'ea', size: 1 },
        length: { unit: 'ft', size: 304.8 },
        area: { unit: 'sq ft', size: 92903.04 }
    },
    metric: {
        weight: { unit: 'kg', size: 1000 },
        volume: { unit: 'L', size: 1000 },
        count: { unit: 'ea', size: 1 },
        length: { unit: 'm', size: 1000 },
        area: { unit: 'sq m', size: 1000000 }
    }
};
/**
 * @property {Function}lookupUnit Resolves a raw or canonical unit to its family.
 * @param {string} rawUnit unit as it appeared in the title, or after canonicalization
 * @returns {Object|null} the matching UNIT_DEFS entry, or null if unrecognised
 */
function lookupUnit(rawUnit) {
    if (typeof rawUnit !== 'string') {
        return null;
    }
    //'Fl. Oz.' and 'fl oz' have to collapse onto the same key
    var key = rawUnit.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
    return UNIT_DEFS[key] || null;
}
/**
 * @property {Function}normalizeUnitPrice Converts a price-per-unit into a price
 *                                        per configured base unit.
 * @param {number|string} price price for one rawUnit of the product
 * @param {string} rawUnit unit that price is expressed in
 * @returns {Object|null} {family, unit, price}, or null when incomparable
 */
function normalizeUnitPrice(price, rawUnit) {
    var value = typeof price === 'string' ? parseFloat(price) : price;
    if (typeof value !== 'number' || !isFinite(value) || value < 0) {
        return null;
    }
    var def = lookupUnit(rawUnit);
    if (!def) {
        return null;
    }
    var base = (BASE_UNITS[UNIT_SYSTEM] || BASE_UNITS.us)[def.family];
    return {
        family: def.family,
        unit: base.unit,
        price: value * (base.size / def.size)
    };
}
/**
 * @property {Function}parseProvidedUnitPrice Reads a unit price the site had
 *                                            already rendered, e.g. '$0.12 / fl oz'.
 * @param {string} text the rendered unit price string
 * @returns {Object|null} {price, unit} or null when it cannot be parsed
 */
function parseProvidedUnitPrice(text) {
    if (typeof text !== 'string') {
        return null;
    }
    var match = text.match(/\$?\s*(\d+\.?\d*)\s*(?:\/|per\b)\s*([a-zA-Z. ]+)/);
    if (match == null) {
        return null;
    }
    return { price: parseFloat(match[1]), unit: match[2].trim() };
}

// ─── Converters ───────────────────────────────────────────────────────────────

/**
 * @property {Function}harrisConverter Harris Teeter prices and sell-by units.
 * @param {string} price the raw price value extracted from labels
 * @param {string} title the raw capacity text, or a unit price the site rendered
 * @returns {Object|null} converted result, or null when out of range
 */
function harrisConverter(price, title) {
    //solve if the price/unit is already provided by the website
    var itemFinalUnit = '';
    if (title[0] == '$') {
        itemFinalUnit = title;
        //the site already rendered a unit price string such as '$0.12 / fl oz'.
        //parse it so the item is still comparable when sorting, but keep
        //finalPrice untouched so the existing display path is unchanged.
        var provided = parseProvidedUnitPrice(title);
        return {
            finalPrice: itemFinalUnit,
            providedBySite: true,
            rawUnit: provided ? provided.unit : null,
            unitPrice: provided ? provided.price : null
        };
    }
    //quantity cannot solve 1/2 yet
    //quantity can already solve 0.5 by yZhu
    var itemQuantity = title.match(/([1-9]\d*\.?\d*)|(0\.\d*[1-9])/)[0];
    //optimize to solve special cases as '20 ct 0.85'
    var itemUnit = title.match(/\s((([a-zA-Z]*\s?[a-zA-Z]+)*))/)[1];
    var itemPriceByUnit = parseFloat(price) / parseFloat(itemQuantity);
    //cut long tails after digit
    itemPriceByUnit = itemPriceByUnit.toFixed(3);

    switch (itemUnit) {
        case 'gal': itemFinalUnit = 'gal'; break;
        case 'oz': itemFinalUnit = 'oz'; break;
        case 'fl oz': itemFinalUnit = 'oz'; break;
        case 'ct': itemFinalUnit = 'count'; break;
        case 'lb': itemFinalUnit = 'lb'; break;
        case 'pack': itemFinalUnit = 'pack'; break;
        case 'pk': itemFinalUnit = 'pack'; break;
        case 'bottles': itemFinalUnit = 'Bottle'; break;
        case 'cans': itemFinalUnit = 'can'; break;
        case 'L': itemFinalUnit = 'L'; break;
        case 'l': itemFinalUnit = 'L'; break;
        case 'ml': itemFinalUnit = 'ml'; break;
        case 'unit': itemFinalUnit = 'unit'; break;
        case 'box': itemFinalUnit = 'box'; break;
        case 'boxes': itemFinalUnit = 'box'; break;
        case 'suit': itemFinalUnit = 'suit'; break;
        case 'suits': itemFinalUnit = 'suit'; break;
        case 'bag': itemFinalUnit = 'bag'; break;
        case 'bags': itemFinalUnit = 'bag'; break;
        //may be some other units else?
        default: itemFinalUnit = 'unknown unit';
    }

    if (itemPriceByUnit > 1000 || itemPriceByUnit < 0) {
        return null;
    }
    return {
        finalPrice: itemPriceByUnit,
        finalUnit: itemFinalUnit,
        //itemUnit is kept verbatim because finalUnit collapses 'fl oz' into
        //'oz', which would confuse volume with weight when sorting.
        rawUnit: itemUnit,
        unitPrice: parseFloat(itemPriceByUnit)
    };
}
/**
 * @property {Function}costcoConverter Costco and Target titles, which state a
 *                                     capacity and sometimes a pack count.
 * @param {string} price the raw price text, e.g. '$3.99'
 * @param {string} title the product title
 * @returns {Object} converted result
 */
function costcoConverter(price, title) {
    title = title.trim().toLowerCase();
    price = parseFloat(price.trim().substring(1));
    var unitMatcher = new RegExp('(' + REGEX.float + ')-?\\s*?' + '(' + REGEX.unit + ')');
    var quantMatcher = new RegExp('(' + REGEX.float + ')-?\\s*?' + '(' + REGEX.quant + ')');
    var matchQuant = quantMatcher.exec(title);
    var matchUnit = unitMatcher.exec(title);
    var unit = ' ';
    var count = 'count';
    var quant = 1;
    var capacity = 1;
    if (matchQuant != null) {
        count = matchQuant[2];
        quant = parseFloat(matchQuant[1]);
    }
    if (matchUnit != null) {
        unit = matchUnit[2];
        capacity = parseFloat(matchUnit[1]);
    }
    var unitPrice = parseFloat(price) / (capacity * quant);
    if (unit === ' ') {
        unit = count;
    }
    return {
        finalUnit: unit,
        //finalPrice is rounded to cents for display, which collapses ties
        //between cheap-per-unit items. Sorting uses the unrounded value.
        finalPrice: Math.round(unitPrice * 100) / 100,
        rawUnit: unit,
        unitPrice: unitPrice
    };
}
/**
 * @property {Function}amazonConverter Amazon titles, where the quantity is
 *          usually a prefix glued to the unit: '5PCS', '3Pack', '6-Pack', '1Set'.
 * @param {string} priceRaw price text, e.g. '$3.49'
 * @param {string} titleRaw product title
 * @returns {Object|null} converted result, or null when nothing parseable
 */
function amazonConverter(priceRaw, titleRaw) {
    if (!priceRaw || !titleRaw) {
        return null;
    }
    // Strip currency symbol and commas
    var price = parseFloat(String(priceRaw).replace(/[^0-9.]/g, ''));
    if (isNaN(price) || price <= 0) {
        return null;
    }
    var title = String(titleRaw).toLowerCase().trim();
    var matcher = new RegExp('(' + REGEX_AMAZON.float + ')[\\s-]*(' + REGEX_AMAZON.unit + ')\\b', 'i');
    var match = matcher.exec(title);
    if (!match) {
        return null;
    }
    var qty = parseFloat(match[1]);
    var unit = match[2].toLowerCase().replace(/\s+/g, ' ').trim();
    if (!qty || qty <= 0) {
        return null;
    }
    var unitPrice = price / qty;
    if (unitPrice <= 0 || unitPrice > 10000) {
        return null;
    }
    return {
        finalPrice: Math.round(unitPrice * 1000) / 1000,
        finalUnit: UNIT_CANONICAL[unit] || unit,
        //the matched unit before canonicalization, because UNIT_CANONICAL folds
        //display names and loses the volume/weight split between fl oz and oz
        rawUnit: unit,
        unitPrice: unitPrice
    };
}

// ─── Amazon cart rows ─────────────────────────────────────────────────────────

/*
 * A cart row states its own price, title and quantity on the row element, so the
 * cart is read from those attributes instead of by pairing price and title
 * selectors across the page. The cart renders two lists, active items and saved
 * for later, and pairing by document order across both would let a title from
 * one list meet a price from the other.
 */
const CART_ROW_SELECTOR = '.sc-list-item[data-itemid]';
/** The row's rendered price, which is also where its unit price tag belongs. */
const CART_PRICE_SELECTOR = '.sc-item-price-block .a-price';
/** Fallback title, for a row Amazon rendered without the attribute. */
const CART_TITLE_SELECTOR = '.sc-item-product-title-cont .a-truncate-full, .sc-product-title';
/**
 * @property {Function}cartRowPrice The price of a single item on a cart row.
 *          Both data-price and the rendered price are per item, and stay per
 *          item when the quantity is above one: the line total appears only in
 *          data-subtotal and in the order summary. The attribute is preferred
 *          because it is the number Amazon itself computes with, already plain
 *          and unformatted, and the rendered price is the fallback.
 * @param {Element} row a cart row element
 * @returns {string|null} the price as text, or null when the row shows none
 */
function cartRowPrice(row) {
    var stated = parseFloat(row.getAttribute('data-price'));
    if (isFinite(stated) && stated > 0) {
        return String(stated);
    }
    var priceEl = row.querySelector(CART_PRICE_SELECTOR + ' .a-offscreen');
    return priceEl == null ? null : priceEl.textContent;
}
/**
 * @property {Function}cartRowTitle The product title of a cart row. Amazon
 *          renders the title twice, in a full and a clipped copy, so the
 *          attribute is read first rather than guessing which copy was matched.
 * @param {Element} row a cart row element
 * @returns {string|null} the title, or null when the row carries none
 */
function cartRowTitle(row) {
    var stated = row.getAttribute('data-producttitle');
    if (stated) {
        return stated;
    }
    var titleEl = row.querySelector(CART_TITLE_SELECTOR);
    return titleEl == null ? null : titleEl.textContent;
}
/**
 * @property {Function}eachCartRow Converts every row of the cart and hands each
 *          result back with the element its tag belongs on. Saved-for-later rows
 *          are included: they are the ones being compared before buying.
 * @param {Document} doc the cart document
 * @param {Function} visit receives (container, convertedResult) per priced row
 * @returns {number} how many rows produced a unit price
 */
function eachCartRow(doc, visit) {
    var tagged = 0;
    doc.querySelectorAll(CART_ROW_SELECTOR).forEach(function (row) {
        var price = cartRowPrice(row);
        var title = cartRowTitle(row);
        if (!price || !title) {
            return;
        }
        var result = amazonConverter(price, title);
        var container = row.querySelector(CART_PRICE_SELECTOR);
        if (result == null || container == null) {
            return;
        }
        visit(container, result);
        tagged++;
    });
    return tagged;
}

// ─── Product card discovery ───────────────────────────────────────────────────

/**
 * @property {Function}countContained Counts how many of els live inside parent.
 * @param {Element} parent candidate ancestor
 * @param {Array|NodeList} els elements to test
 * @param {number} stopAt short-circuits once this many have been found
 * @returns {number} number found, capped at stopAt
 */
function countContained(parent, els, stopAt) {
    var found = 0;
    for (var i = 0; i < els.length; i++) {
        if (els[i] && parent.contains(els[i])) {
            found++;
            if (found >= stopAt) {
                return found;
            }
        }
    }
    return found;
}
/**
 * @property {Function}findTileAndGrid Locates the product card that owns a price.
 *          Walks up from the price node until an ancestor holds more than one
 *          product, which makes that ancestor the grid and the node below it the
 *          reorderable tile. Derived at runtime rather than hardcoded, because
 *          Target's card classnames are build-hashed and change every deploy.
 * @param {Element} priceEl the matched price element
 * @param {Array|NodeList} priceEls every price element on the page
 * @returns {Object|null} {tile, grid} or null when no grid could be found
 */
function findTileAndGrid(priceEl, priceEls) {
    var node = priceEl;
    var depth = 0;
    var root = priceEl.ownerDocument ? priceEl.ownerDocument.body : null;
    while (node.parentElement && node.parentElement !== root && depth < 25) {
        var parent = node.parentElement;
        if (countContained(parent, priceEls, 2) > 1) {
            return { tile: node, grid: parent };
        }
        node = parent;
        depth++;
    }
    return null;
}
/**
 * @property {Function}indexInParent Position of an element among its siblings.
 * @param {Element} el element to locate
 * @returns {number} zero-based index, or -1 when detached
 */
function indexInParent(el) {
    if (!el || !el.parentElement) {
        return -1;
    }
    return Array.prototype.indexOf.call(el.parentElement.children, el);
}
/**
 * @property {Function}groupByParent Buckets elements by their parent element.
 * @param {Array} elements elements to group
 * @returns {Array} [{parent, items}] in first-seen order
 */
function groupByParent(elements) {
    var groups = [];
    elements.forEach(function (el) {
        if (!el || !el.parentElement) {
            return;
        }
        for (var i = 0; i < groups.length; i++) {
            if (groups[i].parent === el.parentElement) {
                groups[i].items.push(el);
                return;
            }
        }
        groups.push({ parent: el.parentElement, items: [el] });
    });
    return groups;
}

// ─── Ranking ──────────────────────────────────────────────────────────────────

/**
 * @property {Function}reorderInPlace Rearranges tiles without disturbing any
 *          other child of the container. The slots the tiles currently occupy are
 *          marked, the tiles lifted out, then reinserted in the new order, so
 *          adverts, banners, results headers, the pagination strip and
 *          not-yet-loaded placeholder cells all keep their positions.
 * @param {Element} container the element holding the tiles
 * @param {Array} currentTiles tiles in their present DOM order
 * @param {Array} newOrder the same tiles in the desired order
 * @returns {number} how many tiles were placed
 */
function reorderInPlace(container, currentTiles, newOrder) {
    var doc = container.ownerDocument;
    var markers = currentTiles.map(function (tile) {
        var marker = doc.createComment('uph-slot');
        container.insertBefore(marker, tile);
        return marker;
    });
    currentTiles.forEach(function (tile) { container.removeChild(tile); });
    newOrder.forEach(function (tile, i) { container.insertBefore(tile, markers[i]); });
    markers.forEach(function (marker) { container.removeChild(marker); });
    return newOrder.length;
}
/**
 * @property {Function}rankWithinContainer Orders one container's tiles by unit
 *          price. Only the family shared by most listings is ranked; tiles in
 *          another family, or with no usable unit price, keep their relative
 *          order and are parked after the ranked ones.
 * @param {Element} container element whose children are being ordered
 * @param {Array} tiles tiles in current DOM order, all children of container
 * @param {Function} unitOf maps a tile to {family, unit, price} or null
 * @param {boolean} descending true to rank most expensive first
 * @returns {number} how many tiles were ranked
 */
function rankWithinContainer(container, tiles, unitOf, descending) {
    var live = tiles.filter(function (tile) { return tile.parentElement === container; });
    if (live.length < 2) {
        return 0;
    }
    var entries = live.map(function (tile, i) {
        return { tile: tile, i: i, unit: unitOf(tile) };
    });
    var counts = {};
    entries.forEach(function (e) {
        if (e.unit) {
            counts[e.unit.family] = (counts[e.unit.family] || 0) + 1;
        }
    });
    var dominant = null;
    Object.keys(counts).forEach(function (family) {
        if (dominant === null || counts[family] > counts[dominant]) {
            dominant = family;
        }
    });
    if (dominant === null) {
        return 0;
    }
    var ranked = entries.filter(function (e) { return e.unit && e.unit.family === dominant; });
    var parked = entries.filter(function (e) { return !(e.unit && e.unit.family === dominant); });
    ranked.sort(function (a, b) {
        var delta = a.unit.price - b.unit.price;
        //equal unit prices keep the site's own ordering
        if (delta === 0) {
            return a.i - b.i;
        }
        return descending ? -delta : delta;
    });
    reorderInPlace(container, live, ranked.concat(parked).map(function (e) { return e.tile; }));
    return ranked.length;
}
/**
 * @property {Function}rankAll Ranks every container the tiles belong to, so a
 *          tile is never moved out of the layout it was rendered into.
 * @param {Array} tiles all product tiles, in document order
 * @param {Function} unitOf maps a tile to {family, unit, price} or null
 * @param {boolean} descending true to rank most expensive first
 * @returns {number} total tiles ranked
 */
function rankAll(tiles, unitOf, descending) {
    var ranked = 0;
    groupByParent(tiles).forEach(function (group) {
        ranked += rankWithinContainer(group.parent, group.items, unitOf, descending);
    });
    return ranked;
}

// ─── Sort control ─────────────────────────────────────────────────────────────

const SORT_CONTROL_ID = 'uph-sort-control';
const SORT_OPTION_VALUE = '__uph_unit_price__';
/**
 * @property {Function}findVisibleSortSelect Locates a site's own sort dropdown,
 *          but only when adding an option to it would actually be visible.
 *
 *          Amazon renders a hidden <select class="a-native-dropdown"> behind a
 *          custom widget and builds the visible list with its own JavaScript, so
 *          an appended <option> never appears. Such selects are rejected here;
 *          those sites get a button instead.
 * @param {Document} doc document to search
 * @returns {Element|null} a usable select, or null
 */
function findVisibleSortSelect(doc) {
    var selects = doc.querySelectorAll('select');
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < selects.length; i++) {
        var select = selects[i];
        //a select the site has replaced with its own widget is not user visible
        if (/a-native-dropdown/.test(select.className || '')) {
            continue;
        }
        if (select.getAttribute('aria-hidden') === 'true' || select.hidden) {
            continue;
        }
        var attrs = [select.id || '', select.getAttribute('name') || '',
            select.getAttribute('aria-label') || '',
            select.getAttribute('automation-id') || ''].join(' ');
        var score = /sort/i.test(attrs) ? 3 : 0;
        var optionText = '';
        for (var j = 0; j < select.options.length; j++) {
            optionText += ' ' + select.options[j].textContent;
        }
        if (/best\s*match|relevance|featured/i.test(optionText)) {
            score += 2;
        }
        if (/price.*(low|high)|(low|high).*price/i.test(optionText)) {
            score += 2;
        }
        if (score > bestScore) {
            bestScore = score;
            best = select;
        }
    }
    return bestScore >= 3 ? best : null;
}
/**
 * @property {Function}findSortAnchor Finds where a sort button belongs, closest
 *          to the site's own sort control so it reads as part of that UI.
 * @param {Document} doc document to search
 * @returns {Object|null} {parent, before} insertion point, or null
 */
function findSortAnchor(doc) {
    //Amazon: sit inside the same form as 'Sort by: [ Featured ]'
    var dropdown = doc.querySelector('span.a-dropdown-container');
    if (dropdown && dropdown.parentElement) {
        return { parent: dropdown.parentElement, before: dropdown.nextSibling };
    }
    //otherwise alongside whatever heading introduces the results
    var toolbar = doc.querySelector('.s-desktop-toolbar');
    if (toolbar && toolbar.parentElement) {
        return { parent: toolbar.parentElement, before: toolbar };
    }
    return null;
}
/**
 * @property {Function}buildSortButton Creates the sort control element.
 * @param {Document} doc owning document
 * @param {Function} onSort called when clicked, receives nothing
 * @returns {Element} the button
 */
function buildSortButton(doc, onSort) {
    var button = doc.createElement('button');
    button.id = SORT_CONTROL_ID;
    button.type = 'button';
    button.textContent = 'Unit Price ↕';
    button.setAttribute('style', [
        'cursor:pointer',
        'font-size:13px',
        'font-weight:600',
        'color:#007600',
        'background:#f0f9f0',
        'border:1px solid #c3e6c3',
        'border-radius:3px',
        'padding:4px 10px',
        'margin-left:8px',
        'vertical-align:middle',
        'white-space:nowrap'
    ].join(';'));
    button.addEventListener('click', onSort);
    return button;
}
/**
 * @property {Function}injectSortControl Adds a way to sort by unit price.
 *          Prefers the site's own dropdown when appending an option to it would
 *          be visible, and otherwise places a button next to that dropdown.
 * @param {Document} doc document to inject into
 * @param {Function} onSort invoked to perform the sort
 * @param {Element} fallbackAnchor element to insert before if no anchor is found
 * @returns {string|null} 'select', 'button', or null when nothing could be placed
 */
function injectSortControl(doc, onSort, fallbackAnchor) {
    if (doc.getElementById(SORT_CONTROL_ID) != null
        || doc.querySelector('option[value="' + SORT_OPTION_VALUE + '"]') != null) {
        return 'existing';
    }
    var select = findVisibleSortSelect(doc);
    if (select != null) {
        var option = doc.createElement('option');
        option.value = SORT_OPTION_VALUE;
        option.textContent = 'Unit price (' + (UNIT_SORT_DESCENDING ? 'high to low' : 'low to high') + ')';
        select.appendChild(option);
        attachSortInterceptor(select, onSort);
        return 'select';
    }
    var anchor = findSortAnchor(doc);
    var button = buildSortButton(doc, onSort);
    if (anchor != null) {
        anchor.parent.insertBefore(button, anchor.before);
        return 'button';
    }
    if (fallbackAnchor != null && fallbackAnchor.parentElement != null) {
        fallbackAnchor.parentElement.insertBefore(button, fallbackAnchor);
        return 'button';
    }
    return null;
}
/**
 * @property {Function}attachSortInterceptor Runs our sort instead of the site's.
 *          The listener is bound on the document in the capture phase so it runs
 *          before the select's own handlers; Costco submits the form from an
 *          inline onchange attribute, which would otherwise reload the page.
 * @param {Element} select the sort dropdown our option was added to
 * @param {Function} onSort invoked when our option is chosen
 * @returns no return value
 */
function attachSortInterceptor(select, onSort) {
    if (select.unitSortBound) {
        return;
    }
    select.unitSortBound = true;
    select.ownerDocument.addEventListener('change', function (event) {
        if (event.target !== select) {
            return;
        }
        if (select.value !== SORT_OPTION_VALUE) {
            return;
        }
        event.stopPropagation();
        event.preventDefault();
        onSort();
    }, true);
}


// ─── Extension bootstrap ──────────────────────────────────────────────────────

/*
 * Site rules for the Chrome extension. `capacity_label` is queried inside each
 * discovered product card rather than across the whole document, so a page with
 * more price nodes than titles cannot mispair them.
 */
const RULE_SET = {
    'https://www.harristeeter.com/p/': {
        price_label: "data",
        capacity_label: "span[id=ProductDetails-sellBy-unit]",
        function: harrisConverter,
        label_type: 'value',
        append_function: appendForHarris,
        website_type: 'static',
        //a single product page has nothing to sort
        sortable: false
    },
    'https://www.harristeeter.com/pl/': {
        price_label: "data",
        capacity_label: "span[class='kds-Text--s text-neutral-more-prominent']",
        function: harrisConverter,
        label_type: 'value',
        append_function: appendForHarris,
        website_type: 'static',
        sortable: true
    },
    'https://www.harristeeter.com/search': {
        price_label: "data",
        capacity_label: "span[class='kds-Text--s text-neutral-more-prominent']",
        function: harrisConverter,
        label_type: 'value',
        append_function: appendForHarris,
        website_type: 'static',
        sortable: true
    },
    'https://www.costco.com/': {
        price_label: 'div[class=price]',
        capacity_label: 'span[class=description]',
        function: costcoConverter,
        label_type: 'text',
        append_function: appendForCostco,
        website_type: 'static',
        sortable: true
    },
    'https://www.target.com/s': {
        price_label: "span[data-test=current-price]",
        capacity_label: "div[class='Truncate-sc-10p6c43-0 dWgRjr']",
        function: costcoConverter, // target could share the converter with costco.
        label_type: 'text',
        append_function: appendForTarget,
        website_type: 'dynamic',
        sortable: true
    },
    'https://www.amazon.com/s': {
        //the visible price is split across spans; .a-offscreen holds the whole
        //amount as one string. data-a-color=base skips struck-through list prices
        //and price-recipe skips the per-variant prices inside a card.
        price_label: "[data-cy=price-recipe] .a-price[data-a-color=base] .a-offscreen",
        capacity_label: "[data-cy=title-recipe] h2 span",
        function: amazonConverter,
        label_type: 'text',
        append_function: appendForAmazon,
        website_type: 'static',
        sortable: true
    },
    /*
     * The cart states each row's price and title on the row element, so it is
     * scanned by its own function and carries none of the selectors the
     * selector-pairing scan in addListPriceTips reads.
     */
    'https://www.amazon.com/gp/cart/': {
        scan: addAmazonCartTips,
        website_type: 'live',
        //the shopper chose this order, so leave it alone
        sortable: false
    },
    'https://www.wholefoodsmarket.com/search': {
        price_label: "span[class=regular_price]",
        capacity_label: "h2[data-testid=product-tile-name]",
        //function: targetConverter,
        label_type: 'text',
        append_function: appendForTarget,
        website_type: 'dynamic',
        sortable: true
    }
};
const TARGET_URL_PREFIX = [
    'https://www.harristeeter.com/p/',
    'https://www.harristeeter.com/search',
    'https://www.costco.com/',
    'https://www.target.com/s',
    'https://www.wholefoodsmarket.com/search',
    'https://www.harristeeter.com/pl/',
    'https://www.amazon.com/s',
    'https://www.amazon.com/gp/cart/'
];
/** Items recorded by the most recent addListPriceTips() scan. */
var COLLECTED_ITEMS = [];
/** True once the user has asked for unit price order. */
var UNIT_SORT_ACTIVE = false;
/** Set while we reorder, so our own DOM writes do not retrigger the observer. */
var SORT_IN_PROGRESS = false;
var RESORT_TIMER = null;

(function () {
    if (typeof window === 'undefined' || typeof process === 'object') {
        return;
    }
    var url = window.location.href.toLowerCase();
    for (let i = 0; i < TARGET_URL_PREFIX.length; i++) {
        if (url.startsWith(TARGET_URL_PREFIX[i])) {
            var rule = RULE_SET[TARGET_URL_PREFIX[i]];
            if (rule.website_type == 'static') {
                addListPriceTips(TARGET_URL_PREFIX[i]);
                if (rule.sortable) {
                    injectSortOption();
                }
            } else if (rule.website_type == 'live') {
                //server rendered, so tag it now, and again after each of the
                //re-renders the site does in place, such as a cart quantity change
                rule.scan();
                watchForRerenders(TARGET_URL_PREFIX[i]);
            } else if (rule.website_type == 'dynamic') {
                window.addEventListener("wheel", event => {
                    addListPriceTips(TARGET_URL_PREFIX[i]);
                });
                if (rule.sortable) {
                    //the grid is not rendered yet on a dynamic site, so the
                    //observer both injects the control and keeps it applied
                    watchForRerenders(TARGET_URL_PREFIX[i]);
                }
            }
        }
    }
})();

/**
 * @property {Function}addListPriceTips Scans a page, tags every product with its
 *          unit price and records what was found for sorting.
 * @param {string} url_prefix the unique identifier prefix of target url.
 * @returns {number} how many price labels were found
 */
function addListPriceTips(url_prefix) {
    var rule = RULE_SET[url_prefix];
    var totalPrice = document.querySelectorAll(rule.price_label);
    var totalVolumn = document.querySelectorAll(rule.capacity_label);
    var labelType = rule.label_type;
    var len = totalPrice.length;
    //a rule without a converter (Whole Foods) can still be scanned, it just
    //produces no unit prices, so skip conversion instead of throwing
    var converter = rule.function;

    var scanned = [];
    for (let i = 0; i < len; i++) {
        var priceEl = totalPrice[i];
        if (priceEl == null) {
            continue;
        }
        var placement = findTileAndGrid(priceEl, totalPrice);
        //read the capacity from inside this product's own card. Only a page with
        //a single product has no card to search, so fall back to pairing by
        //index there, which is all a detail page needs.
        var capacityEl = placement ? placement.tile.querySelector(rule.capacity_label) : null;
        if (capacityEl == null) {
            capacityEl = totalVolumn[i];
        }
        if (capacityEl == null) {
            continue;
        }
        var rawPrice = labelType === 'value' ? priceEl.value : priceEl.textContent;
        var convertedResult = null;
        if (converter) {
            convertedResult = addTipsHelper(rawPrice, capacityEl.textContent, converter, rule.append_function, i);
        }
        scanned.push({ priceEl: priceEl, placement: placement, result: convertedResult });
    }
    COLLECTED_ITEMS = buildSortableItems(scanned);
    return len;
}
/**
 * @property {Function}addTipsHelper Converts one product and appends its tag.
 * @param {string} price the raw price value extracted from labels
 * @param {string} title the raw capacity value extracted from labels
 * @param {Function} func the converter for this site
 * @param {Function} appendFun the display function for this site
 * @param {number} index position of the product in the scan
 * @returns {Object|null} the converted result
 */
function addTipsHelper(price, title, func, appendFun, index) {
    var convertedResult = func(price, title);
    if (convertedResult != null && appendFun) {
        appendFun(convertedResult, index);
    }
    return convertedResult;
}
/**
 * @property {Function}buildSortableItems Turns a raw scan into sortable records.
 * @param {Array} scanned [{priceEl, placement, result}] from addListPriceTips
 * @returns {Array} records carrying tile, grid and normalized unit price
 */
function buildSortableItems(scanned) {
    var items = [];
    for (var i = 0; i < scanned.length; i++) {
        var entry = scanned[i];
        if (entry.placement == null) {
            continue;
        }
        var result = entry.result;
        items.push({
            priceEl: entry.priceEl,
            tile: entry.placement.tile,
            grid: entry.placement.grid,
            normalized: result ? normalizeUnitPrice(result.unitPrice, result.rawUnit) : null,
            originalIndex: indexInParent(entry.placement.tile)
        });
    }
    return items;
}
function appendForCostco(convertedResult, index) {
    var priceSpan = "[" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    document.getElementsByClassName('price')[index].append(priceSpan);
}
function appendForHarris(convertedResult, index) {
    //providedBySite is set by harrisConverter when the website already rendered
    //its own unit price, in which case there is nothing to append.
    if (convertedResult.providedBySite) {
        return;
    }
    var priceSpan = document.createElement('span');
    priceSpan.innerHTML = "[$" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    priceSpan.className = 'kds-Price-promotional-dropCaps';
    //left border/margin fails to work
    priceSpan.style = "font-size: 16px; left-margin: 20px";
    var insertedTag = document.getElementsByClassName('kds-Price-promotional kds-Price-promotional--decorated')[index];
    if (insertedTag != null) {
        insertedTag.appendChild(priceSpan);
    }
}
function appendForTarget(convertedResult, index) {
    var priceSpan = "[" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    var priceEl = document.querySelectorAll('span[data-test=current-price]')[index];
    if (priceEl != null && !priceEl.textContent.endsWith('.')) {
        priceEl.append(priceSpan + '.');
    }
}
/**
 * @property {Function}appendForAmazon Adds the unit price tag to an Amazon card.
 *          The matched .a-offscreen span is screen-reader only, so the tag goes
 *          on the visible price block instead of next to the matched node.
 * @param {Object} convertedResult the converted price and unit
 * @param {number} index position of the product in the scan
 * @returns no return value
 */
function appendForAmazon(convertedResult, index) {
    var priceEl = document.querySelectorAll(RULE_SET['https://www.amazon.com/s'].price_label)[index];
    if (priceEl == null) {
        return;
    }
    var container = priceEl.closest('[data-cy=price-recipe]') || priceEl.parentElement;
    if (container == null || container.querySelector('.unit-price-tip') != null) {
        return;
    }
    var tip = document.createElement('span');
    tip.className = 'unit-price-tip';
    tip.style = 'font-size: 12px; color: #565959; margin-left: 6px;';
    tip.textContent = '[$' + convertedResult.finalPrice + ' / ' + convertedResult.finalUnit + ']';
    container.appendChild(tip);
}
/**
 * @property {Function}addAmazonCartTips Tags every row of the Amazon cart with
 *          the price of one item out of the pack it is sold in. Saved-for-later
 *          rows are tagged too: those are the ones being compared before buying.
 * @returns {number} how many rows were tagged
 */
function addAmazonCartTips() {
    return eachCartRow(document, function (container, convertedResult) {
        if (container.querySelector('.unit-price-tip') != null) {
            return;
        }
        var tip = document.createElement('span');
        tip.className = 'unit-price-tip';
        tip.style = 'font-size: 12px; color: #565959; margin-left: 6px;';
        tip.textContent = '[$' + convertedResult.finalPrice + ' / ' + convertedResult.finalUnit + ']';
        container.appendChild(tip);
    });
}
/**
 * @property {Function}sortByUnitPrice Sorts every grid found in the last scan.
 * @param {Object} options {descending} to invert the ranking
 * @returns {number} total number of tiles ranked
 */
function sortByUnitPrice(options) {
    var descending = options ? !!options.descending : UNIT_SORT_DESCENDING;
    var byTile = new Map();
    COLLECTED_ITEMS.forEach(function (item) { byTile.set(item.tile, item); });
    SORT_IN_PROGRESS = true;
    var ranked = 0;
    try {
        ranked = rankAll(
            COLLECTED_ITEMS.map(function (item) { return item.tile; }),
            function (tile) {
                var item = byTile.get(tile);
                return item ? item.normalized : null;
            },
            descending
        );
    } finally {
        SORT_IN_PROGRESS = false;
    }
    return ranked;
}
/**
 * @property {Function}restoreOriginalOrder Puts tiles back in the order the site
 *                                          originally rendered them.
 * @returns {number} how many tiles were restored
 */
function restoreOriginalOrder() {
    SORT_IN_PROGRESS = true;
    var restored = 0;
    try {
        groupByParent(COLLECTED_ITEMS.map(function (item) { return item.tile; }))
            .forEach(function (group) {
                var items = group.items.map(function (tile) {
                    return COLLECTED_ITEMS.find(function (i) { return i.tile === tile; });
                });
                if (items.length < 2) {
                    return;
                }
                var current = items.slice().sort(function (a, b) {
                    return indexInParent(a.tile) - indexInParent(b.tile);
                });
                var original = items.slice().sort(function (a, b) {
                    return a.originalIndex - b.originalIndex;
                });
                restored += reorderInPlace(
                    group.parent,
                    current.map(function (i) { return i.tile; }),
                    original.map(function (i) { return i.tile; })
                );
            });
    } finally {
        SORT_IN_PROGRESS = false;
    }
    return restored;
}
/**
 * @property {Function}dominantGrid The grid holding the most scanned products.
 * @returns {Element|null} that grid, or null when nothing was scanned
 */
function dominantGrid() {
    var groups = groupByParent(COLLECTED_ITEMS.map(function (item) { return item.tile; }));
    var best = null;
    groups.forEach(function (group) {
        if (best === null || group.items.length > best.items.length) {
            best = group;
        }
    });
    return best === null ? null : best.parent;
}
/** Document-bound wrapper, so callers do not have to pass the document. */
function findNativeSortSelect() {
    return findVisibleSortSelect(document);
}
/**
 * @property {Function}injectSortOption Adds a way to sort by unit price, into the
 *          site's own dropdown where that is visible and as a button otherwise.
 * @returns {boolean} true when a control is now available
 */
function injectSortOption() {
    var placed = injectSortControl(document, function () {
        //clicking again puts the site's own order back
        UNIT_SORT_ACTIVE = !UNIT_SORT_ACTIVE;
        if (UNIT_SORT_ACTIVE) {
            sortByUnitPrice({ descending: UNIT_SORT_DESCENDING });
        } else {
            restoreOriginalOrder();
        }
        var button = document.getElementById(SORT_CONTROL_ID);
        if (button != null) {
            button.textContent = UNIT_SORT_ACTIVE ? 'Unit Price ✓' : 'Unit Price ↕';
        }
    }, dominantGrid());
    return placed != null;
}
/**
 * @property {Function}watchForRerenders Keeps the sort applied on sites that
 *          rebuild their grid, such as Target. Rescans and reapplies after the
 *          DOM settles, and ignores the mutations our own reordering causes.
 * @param {string} url_prefix identifies which RULE_SET entry to rescan with
 * @returns no return value
 */
function watchForRerenders(url_prefix) {
    if (typeof MutationObserver === 'undefined' || document.body == null) {
        return;
    }
    new MutationObserver(function () {
        if (SORT_IN_PROGRESS) {
            return;
        }
        clearTimeout(RESORT_TIMER);
        RESORT_TIMER = setTimeout(function () {
            var rule = RULE_SET[url_prefix];
            if (rule.scan) {
                rule.scan();
            } else {
                addListPriceTips(url_prefix);
            }
            if (!rule.sortable) {
                return;
            }
            injectSortOption();
            if (UNIT_SORT_ACTIVE) {
                sortByUnitPrice({ descending: UNIT_SORT_DESCENDING });
            }
        }, 300);
    }).observe(document.body, { childList: true, subtree: true });
}

if (typeof process === "object" && typeof require === "function") {
    module.exports = {
        addListPriceTips,
        harrisConverter,
        costcoConverter,
        amazonConverter,
        appendForHarris,
        appendForCostco,
        appendForTarget,
        appendForAmazon,
        addAmazonCartTips,
        eachCartRow,
        cartRowPrice,
        cartRowTitle,
        lookupUnit,
        normalizeUnitPrice,
        parseProvidedUnitPrice,
        findTileAndGrid,
        reorderInPlace,
        rankAll,
        sortByUnitPrice,
        restoreOriginalOrder,
        findNativeSortSelect,
        findVisibleSortSelect,
        findSortAnchor,
        injectSortOption,
        SORT_CONTROL_ID,
        SORT_OPTION_VALUE,
        getCollectedItems: function () { return COLLECTED_ITEMS; },
        setUnitSystem: function (system) { UNIT_SYSTEM = system; }
    };
}
