// ===========================================================================
// CONFIGURATION
// ===========================================================================
/**
 * Base units that unit prices are converted to before they are compared.
 *   'us'     -> weight in $/lb, volume in $/fl oz, count in $/count
 *   'metric' -> weight in $/kg, volume in $/L,     count in $/count
 * Only affects sorting and the sort tooltip; the price tags appended to each
 * product still show the unit the site itself used.
 */
var UNIT_SYSTEM = 'us';
/** Sort direction used by the injected sort option. */
var UNIT_SORT_DESCENDING = false;
// ===========================================================================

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
        function: costcoConverter,
        label_type: 'text',
        append_function: appendForAmazon,
        website_type: 'static',
        sortable: true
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
    'https://www.amazon.com/s'
];
const REGEX = {
    unit : 'gal|g|kg|lbs|lb|fl oz|oz|qt|fl. oz|ml|litter|Litter|l|L',
    //longest alternatives first so '5pcs' matches 'pcs' rather than stopping at 'pc'.
    //Amazon sellers write quantities as '5PCS', '3Pack', '6-Pack' and '1Set'.
    quant : 'packs|pack|counts|count|pcs|pc|sets|set|ct|pk',
    float : "\\d+\\.?\\d*?(?:\\s*-\\s*\\d+\\.?\\d*?)?"
};
(function () {
    var host = window.location.host.toLowerCase();
    window.priceTipEnabled = true;
    console.log(host)
    var url = window.location.href.toLowerCase();
    for (let i = 0; i < TARGET_URL_PREFIX.length; i++) {
        if (url.startsWith(TARGET_URL_PREFIX[i])) {
            var rule = RULE_SET[TARGET_URL_PREFIX[i]];
            if (rule.website_type == 'static') {
                addListPriceTips(TARGET_URL_PREFIX[i])
                if (rule.sortable) {
                    injectSortOption()
                }
            } else if (rule.website_type == 'dynamic') {
                window.addEventListener("wheel", event => {
                    addListPriceTips(TARGET_URL_PREFIX[i])
                })
                if (rule.sortable) {
                    //the grid is not rendered yet on a dynamic site, so the
                    //observer both injects the control and keeps it applied
                    watchForRerenders(TARGET_URL_PREFIX[i])
                }
            }
        }
    }
})();
/**
 * @property {Function}addListPriceTips Acts like an controller. Designated different converter 
 *                                      and append function for 'addTipsHelper()' according to 'url_prefix' 
 * @param {string} url_prefix the unique identifier prefix of target url.
 * @returns no return value
 */
function addListPriceTips(url_prefix) {
    console.log('addListPriceTips_ is called:' + url_prefix);
    // query didn't work for 'Target' website
    //console.log(document);
    var totalPrice = document.querySelectorAll(RULE_SET[url_prefix].price_label);
    var totalVolumn = document.querySelectorAll(RULE_SET[url_prefix].capacity_label);
    //console.log(RULE_SET[url_prefix].price_label);
    //console.log('len: '+totalPrice.length);
    //console.log('price: ' + totalPrice[0].textContent);
    //console.log('volume: ', totalVolumn[0].textContent);

    var labelType = RULE_SET[url_prefix].label_type;
    var len = totalPrice.length;
    //a rule without a converter (Whole Foods) can still be scanned, it just
    //produces no unit prices, so bail out instead of throwing on func().
    var converter = RULE_SET[url_prefix].function;

    var scanned = [];
    for (let i = 0; i < len; i++) {
        //loose == also catches the undefined returned when the price and
        //capacity NodeLists are of different lengths
        if (totalPrice[i] == null || totalVolumn[i] == null) {
            continue;
        }
        var rawPrice = labelType === 'value' ? totalPrice[i].value : totalPrice[i].textContent;
        var convertedResult = null;
        if (converter) {
            convertedResult = addTipsHelper(rawPrice, totalVolumn[i].textContent, converter, RULE_SET[url_prefix].append_function, i);
        }
        scanned.push({ priceEl: totalPrice[i], result: convertedResult });
    }
    COLLECTED_ITEMS = buildSortableItems(scanned, totalPrice);
    console.log(len);
    return len;
}
/**
 * @property {Function}addTipsHelper Acts like an executor. Finished the unit calculating and converting according to the given params.
 * @param {string} price the raw price value extracted from labels
 * @param {string} title the raw title value extracted from labels. Volumn is matched using regex from title.
 * @returns no return value
 */
