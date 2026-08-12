const { expect } = require('chai');
const fs = require('fs');
const path = require('path');

const { TARGETS, render } = require('../../tools/build.js');

const ROOT = path.join(__dirname, '..', '..');

describe('generated artifacts', function () {
    TARGETS.forEach(function (target) {
        it(target.out + ' matches src/', function () {
            // both artifacts are committed, so they can drift from their sources
            // silently. This is the guard: edit src/ and run `npm run build`.
            const built = render(target);
            const committed = fs.readFileSync(path.join(ROOT, target.out), 'utf8');
            expect(committed).to.equal(built,
                target.out + ' is out of date - run `npm run build`');
        });
    });

    it('keeps the userscript metadata block as the very first thing in the file', function () {
        // Tampermonkey only reads the header at the top of the file; anything
        // above it, including the generated-file banner, breaks installation
        const script = fs.readFileSync(path.join(ROOT, 'userscript/UnitPriceHelper.user.js'), 'utf8');
        expect(script.indexOf('// ==UserScript==')).to.equal(0);
        expect(script).to.match(/\/\/ @version\s+\d+\.\d+/);
        // an update can only be detected when the version is readable
        expect(script.indexOf('// @updateURL')).to.be.below(script.indexOf('// ==/UserScript=='));
    });

    it('builds both targets from the one shared core', function () {
        const core = fs.readFileSync(path.join(ROOT, 'src/core.js'), 'utf8');
        TARGETS.forEach(function (target) {
            const built = render(target);
            expect(built).to.contain(core, target.out + ' should embed src/core.js verbatim');
        });
    });

    it('leaves no bootstrap code in the shared core', function () {
        // core must be safe to concatenate into either target, so it may not
        // touch the page or attach listeners on load
        const core = fs.readFileSync(path.join(ROOT, 'src/core.js'), 'utf8');
        expect(core).to.not.match(/\bnew MutationObserver\b/);
        expect(core).to.not.match(/window\.addEventListener/);
        expect(core).to.not.match(/^\(function \(\) \{$/m);
    });
});
