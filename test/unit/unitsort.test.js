const { expect } = require('chai');
const chai = require('chai');
const { JSDOM } = require('jsdom');
chai.use(require('chai-dom'));
require('jsdom-global')();

const {
    addListPriceTips,
    lookupUnit,
    normalizeUnitPrice,
    parseProvidedUnitPrice,
    findTileAndGrid,
    sortByUnitPrice,
    restoreOriginalOrder,
    findNativeSortSelect,
    injectSortOption,
    getCollectedItems,
    setUnitSystem
} = require('../../extension/content_script.js');

/** Loads a saved page fixture into the globals the content script reads. */
function loadFixture(name) {
    return JSDOM.fromFile('./test/unit/testHTML/' + name).then((dom) => {
        global.document = dom.window.document;
        global.window = dom.window;
    });
}

/** Current DOM order of the tiles the last scan collected, per grid. */
function tileOrder(grid) {
    return getCollectedItems()
        .filter((it) => it.grid === grid)
        .sort((a, b) => Array.prototype.indexOf.call(grid.children, a.tile)
                      - Array.prototype.indexOf.call(grid.children, b.tile));
}

describe('unit normalization', function () {
    afterEach(function () { setUnitSystem('us'); });

    it('separates weight from volume so oz is never compared with fl oz', function () {
        expect(lookupUnit('oz').family).to.equal('weight');
        expect(lookupUnit('fl oz').family).to.equal('volume');
    });

    it('accepts unit spellings the converters actually emit', function () {
        expect(lookupUnit('fl. oz.').family).to.equal('volume');
        expect(lookupUnit('FL OZ').family).to.equal('volume');
        expect(lookupUnit('L').family).to.equal('volume');
        // misspelling already present in the REGEX table
        expect(lookupUnit('litter').family).to.equal('volume');
        expect(lookupUnit('bottles').family).to.equal('count');
    });

    it('returns null for units it cannot place', function () {
        expect(lookupUnit('unknown unit')).to.be.a('null');
        expect(lookupUnit(undefined)).to.be.a('null');
        expect(normalizeUnitPrice(1, 'sparkles')).to.be.a('null');
        expect(normalizeUnitPrice(NaN, 'oz')).to.be.a('null');
        expect(normalizeUnitPrice(-1, 'oz')).to.be.a('null');
    });

    it('leaves a price already in the base unit untouched', function () {
        const result = normalizeUnitPrice(0.383, 'fl oz');
        expect(result.unit).to.equal('fl oz');
        expect(result.price).to.be.closeTo(0.383, 1e-9);
    });

    it('converts across units within a family', function () {
        // $2 per lb is $0.125 per oz
        expect(normalizeUnitPrice(0.125, 'oz').price).to.be.closeTo(2, 1e-9);
        // 1 gal = 128 fl oz
        expect(normalizeUnitPrice(12.8, 'gal').price).to.be.closeTo(0.1, 1e-9);
    });

    it('honours the configured unit system', function () {
        setUnitSystem('metric');
        const result = normalizeUnitPrice(0.383, 'fl oz');
        expect(result.unit).to.equal('L');
        expect(result.price).to.be.closeTo(0.383 * (1000 / 29.5735295625), 1e-6);
    });

    it('ranks the README example correctly', function () {
        // $18.38 for 48 fl oz vs $27.49 for 101 fl oz
        const small = normalizeUnitPrice(18.38 / 48, 'fl oz').price;
        const large = normalizeUnitPrice(27.49 / 101, 'fl oz').price;
        expect(large).to.be.below(small);
    });
});

describe('parseProvidedUnitPrice', function () {
    it('reads a unit price the site already rendered', function () {
        expect(parseProvidedUnitPrice('$0.12 / fl oz')).to.deep.equal({ price: 0.12, unit: 'fl oz' });
        expect(parseProvidedUnitPrice('$3.49/lb')).to.deep.equal({ price: 3.49, unit: 'lb' });
        expect(parseProvidedUnitPrice('$1.00 per count')).to.deep.equal({ price: 1, unit: 'count' });
    });

    it('returns null when there is nothing to parse', function () {
        expect(parseProvidedUnitPrice('$')).to.be.a('null');
        expect(parseProvidedUnitPrice(null)).to.be.a('null');
    });
});

