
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