function addTipsHelper(price, title, func, appendFun, index) {
    var convertedResult = func(price, title);
    if (convertedResult != null) {
        console.log(convertedResult.finalPrice + '/' + convertedResult.finalUnit);
        appendFun(convertedResult, index);
    }
    return convertedResult;
}
function appendForCostco(convertedResult, index) {
    console.log('unit price:' + convertedResult.finalPrice, 'unit: ' + convertedResult.finalUnit);
    var priceSpan = "[" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    document.getElementsByClassName('price')[index].append(priceSpan);
}
function appendForHarris(convertedResult, index) {
    var priceSpan = document.createElement('span');
    priceSpan.innerHTML = "[" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    priceSpan.className = 'kds-Price-promotional-dropCaps';
    //left border/margin fails to work
    priceSpan.style = "font-size: 16px; left-margin: 20px";

    //following line is originally working
    //document.getElementsByClassName('kds-Price-promotional kds-Price-promotional--decorated')[index].appendChild(priceSpan);

    //following is trying to solve discount item issue, still require testing
    //providedBySite is set by harrisConverter when the website already rendered
    //its own unit price, in which case there is nothing to append.
    if (!convertedResult.providedBySite) {
        priceSpan.innerHTML = "[$" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";

        priceSpan.className = 'kds-Price-promotional-dropCaps';
        //left border/margin fails to work
        priceSpan.style = "font-size: 16px; left-margin: 20px";

        //not elegant, but works
        //use the length of class name to determine whether the item is having discount
        //if the item is having discount, the length should be 54
        //if the item is not having discount, the length should be 83
        var insertedTag = document.getElementsByClassName('kds-Price-promotional kds-Price-promotional--decorated')[index];
        if (insertedTag.className.length == 54) {
            insertedTag.appendChild(priceSpan);
        } else if (insertedTag.className.length == 83) {
            insertedTag.appendChild(priceSpan);
        } else {
            alert("ERROR: not tag to insert span");
        }


        //try to change CSS, this need to use append(), but failed because is regarded as string
        // var priceSpan = "<span class=\"kds-Price-promotional-dropCaps\">"+testResult.finalPrice+" / "+testResult.finalUnit+"</span>";
        // document.getElementsByClassName('kds-Price-promotional kds-Price-promotional--plain kds-Price-promotional--decorated')[0].append(priceSpan);

    } else {
        console.log("Price/unit is already provided.")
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
    var prices = document.querySelectorAll(RULE_SET['https://www.amazon.com/s'].price_label);
    var priceEl = prices[index];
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
function appendForTarget(convertedResult, index) {
    var priceSpan = "[" + convertedResult.finalPrice + " / " + convertedResult.finalUnit + "]";
    if (!document.querySelectorAll('span[data-test=current-price]')[index].textContent.endsWith('.')) {
        document.querySelectorAll('span[data-test=current-price]')[index].append(priceSpan + '.');
    }
}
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
        }
    } else {
        //quantity cannot solve 1/2 yet
        //quantity can already solve 0.5 by yZhu
        var itemQuantity = title.match(/([1-9]\d*\.?\d*)|(0\.\d*[1-9])/)[0];
        //console.log(itemQuantity);

        //optimize to solve special cases as '20 ct 0.85'
        var itemUnit = title.match(/\s((([a-zA-Z]*\s?[a-zA-Z]+)*))/)[1];
        //console.log(itemUnit);
        var itemPriceByUnit = parseFloat(price) / parseFloat(itemQuantity);
        //cut long tails after digit
        itemPriceByUnit = itemPriceByUnit.toFixed(3);
        //console.log(itemPriceByUnit);


        switch (itemUnit) {
            case 'gal': itemFinalUnit = 'gal';
                break;
            case 'oz': itemFinalUnit = 'oz';
                break;
            case 'fl oz': itemFinalUnit = 'oz';
                break;
            case 'ct': itemFinalUnit = 'count';
                break;
            case 'lb': itemFinalUnit = 'lb';
                break;
            case 'pack': itemFinalUnit = 'pack';
                break;
            case 'pk': itemFinalUnit = 'pack';
                break;
            case 'bottles': itemFinalUnit = 'Bottle';
                break;
            case 'cans': itemFinalUnit = 'can';
                break;
            case 'L': itemFinalUnit = 'L';
                break;
            case 'l': itemFinalUnit = 'L';
                break;
            case 'ml': itemFinalUnit = 'ml';
                break;
            case 'unit': itemFinalUnit = 'unit';
                break;
            case 'box': itemFinalUnit = 'box';
                break;
            case 'boxes': itemFinalUnit = 'box';
                break;
            case 'suit': itemFinalUnit = 'suit';
                break;
            case 'suits': itemFinalUnit = 'suit';
                break;
            case 'bag': itemFinalUnit = 'bag';
                break;
            case 'bags': itemFinalUnit = 'bag';
                break;
            //may be some other units else?

            default: itemFinalUnit = 'unknown unit';
        }

        if (itemPriceByUnit > 1000 || itemPriceByUnit < 0) {
            return null;
        }
        else {
            //console.log("Hihi");
            return {
                finalPrice: itemPriceByUnit,
                finalUnit: itemFinalUnit,
                //itemUnit is kept verbatim because finalUnit collapses 'fl oz'
                //into 'oz', which would confuse volume with weight when sorting.
                rawUnit: itemUnit,
                unitPrice: parseFloat(itemPriceByUnit)
            };
        }
    }
}

