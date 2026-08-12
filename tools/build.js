/**
 * Builds both distribution targets from src/.
 *
 *   src/core.js + src/bootstrap-extension.js  -> extension/content_script.js
 *   header      + core + bootstrap-userscript -> userscript/UnitPriceHelper.user.js
 *
 * Both outputs are committed, because the extension has to be loadable unpacked
 * and the userscript has to be installable straight from the raw GitHub URL.
 * `npm run build -- --check` verifies the committed files match what src/ would
 * produce, so the generated copies cannot drift from their source.
 *
 * Concatenation rather than a bundler is deliberate: both targets load plain
 * scripts sharing one scope, and the userscript cannot use @require because
 * Amazon's CSP blocks it.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BANNER = [
    '/*',
    ' * GENERATED FILE - do not edit.',
    ' *',
    ' * Built from src/ by tools/build.js. Edit the sources there and run',
    ' * `npm run build`. CI checks that this file matches its sources.',
    ' */',
    ''
].join('\n');

/** The userscript metadata block, which must stay the first thing in the file. */
const USERSCRIPT_HEADER = fs.readFileSync(path.join(ROOT, 'src/userscript-header.txt'), 'utf8');

const TARGETS = [
    {
        out: 'extension/content_script.js',
        parts: [BANNER, 'src/core.js', 'src/bootstrap-extension.js']
    },
    {
        out: 'userscript/UnitPriceHelper.user.js',
        // the metadata block goes above the banner: Tampermonkey reads it first
        parts: [USERSCRIPT_HEADER, BANNER, 'src/core.js', 'src/bootstrap-userscript.js']
    }
];

/**
 * @property {Function}render Produces the finished contents of one target.
 * @param {Object} target one entry from TARGETS
 * @returns {string} the file body
 */
function render(target) {
    return target.parts.map(function (part) {
        //a part is either literal text or a path relative to the repo root
        return part.indexOf('\n') === -1
            ? fs.readFileSync(path.join(ROOT, part), 'utf8')
            : part;
    }).join('\n');
}

if (require.main === module) {
    var check = process.argv.indexOf('--check') !== -1;
    var drifted = [];

    TARGETS.forEach(function (target) {
        var built = render(target);
        var outPath = path.join(ROOT, target.out);
        var existing = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : null;

        if (check) {
            if (existing !== built) {
                drifted.push(target.out);
            }
            return;
        }
        if (existing === built) {
            console.log('unchanged : ' + target.out);
            return;
        }
        fs.writeFileSync(outPath, built);
        console.log('wrote     : ' + target.out + '  (' + built.length + ' bytes)');
    });

    if (check) {
        if (drifted.length > 0) {
            console.error('out of date, run `npm run build`: ' + drifted.join(', '));
            process.exit(1);
        }
        console.log('generated files match src/');
    }
}

module.exports = { TARGETS, render };
