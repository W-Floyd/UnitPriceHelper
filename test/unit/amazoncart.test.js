const { expect } = require('chai');
const chai = require('chai');
const { JSDOM } = require('jsdom');
chai.use(require('chai-dom'));
require('jsdom-global')();

const {
    addAmazonCartTips,
    cartRowPrice,
    cartRowTitle
} = require('../../extension/content_script.js');
const {
    processCartPage,
    getPageType
} = require('../../userscript/UnitPriceHelper.user.js');

const ROW = '.sc-list-item[data-itemid]';
const CART_URL = 'https://www.amazon.com/gp/cart/view.html?ref_=abn_tools_cart_nf';

/** Loads the cart fixture as if the script were running on the cart page. */
function loadCart() {
    return JSDOM.fromFile('./test/unit/testHTML/AmazonCart', { url: CART_URL })
        .then((dom) => {
            global.document = dom.window.document;
            global.window = dom.window;
        });
}

/** The unit price tag text of every row, in document order. */
function tags(selector) {
    return [...document.querySelectorAll(ROW)]
        .map((row) => row.querySelector(selector))
        .map((tag) => (tag == null ? null : tag.textContent.trim()));
}

describe('reading an Amazon cart row', function () {
    beforeEach(function () { return loadCart(); });

    it('recognises the cart page', function () {
        expect(getPageType()).to.equal('cart');
    });

    it('reads the price of one item, not the line total', function () {
        // the fixture holds three of this row, so its line total is $95.85
        const row = document.querySelector(ROW);
        expect(row.getAttribute('data-quantity')).to.equal('3');
        expect(row.getAttribute('data-subtotal')).to.contain('95.85');
        expect(cartRowPrice(row)).to.equal('31.95');
    });

    it('falls back to the rendered price when the row states none', function () {
        // the rendered price is per item as well, so the fallback agrees with
        // the attribute even on this row, which the shopper has three of
        const row = document.querySelector(ROW);
        row.removeAttribute('data-price');
        expect(cartRowPrice(row)).to.contain('31.95');
    });

    it('falls back to the rendered title when the row states none', function () {
        const row = document.querySelector(ROW);
        row.removeAttribute('data-producttitle');
        expect(cartRowTitle(row)).to.contain('6-Pack');
    });

    it('reads saved-for-later rows as well as active ones', function () {
        const types = [...document.querySelectorAll(ROW)]
            .map((row) => row.getAttribute('data-itemtype'));
        expect(types).to.include('active');
        expect(types).to.include('saved');
    });
});

describe('tagging the Amazon cart', function () {
    beforeEach(function () { return loadCart(); });

    it('tags every row with its per-item price, via the extension', function () {
        expect(addAmazonCartTips()).to.equal(2);
        // $31.95 for a 6-pack, $19.69 for 5 pcs. Having three of the first row
        // in the cart does not change what one of its boards costs.
        expect(tags('.unit-price-tip')).to.deep.equal([
            '[$5.325 / ea]',
            '[$3.938 / ct]'
        ]);
    });

    it('tags every row with its per-item price, via the userscript', function () {
        expect(processCartPage()).to.equal(2);
        expect(tags('.uph-unit-badge')).to.deep.equal([
            '$5.325 / ea',
            '$3.938 / ct'
        ]);
    });

    it('puts the tag on the price, not on the quantity stepper', function () {
        addAmazonCartTips();
        const tag = document.querySelector('.unit-price-tip');
        expect(tag.closest('.sc-item-price-block')).to.not.be.a('null');
    });

    it('tags a row once however often the cart is rescanned', function () {
        addAmazonCartTips();
        addAmazonCartTips();
        processCartPage();
        processCartPage();
        expect(document.querySelectorAll('.unit-price-tip').length).to.equal(2);
        expect(document.querySelectorAll('.uph-unit-badge').length).to.equal(2);
    });

    it('skips a row whose title states no quantity', function () {
        const row = document.querySelector(ROW);
        row.setAttribute('data-producttitle', 'ESP32-S3 DevKit Board');
        expect(addAmazonCartTips()).to.equal(1);
    });

    it('leaves the placeholder row Amazon renders without an id alone', function () {
        // .sc-list-item also matches an empty recommendations slot, which has no
        // data-itemid and no price to read
        expect(document.querySelectorAll('.sc-list-item').length)
            .to.be.above(document.querySelectorAll(ROW).length);
        expect(addAmazonCartTips()).to.equal(2);
    });
});
