const { expect } = require('chai');
const chai = require('chai');
const { JSDOM } = require('jsdom');
chai.use(require('chai-dom'));
require('jsdom-global')();

const {
    amazonConverter,
    processSearchPage,
    lookupUnit,
    normalizeUnitPrice,
    getCardUnitPrice,
    sortByUnitPrice
} = require('../../userscript/UnitPriceHelper.user.js');

const CARD = '[data-component-type="s-search-result"]';

/** Loads the Amazon fixture as if the userscript were running on a search page. */
function loadAmazon() {
    return JSDOM.fromFile('./test/unit/testHTML/Amazon', {
        url: 'https://www.amazon.com/s?k=esp32-s3'
    }).then((dom) => {
        global.document = dom.window.document;
        global.window = dom.window;
    });
}

/** Labels each child of a container so layout can be compared before/after. */
function layout(container, cardSet) {
    return Array.prototype.map.call(container.children,
        (child) => (cardSet.has(child) ? 'CARD' : 'other'));
}

describe('userscript unit families', function () {
    it('keeps weight and volume apart', function () {
        expect(lookupUnit('oz').family).to.equal('weight');
        expect(lookupUnit('fl oz').family).to.equal('volume');
        expect(lookupUnit('fl. oz').family).to.equal('volume');
    });

    it('resolves every unit UNIT_CANONICAL can emit', function () {
        // if canonicalization produced a unit the family table did not know,
        // those listings would silently become unsortable
        ['gal', 'oz', 'fl oz', 'kg', 'lb', 'qt', 'ml', 'L', 'ct', 'ea', 'sq ft', 'ft']
            .forEach((unit) => {
                expect(lookupUnit(unit), unit).to.not.be.a('null');
            });
    });

    it('treats pack, pcs and each as the same family', function () {
        // Amazon sellers use all three for "one board"
        ['pack', 'pk', 'pcs', 'pc', 'ct', 'ea', 'set'].forEach((unit) => {
            expect(lookupUnit(unit).family, unit).to.equal('count');
        });
    });

    it('converts within a family and refuses across units it cannot place', function () {
        expect(normalizeUnitPrice(0.125, 'oz').price).to.be.closeTo(2, 1e-9);
        expect(normalizeUnitPrice(12.8, 'gal').price).to.be.closeTo(0.1, 1e-9);
        expect(normalizeUnitPrice(1, 'sparkles')).to.be.a('null');
        expect(normalizeUnitPrice(-1, 'oz')).to.be.a('null');
    });
});

describe('amazonConverter', function () {
    it('exposes the pre-canonical unit and an unrounded price', function () {
        const result = amazonConverter('$19.94', 'AITRIP 5PCS ESP32-S3 Board');
        expect(result.rawUnit).to.equal('pcs');
        expect(result.finalUnit).to.equal('ct');
        expect(result.unitPrice).to.be.closeTo(19.94 / 5, 1e-9);
    });

    it('reads hyphenated and spaced quantities', function () {
        expect(amazonConverter('$31.95', 'hiBCTR 6-Pack ESP32-S3').unitPrice)
            .to.be.closeTo(31.95 / 6, 1e-9);
        expect(amazonConverter('$18.42', 'Hosyond 3 Pack ESP32-S3').unitPrice)
            .to.be.closeTo(18.42 / 3, 1e-9);
    });

    it('does not confuse fluid ounces with ounces', function () {
        const weight = amazonConverter('$4.00', 'Coffee, 8 oz');
        const volume = amazonConverter('$4.00', 'Juice, 8 fl oz');
        expect(normalizeUnitPrice(weight.unitPrice, weight.rawUnit).family).to.equal('weight');
        expect(normalizeUnitPrice(volume.unitPrice, volume.rawUnit).family).to.equal('volume');
    });
});