function costcoConverter(price, title) {
    title = title.trim().toLowerCase();
    console.log('title: ' + title);
    price = parseFloat(price.trim().substring(1));
    var regQuant = REGEX.quant;
    var regUnit = REGEX.unit;
    var regFloat = REGEX.float;
    var unitMatcher = new RegExp('(' + regFloat + ')-?\\s*?' + '('+ regUnit + ')');
    var quantMatcher = new RegExp('(' + regFloat + ')-?\\s*?' + '('+ regQuant + ')');
    var matchQuant = null;
    var matchUnit = null;
    matchQuant = quantMatcher.exec(title);
    matchUnit = unitMatcher.exec(title);
    var unit = ' ';
    var count = 'count';
    var quant = 1;
    var capacity = 1;
    if(matchQuant!=null){
        console.log(matchQuant[0]);
        count = matchQuant[2];
        quant = parseFloat(matchQuant[1]);
    }
    if(matchUnit!=null){
        console.log(matchUnit[0]);
        unit = matchUnit[2];
        capacity = parseFloat(matchUnit[1]);
    }
    var unitPrice = parseFloat(price) / (capacity*quant);
    if(unit === ' ' ){
        unit = count;
    }
    return {
        finalUnit: unit,
        finalPrice: Math.round(unitPrice * 100) / 100,
        //finalPrice is rounded to cents for display, which collapses ties
        //between cheap-per-unit items. Sorting uses the unrounded value.
        rawUnit: unit,
        unitPrice: unitPrice
    };

}

