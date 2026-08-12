const { expect } = require('chai');
const fs = require('fs');
const path = require('path');

const { sanitize, scanForPII, isTokenLike } = require('../tools/harToFixture.js');

const FIXTURE_DIR = path.join(__dirname, 'testHTML');

/**
 * A page shaped like a logged-in capture: real markup the extension needs,
 * wrapped around the tokens and personal details a HAR always carries.
 */
const DIRTY_PAGE = `<html><head><title>results</title></head><body>
    <script>window.csrfToken = "aB3xY9zQ1mN7pL4kR8sT2vW6uE0iO5cD3fG7hJ9kL1nM=";</script>
    <!-- config: {"sessionId":"131-8827461-2094413"} -->
    <span class="abnav-accountfor">Account for Dana Whitfield</span>
    <span id="nav-link-accountList">Hello, Dana</span>
    <div id="glow-ingress-block">Deliver to Dana - Raleigh 27601</div>
    <span>Contact dana.whitfield@example.com for details</span>
    <a href="/gp/css/homepage">Dana's Amazon.com</a>
    <form>
        <input type="hidden" name="anti-csrftoken-a2z" value="hD2kEfpqR7sT9uVwX1yZ3aB5cD7eF9gH1iJ3kL5mN7oP9qR1sT3uV5wX7yZ9aBjY=">
        <input type="hidden" name="session-id" value="131-8827461-2094413">
    </form>
    <div class="s-main-slot">
        <div data-component-type="s-search-result" data-csa-c-item-id="loom-desktop-item-12"
             cel_widget_id="MAIN-SEARCH_RESULTS-1" data-csrf="tok_abc123def456">
            <span class="a-price"><span class="a-offscreen">$24.99</span></span>
            <h2><span>Widget, 3 Pack</span></h2>
        </div>
    </div></body></html>`;

describe('HAR sanitizer', function () {
    const NAMES = ['Dana Whitfield'];
    let clean;

    before(function () {
        clean = sanitize(DIRTY_PAGE, { names: NAMES });
    });

    it('reports a clean bill of health for its own output', function () {
        expect(scanForPII(clean, NAMES)).to.deep.equal([]);
    });

    it('removes scripts and comments, where most tokens hide', function () {
        expect(clean).to.not.contain('<script');
        expect(clean).to.not.contain('sessionId');
        expect(clean).to.not.contain('131-8827461-2094413');
    });

    it('removes the account holder name in every wording', function () {
        expect(clean).to.not.contain('Dana');
        expect(clean).to.not.contain('Whitfield');
        // the surrounding phrase survives so the markup still parses
        expect(clean).to.contain('abnav-accountfor');
    });

    it('removes email addresses', function () {
        expect(clean).to.not.contain('dana.whitfield@example.com');
    });

    it('redacts token-bearing attribute values', function () {
        expect(clean).to.not.contain('hD2kEfpq');
        expect(clean).to.not.contain('tok_abc123def456');
    });

    it('keeps the structural identifiers selectors depend on', function () {
        // redacting these would break the very markup the fixture exists to test
        expect(clean).to.contain('data-csa-c-item-id="loom-desktop-item-12"');
        expect(clean).to.contain('cel_widget_id="MAIN-SEARCH_RESULTS-1"');
        expect(clean).to.contain('data-component-type="s-search-result"');
        expect(clean).to.contain('s-main-slot');
    });

    it('keeps the prices and titles the extension reads', function () {
        expect(clean).to.contain('$24.99');
        expect(clean).to.contain('Widget, 3 Pack');
    });

    it('distinguishes a credential from a widget identifier', function () {
        expect(isTokenLike('hD2kEfpqR7sT9uVwX1yZ3aB5cD7eF9gH1iJ3kL5mN7oP9qR1sT3uV5wX7yZ9aBjY=')).to.equal(true);
        expect(isTokenLike('d41d8cd98f00b204e9800998ecf8427e0123456789abcdef')).to.equal(true);
        expect(isTokenLike('loom-desktop-item-12')).to.equal(false);
        expect(isTokenLike('MAIN-SEARCH_RESULTS-1')).to.equal(false);
        expect(isTokenLike('ape_ABSearch_browse-search-results_feedback')).to.equal(false);
    });

    it('fails loudly when a name would survive', function () {
        // sanitizing without telling it the name leaves the literal behind,
        // which is exactly what the scan must catch before anything is written
        const missed = sanitize('<body><p>Order placed by Dana Whitfield</p></body>', {});
        expect(scanForPII(missed, NAMES)).to.contain('account holder name (literal)');
    });
});

describe('committed fixtures', function () {
    const fixtures = fs.readdirSync(FIXTURE_DIR)
        .filter((name) => fs.statSync(path.join(FIXTURE_DIR, name)).isFile());

    it('finds the saved pages the unit tests run against', function () {
        expect(fixtures).to.include.members(['Amazon', 'AmazonCart', 'Costco', 'HarrisTeeter', 'Target']);
    });

    fixtures.forEach(function (name) {
        it('keeps ' + name + ' free of personal data', function () {
            const html = fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
            expect(scanForPII(html)).to.deep.equal([]);
        });
    });

    ['Amazon', 'AmazonCart'].forEach(function (name) {
        it('ships no executable script in the ' + name + ' capture', function () {
            const html = fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
            expect(html).to.not.contain('<script');
        });
    });

    it('strips the signed offer blob from every cart row', function () {
        const html = fs.readFileSync(path.join(FIXTURE_DIR, 'AmazonCart'), 'utf8');
        expect(html).to.contain('data-encoded-offering="REDACTED"');
        expect(html).to.not.match(/encoded-offering="(?!REDACTED")/);
    });
});