describe('sorting the Amazon fixture', function () {
    beforeEach(function () { return loadAmazon(); });

    it('gives each card a normalized unit price with a family', function () {
        const cards = [...document.querySelectorAll(CARD)];
        expect(cards.length).to.be.above(20);
        const priced = cards.map(getCardUnitPrice).filter(Boolean);
        expect(priced.length).to.be.above(15);
        priced.forEach((p) => {
            expect(p).to.have.all.keys('family', 'unit', 'price');
            expect(p.price).to.be.a('number');
        });
    });

    it('ranks cheapest per unit first, within a single family', function () {
        processSearchPage();
        const cards = [...document.querySelectorAll(CARD)];
        const info = new Map(cards.map((c) => [c, getCardUnitPrice(c)]));
        const container = cards[0].parentElement;
        const cardSet = new Set(cards);

        const ranked = sortByUnitPrice();
        expect(ranked).to.be.above(10);

        const ordered = Array.prototype.filter.call(container.children, (c) => cardSet.has(c));
        const prices = ordered.slice(0, ranked).map((c) => info.get(c));
        expect(new Set(prices.map((p) => p.family)).size).to.equal(1);
        for (let i = 1; i < prices.length; i++) {
            expect(prices[i].price).to.be.at.least(prices[i - 1].price);
        }
    });

    it('parks listings with no comparable unit price after the ranked ones', function () {
        processSearchPage();
        const cards = [...document.querySelectorAll(CARD)];
        const info = new Map(cards.map((c) => [c, getCardUnitPrice(c)]));
        const container = cards[0].parentElement;
        const cardSet = new Set(cards);

        const ranked = sortByUnitPrice();
        const ordered = Array.prototype.filter.call(container.children, (c) => cardSet.has(c));
        const family = info.get(ordered[0]).family;

        ordered.slice(ranked).forEach((card) => {
            const p = info.get(card);
            expect(p && p.family === family).to.not.equal(true);
        });
    });

    it('leaves the results header, ad slots and pagination where they were', function () {
        // regression: appending each card to the container moved every product
        // past the pagination strip and the "Need help?" footer
        processSearchPage();
        const cards = [...document.querySelectorAll(CARD)];
        const container = cards[0].parentElement;
        const cardSet = new Set(cards);

        const before = layout(container, cardSet);
        const foreignBefore = before.reduce((acc, l, i) => l === 'other' ? acc.concat(i) : acc, []);
        expect(foreignBefore.length).to.be.above(0);

        sortByUnitPrice();

        const after = layout(container, cardSet);
        const foreignAfter = after.reduce((acc, l, i) => l === 'other' ? acc.concat(i) : acc, []);
        expect(foreignAfter).to.deep.equal(foreignBefore);
        expect(after.length).to.equal(before.length);
    });

    it('never moves a card into a different container', function () {
        processSearchPage();
        const cards = [...document.querySelectorAll(CARD)];
        const parentBefore = new Map(cards.map((c) => [c, c.parentElement]));

        sortByUnitPrice();

        cards.forEach((card) => {
            expect(card.parentElement).to.equal(parentBefore.get(card));
        });
    });

    it('reverses on the second click', function () {
        processSearchPage();
        const cards = [...document.querySelectorAll(CARD)];
        const info = new Map(cards.map((c) => [c, getCardUnitPrice(c)]));
        const container = cards[0].parentElement;
        const cardSet = new Set(cards);

        const ranked = sortByUnitPrice();
        sortByUnitPrice();

        const ordered = Array.prototype.filter.call(container.children, (c) => cardSet.has(c));
        const prices = ordered.slice(0, ranked).map((c) => info.get(c).price);
        for (let i = 1; i < prices.length; i++) {
            expect(prices[i]).to.be.at.most(prices[i - 1]);
        }
    });

    it('injects the sort button once, next to the results', function () {
        processSearchPage();
        processSearchPage();
        expect(document.querySelectorAll('#uph-sort-control').length).to.equal(1);
    });
});