// ===========================================================================
// UNIT NORMALIZATION
// ===========================================================================
/**
 * Every unit the converters can emit, expressed in one reference unit per
 * family: grams for weight, millilitres for volume, items for count.
 * Two products are only ever compared when they share a family, so a $/oz
 * item is never ranked against a $/count one.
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
    //'litter' is a misspelling the existing REGEX table already accepts
    define('volume', 1000, ['l', 'liter', 'liters', 'litre', 'litres', 'litter']);
    define('volume', 29.5735295625, ['fl oz', 'fl ozs', 'floz', 'fluid ounce', 'fluid ounces']);
    define('volume', 473.176473, ['pt', 'pint', 'pints']);
    define('volume', 946.352946, ['qt', 'quart', 'quarts']);
    define('volume', 3785.411784, ['gal', 'gallon', 'gallons']);

    define('count', 1, ['ct', 'count', 'counts', 'pack', 'packs', 'pk', 'pkg', 'piece',
        'pieces', 'pc', 'pcs', 'ea', 'each', 'unit', 'units', 'box', 'boxes', 'bag',
        'bags', 'can', 'cans', 'bottle', 'bottles', 'roll', 'rolls', 'suit', 'suits']);
    define('count', 12, ['dozen', 'dozens']);
    return defs;
})();
/** The unit each family is reported in, per configured system. */
const BASE_UNITS = {
    us: {
        weight: { unit: 'lb', size: 453.59237 },
        volume: { unit: 'fl oz', size: 29.5735295625 },
        count: { unit: 'count', size: 1 }
    },
    metric: {
        weight: { unit: 'kg', size: 1000 },
        volume: { unit: 'L', size: 1000 },
        count: { unit: 'count', size: 1 }
    }
};
/**
 * @property {Function}lookupUnit Resolves a raw unit string to its definition.
 * @param {string} rawUnit unit exactly as it appeared in the product title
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
 * @property {Function}normalizeUnitPrice Converts a price-per-raw-unit into a
 *                                        price per configured base unit.
 * @param {number} price price for one rawUnit of the product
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

// ===========================================================================
// SORTING
// ===========================================================================
/** Items recorded by the most recent addListPriceTips() scan. */
var COLLECTED_ITEMS = [];
/** True once the user has picked the injected sort option. */
var UNIT_SORT_ACTIVE = false;
/** Set while we reorder, so our own DOM writes do not retrigger the observer. */
var SORT_IN_PROGRESS = false;
var RESORT_TIMER = null;
const UNIT_SORT_OPTION_VALUE = '__unit_price__';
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
 *          Target's card classnames are build-hashed and change on every deploy.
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
 * @property {Function}buildSortableItems Turns a raw scan into sortable records.
 * @param {Array} scanned [{priceEl, result}] produced by addListPriceTips
 * @param {NodeList} priceEls every price element found on the page
 * @returns {Array} records carrying tile, grid and normalized unit price
 */