describe('tile discovery', function () {
    it('finds the Harris Teeter product card and grid', function () {
        return loadFixture('HarrisTeeter').then(() => {
            const prices = document.querySelectorAll('data');
            const placement = findTileAndGrid(prices[0], prices);
            expect(placement).to.not.be.a('null');
            expect(placement.tile.className).to.contain('AutoGrid-cell');
            expect(placement.grid.className).to.contain('AutoGrid');
        });
    });

    it('finds the Costco tile and grid', function () {
        return loadFixture('Costco').then(() => {
            const prices = document.querySelectorAll('div[class=price]');
            const placement = findTileAndGrid(prices[0], prices);
            expect(placement).to.not.be.a('null');
            expect(placement.grid.className).to.contain('product-list');
            expect(placement.tile.parentElement).to.equal(placement.grid);
        });
    });

    it('finds the Target card without relying on hashed classnames', function () {
        return loadFixture('Target').then(() => {
            const prices = document.querySelectorAll('span[data-test=current-price]');
            const placement = findTileAndGrid(prices[0], prices);
            expect(placement).to.not.be.a('null');
            // the discovered tile should be the card wrapper Target marks up
            expect(placement.tile.querySelector('[data-test="@web/ProductCard/body"]')).to.not.be.a('null');
        });
    });
});

describe('sorting by unit price', function () {
    const cases = [
        { name: 'HarrisTeeter', prefix: 'https://www.harristeeter.com/search' },
        { name: 'Costco', prefix: 'https://www.costco.com/' },
        { name: 'Target', prefix: 'https://www.target.com/s' },
        { name: 'Amazon', prefix: 'https://www.amazon.com/s' }
    ];

    cases.forEach(function (testCase) {
        describe(testCase.name, function () {
            beforeEach(function () { return loadFixture(testCase.name); });

            it('ranks comparable items cheapest first', function () {
                addListPriceTips(testCase.prefix);
                const ranked = sortByUnitPrice({ descending: false });
                expect(ranked).to.be.above(1);

                const grid = getCollectedItems()[0].grid;
                const ordered = tileOrder(grid);
                const prices = ordered
                    .slice(0, ranked)
                    .map((it) => it.normalized.price);
                for (let i = 1; i < prices.length; i++) {
                    expect(prices[i]).to.be.at.least(prices[i - 1]);
                }
            });

            it('sorts only within one family and parks the rest at the end', function () {
                addListPriceTips(testCase.prefix);
                const ranked = sortByUnitPrice({ descending: false });
                const grid = getCollectedItems()[0].grid;
                const ordered = tileOrder(grid);

                const rankedFamilies = new Set(
                    ordered.slice(0, ranked).map((it) => it.normalized.family)
                );
                expect(rankedFamilies.size).to.equal(1);

                // everything after the ranked block is incomparable
                ordered.slice(ranked).forEach((it) => {
                    const comparable = it.normalized
                        && it.normalized.family === [...rankedFamilies][0];
                    expect(comparable).to.not.equal(true);
                });
            });

            it('leaves non-product children of the grid where they were', function () {
                addListPriceTips(testCase.prefix);
                const grid = getCollectedItems()[0].grid;
                const ourTiles = new Set(getCollectedItems().map((it) => it.tile));
                const before = Array.prototype.filter.call(
                    grid.children, (c) => !ourTiles.has(c)
                ).map((c) => Array.prototype.indexOf.call(grid.children, c));

                sortByUnitPrice({ descending: false });

                const after = Array.prototype.filter.call(
                    grid.children, (c) => !ourTiles.has(c)
                ).map((c) => Array.prototype.indexOf.call(grid.children, c));
                expect(after).to.deep.equal(before);
            });

            it('keeps every tile in the grid', function () {
                addListPriceTips(testCase.prefix);
                const grid = getCollectedItems()[0].grid;
                const countBefore = grid.children.length;
                sortByUnitPrice({ descending: false });
                expect(grid.children.length).to.equal(countBefore);
            });

            it('can rank most expensive first', function () {
                addListPriceTips(testCase.prefix);
                const ranked = sortByUnitPrice({ descending: true });
                const grid = getCollectedItems()[0].grid;
                const prices = tileOrder(grid)
                    .slice(0, ranked)
                    .map((it) => it.normalized.price);
                for (let i = 1; i < prices.length; i++) {
                    expect(prices[i]).to.be.at.most(prices[i - 1]);
                }
            });

            it('restores the original order', function () {
                addListPriceTips(testCase.prefix);
                const grid = getCollectedItems()[0].grid;
                const original = Array.prototype.slice.call(grid.children);
                sortByUnitPrice({ descending: false });
                restoreOriginalOrder();
                expect(Array.prototype.slice.call(grid.children)).to.deep.equal(original);
            });
        });
    });
});

describe('Amazon', function () {
    const { costcoConverter } = require('../../extension/content_script.js');

    it('reads the quantity prefixes Amazon sellers use in titles', function () {
        // '5PCS', '1Set', '3Pack' and '6-Pack' all express a pack size
        expect(costcoConverter('$19.94', 'AITRIP 5PCS ESP32-S3 Board').unitPrice)
            .to.be.closeTo(19.94 / 5, 1e-6);
        expect(costcoConverter('$18.42', 'Hosyond 3Pack ESP32-S3 Board').unitPrice)
            .to.be.closeTo(18.42 / 3, 1e-6);
        expect(costcoConverter('$31.95', 'hiBCTR 6-Pack ESP32-S3 DevKit').unitPrice)
            .to.be.closeTo(31.95 / 6, 1e-6);
        expect(costcoConverter('$20.39', 'AITRIP 2Sets ESP32 S3 Expansion').unitPrice)
            .to.be.closeTo(20.39 / 2, 1e-6);
    });

    it('treats a title with no quantity as a single item', function () {
        const result = costcoConverter('$9.99', 'ESP32-S3 Development Board');
        expect(result.unitPrice).to.be.closeTo(9.99, 1e-6);
        expect(normalizeUnitPrice(result.unitPrice, result.rawUnit).family).to.equal('count');
    });

    describe('against the sanitized fixture', function () {
        beforeEach(function () { return loadFixture('Amazon'); });

        it('pairs prices with titles and finds product cards', function () {
            addListPriceTips('https://www.amazon.com/s');
            const items = getCollectedItems();
            expect(items.length).to.be.above(20);
            items.forEach((it) => {
                expect(it.tile.getAttribute('data-component-type')).to.equal('s-search-result');
            });
        });

        it('ranks by price per board, so a multipack can beat a single unit', function () {
            addListPriceTips('https://www.amazon.com/s');
            const ranked = sortByUnitPrice({ descending: false });
            expect(ranked).to.be.above(10);

            const grid = getCollectedItems()[0].grid;
            const cheapest = tileOrder(grid)[0];
            expect(cheapest.normalized.family).to.equal('count');
            // every ranked item must be cheaper per unit than the priciest one
            const prices = tileOrder(grid).slice(0, ranked).map((it) => it.normalized.price);
            expect(prices[0]).to.be.below(prices[prices.length - 1]);
        });

        it('adds a visible unit price tag rather than a screen-reader-only one', function () {
            addListPriceTips('https://www.amazon.com/s');
            const tips = document.querySelectorAll('.unit-price-tip');
            expect(tips.length).to.be.above(20);
            // the matched .a-offscreen span is hidden, so the tag must not live there
            tips.forEach((tip) => {
                expect(tip.closest('.a-offscreen')).to.be.a('null');
            });
        });

        it('refuses Amazon\'s hidden select and places a visible control instead', function () {
            // Amazon's sort list is drawn by its own JavaScript from a
            // <select class="a-native-dropdown">, so an appended <option> is
            // never visible to the shopper. Asserting the option exists in the
            // DOM would pass while the feature was invisible on the page.
            addListPriceTips('https://www.amazon.com/s');
            expect(findNativeSortSelect()).to.be.a('null');

            expect(injectSortOption()).to.equal(true);

            const select = document.getElementById('s-result-sort-select');
            expect(select.querySelector('option[value="__uph_unit_price__"]')).to.be.a('null');

            const button = document.getElementById('uph-sort-control');
            expect(button).to.not.be.a('null');
            // and it has to sit with Amazon's own sort control, not off in the grid
            expect(button.closest('form')).to.equal(
                document.querySelector('span.a-dropdown-container').closest('form'));
        });

        it('sorts when the injected control is clicked', function () {
            addListPriceTips('https://www.amazon.com/s');
            injectSortOption();
            const grid = getCollectedItems()[0].grid;
            const original = Array.prototype.slice.call(grid.children);

            document.getElementById('uph-sort-control').click();
            expect(Array.prototype.slice.call(grid.children)).to.not.deep.equal(original);

            document.getElementById('uph-sort-control').click();
            expect(Array.prototype.slice.call(grid.children)).to.deep.equal(original);
        });
    });
});