function buildSortableItems(scanned, priceEls) {
    var items = [];
    for (var i = 0; i < scanned.length; i++) {
        var entry = scanned[i];
        var placement = findTileAndGrid(entry.priceEl, priceEls);
        if (placement == null) {
            continue;
        }
        var result = entry.result;
        var normalized = result ? normalizeUnitPrice(result.unitPrice, result.rawUnit) : null;
        items.push({
            priceEl: entry.priceEl,
            tile: placement.tile,
            grid: placement.grid,
            normalized: normalized,
            originalIndex: indexInParent(placement.tile)
        });
    }
    return items;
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
 * @property {Function}reorderInPlace Rearranges tiles without disturbing any
 *          other child of the grid. The slots the tiles currently occupy are
 *          marked, the tiles lifted out, then reinserted in the new order, so
 *          adverts, banners and not-yet-loaded placeholder cells keep their
 *          positions instead of being swept to the end.
 * @param {Element} grid the container holding the tiles
 * @param {Array} currentTiles tiles in their present DOM order
 * @param {Array} newOrder the same tiles in the desired order
 * @returns {number} how many tiles were placed
 */
function reorderInPlace(grid, currentTiles, newOrder) {
    var doc = grid.ownerDocument;
    var markers = currentTiles.map(function (tile) {
        var marker = doc.createComment('unit-price-slot');
        grid.insertBefore(marker, tile);
        return marker;
    });
    currentTiles.forEach(function (tile) { grid.removeChild(tile); });
    newOrder.forEach(function (tile, i) { grid.insertBefore(tile, markers[i]); });
    markers.forEach(function (marker) { grid.removeChild(marker); });
    return newOrder.length;
}
/**
 * @property {Function}sortGrid Sorts one grid's tiles by normalized unit price.
 *          Only the family shared by most items on the page is ranked; items in
 *          a different family, or with no usable unit price at all, keep their
 *          relative order and are parked after the ranked ones.
 * @param {Element} grid container to sort within
 * @param {Array} items records belonging to that grid
 * @param {boolean} descending true to rank most expensive first
 * @returns {number} how many tiles were ranked
 */
function sortGrid(grid, items, descending) {
    var live = items.filter(function (it) { return it.tile.parentElement === grid; });
    if (live.length < 2) {
        return 0;
    }
    var counts = {};
    live.forEach(function (it) {
        if (it.normalized) {
            counts[it.normalized.family] = (counts[it.normalized.family] || 0) + 1;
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
    var current = live.slice().sort(function (a, b) {
        return indexInParent(a.tile) - indexInParent(b.tile);
    });
    var ranked = [];
    var parked = [];
    current.forEach(function (it) {
        if (it.normalized && it.normalized.family === dominant) {
            ranked.push(it);
        } else {
            parked.push(it);
        }
    });
    ranked.sort(function (a, b) {
        var delta = a.normalized.price - b.normalized.price;
        if (delta !== 0) {
            return descending ? -delta : delta;
        }
        //stable: equal unit prices keep the site's own ordering
        return current.indexOf(a) - current.indexOf(b);
    });
    var newOrder = ranked.concat(parked).map(function (it) { return it.tile; });
    reorderInPlace(grid, current.map(function (it) { return it.tile; }), newOrder);
    return ranked.length;
}
/**
 * @property {Function}sortByUnitPrice Sorts every grid found in the last scan.
 * @param {Object} options {descending} to invert the ranking
 * @returns {number} total number of tiles ranked across all grids
 */
function sortByUnitPrice(options) {
    var descending = options ? !!options.descending : UNIT_SORT_DESCENDING;
    var grids = [];
    var byGrid = [];
    COLLECTED_ITEMS.forEach(function (it) {
        var at = grids.indexOf(it.grid);
        if (at === -1) {
            grids.push(it.grid);
            byGrid.push([it]);
        } else {
            byGrid[at].push(it);
        }
    });
    SORT_IN_PROGRESS = true;
    var ranked = 0;
    try {
        for (var i = 0; i < grids.length; i++) {
            ranked += sortGrid(grids[i], byGrid[i], descending);
        }
    } finally {
        SORT_IN_PROGRESS = false;
    }
    console.log('sorted ' + ranked + ' items by unit price');
    return ranked;
}
/**
 * @property {Function}restoreOriginalOrder Puts tiles back in the order the site
 *                                          originally rendered them.
 * @returns {number} how many tiles were restored
 */
function restoreOriginalOrder() {
    var grids = [];
    var byGrid = [];
    COLLECTED_ITEMS.forEach(function (it) {
        var at = grids.indexOf(it.grid);
        if (at === -1) {
            grids.push(it.grid);
            byGrid.push([it]);
        } else {
            byGrid[at].push(it);
        }
    });
    SORT_IN_PROGRESS = true;
    var restored = 0;
    try {
        for (var i = 0; i < grids.length; i++) {
            var live = byGrid[i].filter(function (it) { return it.tile.parentElement === grids[i]; });
            if (live.length < 2) {
                continue;
            }
            var current = live.slice().sort(function (a, b) {
                return indexInParent(a.tile) - indexInParent(b.tile);
            });
            var original = live.slice().sort(function (a, b) {
                return a.originalIndex - b.originalIndex;
            });
            restored += reorderInPlace(
                grids[i],
                current.map(function (it) { return it.tile; }),
                original.map(function (it) { return it.tile; })
            );
        }
    } finally {
        SORT_IN_PROGRESS = false;
    }
    return restored;
}

// ===========================================================================
// SORT CONTROL INJECTION
// ===========================================================================
/**
 * @property {Function}findNativeSortSelect Locates the site's own sort dropdown.
 *          Costco exposes a plain <select id="sort_by">. Harris Teeter and Target
 *          build theirs client side, so the control is scored by its attributes
 *          and option labels rather than matched by a hardcoded selector.
 * @returns {Element|null} the best matching select, or null if none looks right
 */
function findNativeSortSelect() {
    var selects = document.querySelectorAll('select');
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < selects.length; i++) {
        var select = selects[i];
        var attrs = [select.id || '', select.getAttribute('name') || '',
            select.getAttribute('aria-label') || '', select.getAttribute('automation-id') || ''].join(' ');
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
 * @property {Function}attachSortInterceptor Runs our sort instead of the site's.
 *          The listener is bound on the document in the capture phase so it runs
 *          before the select's own handlers; Costco submits the form from an
 *          inline onchange attribute, which would otherwise reload the page.
 * @param {Element} select the sort dropdown our option was added to
 * @returns no return value
 */
function attachSortInterceptor(select) {
    if (select.unitSortBound) {
        return;
    }
    select.unitSortBound = true;
    select.ownerDocument.addEventListener('change', function (event) {
        if (event.target !== select) {
            return;
        }
        if (select.value !== UNIT_SORT_OPTION_VALUE) {
            //the shopper picked one of the site's own sort orders
            if (UNIT_SORT_ACTIVE) {
                UNIT_SORT_ACTIVE = false;
                restoreOriginalOrder();
            }
            return;
        }
        event.stopPropagation();
        event.preventDefault();
        UNIT_SORT_ACTIVE = true;
        sortByUnitPrice({ descending: UNIT_SORT_DESCENDING });
    }, true);
}
/**
 * @property {Function}injectSortOption Adds 'Unit price' to the site's sort
 *          dropdown, falling back to a standalone button when the page has no
 *          sort control we can recognise.
 * @returns {boolean} true when a control is now available
 */
function injectSortOption() {
    if (document.querySelector('option[value="' + UNIT_SORT_OPTION_VALUE + '"]') != null) {
        return true;
    }
    var select = findNativeSortSelect();
    if (select == null) {
        return injectFallbackButton();
    }
    var option = document.createElement('option');
    option.value = UNIT_SORT_OPTION_VALUE;
    option.textContent = 'Unit price (' + (UNIT_SORT_DESCENDING ? 'high to low' : 'low to high') + ')';
    select.appendChild(option);
    attachSortInterceptor(select);
    return true;
}
/**
 * @property {Function}injectFallbackButton Adds our own control above the grid
 *                                          when no native sort dropdown exists.
 * @returns {boolean} true when the button was inserted
 */
function injectFallbackButton() {
    if (document.getElementById('unit-price-sort-button') != null) {
        return true;
    }
    var grid = dominantGrid();
    if (grid == null || grid.parentElement == null) {
        return false;
    }
    var button = document.createElement('button');
    button.id = 'unit-price-sort-button';
    button.type = 'button';
    button.textContent = 'Sort by unit price';
    button.style = 'margin: 8px; padding: 6px 12px; font-size: 14px; cursor: pointer;';
    button.addEventListener('click', function () {
        UNIT_SORT_ACTIVE = !UNIT_SORT_ACTIVE;
        if (UNIT_SORT_ACTIVE) {
            sortByUnitPrice({ descending: UNIT_SORT_DESCENDING });
            button.textContent = 'Sorted by unit price ✓';
        } else {
            restoreOriginalOrder();
            button.textContent = 'Sort by unit price';
        }
    });
    grid.parentElement.insertBefore(button, grid);
    return true;
}
/**
 * @property {Function}dominantGrid The grid holding the most scanned products.
 * @returns {Element|null} that grid, or null when nothing was scanned
 */
function dominantGrid() {
    var grids = [];
    var counts = [];
    COLLECTED_ITEMS.forEach(function (it) {
        var at = grids.indexOf(it.grid);
        if (at === -1) {
            grids.push(it.grid);
            counts.push(1);
        } else {
            counts[at]++;
        }
    });
    var best = null;
    for (var i = 0; i < grids.length; i++) {
        if (best === null || counts[i] > counts[best]) {
            best = i;
        }
    }
    return best === null ? null : grids[best];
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
    var observer = new MutationObserver(function () {
        if (SORT_IN_PROGRESS) {
            return;
        }
        clearTimeout(RESORT_TIMER);
        RESORT_TIMER = setTimeout(function () {
            addListPriceTips(url_prefix);
            injectSortOption();
            if (UNIT_SORT_ACTIVE) {
                sortByUnitPrice({ descending: UNIT_SORT_DESCENDING });
            }
        }, 300);
    });
    observer.observe(document.body, { childList: true, subtree: true });
}

if (typeof process === "object" && typeof require === "function") {
    module.exports={
        addListPriceTips,
        harrisConverter,
        costcoConverter,
        appendForHarris,
        appendForCostco,
        appendForTarget,
        lookupUnit,
        normalizeUnitPrice,
        parseProvidedUnitPrice,
        findTileAndGrid,
        sortByUnitPrice,
        restoreOriginalOrder,
        findNativeSortSelect,
        injectSortOption,
        getCollectedItems: function () { return COLLECTED_ITEMS; },
        setUnitSystem: function (system) { UNIT_SYSTEM = system; }
    };
}