describe('onboarding an unsupported site', function () {
    // Adding a site should only require a RULE_SET entry: the tile/grid discovery
    // and the sort control lookup are deliberately site-agnostic. This uses an
    // Amazon-shaped page as the stand-in for a site with no config at all.
    const AMAZON_SHAPED = `<body>
        <select id="s-result-sort-select" name="s">
            <option value="relevanceblender">Featured</option>
            <option value="price-asc-rank">Price: Low to High</option>
            <option value="price-desc-rank">Price: High to Low</option>
        </select>
        <div class="s-main-slot s-result-list">
            <div data-component-type="s-search-result">
                <span class="a-price"><span class="a-offscreen">$12.99</span></span>
                <h2><span>Olive Oil, 16.9 fl oz</span></h2>
            </div>
            <div data-component-type="s-search-result">
                <span class="a-price"><span class="a-offscreen">$8.49</span></span>
                <h2><span>Olive Oil, 8 fl oz</span></h2>
            </div>
            <div class="AdHolder">sponsored banner</div>
        </div></body>`;

    beforeEach(function () {
        const dom = new JSDOM(AMAZON_SHAPED);
        global.document = dom.window.document;
        global.window = dom.window;
    });

    it('recognises the native sort dropdown', function () {
        const select = findNativeSortSelect();
        expect(select).to.not.be.a('null');
        expect(select.id).to.equal('s-result-sort-select');
    });

    it('discovers result cards and their grid with no configuration', function () {
        const prices = document.querySelectorAll('span.a-price');
        const placement = findTileAndGrid(prices[0], prices);
        expect(placement).to.not.be.a('null');
        expect(placement.tile.getAttribute('data-component-type')).to.equal('s-search-result');
        expect(placement.grid.className).to.contain('s-main-slot');
    });
});

describe('sort control injection', function () {
    it('finds Costco native sort dropdown and adds an option to it', function () {
        return loadFixture('Costco').then(() => {
            const select = findNativeSortSelect();
            expect(select).to.not.be.a('null');
            expect(select.id).to.equal('sort_by');

            addListPriceTips('https://www.costco.com/');
            expect(injectSortOption()).to.equal(true);

            const injected = select.querySelector('option[value="__uph_unit_price__"]');
            expect(injected).to.not.be.a('null');
            expect(injected.textContent).to.contain('Unit price');
        });
    });

    it('does not add the option twice', function () {
        return loadFixture('Costco').then(() => {
            addListPriceTips('https://www.costco.com/');
            injectSortOption();
            injectSortOption();
            expect(document.querySelectorAll('option[value="__uph_unit_price__"]').length).to.equal(1);
        });
    });

    it('falls back to a button when the page has no sort dropdown', function () {
        // Harris Teeter renders its sort control client side, so the saved page
        // has none and the fallback control is what shoppers would get.
        return loadFixture('HarrisTeeter').then(() => {
            expect(findNativeSortSelect()).to.be.a('null');
            addListPriceTips('https://www.harristeeter.com/search');
            expect(injectSortOption()).to.equal(true);

            const button = document.getElementById('uph-sort-control');
            expect(button).to.not.be.a('null');
            expect(button.nextElementSibling.className).to.contain('AutoGrid');
        });
    });

    it('sorts and unsorts when the fallback button is clicked', function () {
        return loadFixture('HarrisTeeter').then(() => {
            addListPriceTips('https://www.harristeeter.com/search');
            injectSortOption();
            const grid = getCollectedItems()[0].grid;
            const original = Array.prototype.slice.call(grid.children);

            const button = document.getElementById('uph-sort-control');
            button.click();
            expect(Array.prototype.slice.call(grid.children)).to.not.deep.equal(original);

            button.click();
            expect(Array.prototype.slice.call(grid.children)).to.deep.equal(original);
        });
    });

    it('sorts from the native dropdown without letting Costco submit the form', function () {
        return loadFixture('Costco').then(() => {
            addListPriceTips('https://www.costco.com/');
            injectSortOption();

            const select = document.getElementById('sort_by');
            let siteHandlerRan = false;
            // stand in for the inline onchange="this.form.submit()" attribute
            select.addEventListener('change', () => { siteHandlerRan = true; });

            const grid = getCollectedItems()[0].grid;
            const original = Array.prototype.slice.call(grid.children);

            select.value = '__uph_unit_price__';
            select.dispatchEvent(new window.Event('change', { bubbles: true, cancelable: true }));

            expect(siteHandlerRan).to.equal(false);
            expect(Array.prototype.slice.call(grid.children)).to.not.deep.equal(original);
        });
    });
});
