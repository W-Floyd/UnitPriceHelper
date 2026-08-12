/**
 * Turns a browser HAR capture into a sanitized page fixture for test/unit/testHTML.
 *
 * HARs are recorded from a real, logged-in session, so the raw response body
 * carries CSRF tokens, session ids, customer ids and the shopper's own name and
 * delivery area. None of that may land in the repository, and none of it is
 * needed: the extension only reads prices, product titles and the sort control.
 *
 * Usage:
 *   node test/tools/harToFixture.js <file.har> <url-substring> <output-path>
 *
 * Example:
 *   node test/tools/harToFixture.js ~/Downloads/amazon.har "/s?k=" test/unit/testHTML/Amazon
 *
 * The script refuses to write a fixture that still trips its own PII scan, so a
 * capture from a site with different token names fails loudly rather than
 * quietly committing a secret.
 */
const fs = require('fs');
const { JSDOM } = require('jsdom');

/** Attribute names whose values are redacted wherever they appear. */
const SENSITIVE_ATTR = /csrf|token|session|customer|marketplace|nonce|signature|auth|ubid|deviceid|requestid|rctx|glow|crid|offering|\bdib\b|\brid\b|\bsid\b|\bcid\b/i;
/** JSON keys redacted inside any inline text that survives. */
const SENSITIVE_KEY = /(csrf|token|session[-_]?id|customerid|marketplaceid|requestid|nonce|signature)/i;
/**
 * Keys whose values are redacted wherever they appear as JSON. Amazon hides a
 * session id and customer id inside a data-rctx attribute holding a JSON object,
 * which no attribute-name or encoding test would ever catch.
 */
const SENSITIVE_JSON_KEY = /"(sid|cid|mid|uid|csrf[A-Za-z]*|[A-Za-z]*[tT]oken|session[A-Za-z]*|customer[A-Za-z]*|marketplace[A-Za-z]*)"\s*:\s*"[^"]*"/g;
/**
 * Amazon session, order and request ids all share the 123-1234567-1234567 shape.
 * No product data uses that format, so it is safe to strike everywhere.
 */
const AMAZON_ID = /\b\d{3}-\d{7}-\d{7}\b/g;
/**
 * Session-scoped parameters Amazon threads through every link on the page. They
 * tie the capture to one shopper's search session, and the extension never reads
 * them, so the query keys are kept and only the values are struck.
 */
const TRACKING_KEYS = 'crid|qid|dib|dib_tag|pd_rd_r|pd_rd_w|pd_rd_wg|pf_rd_p|pf_rd_r|pf_rd_s|pf_rd_t|pf_rd_i|linkCode|linkId|ascsubtag';
const TRACKING_PARAMS = new RegExp('\\b(' + TRACKING_KEYS + ')=[^&"\'\\s>]*', 'g');
/**
 * The same parameters again, percent-encoded. Search result links embed a whole
 * nested URL, so 'crid=' also appears as 'crid%3D...%26' and the plain form
 * above never sees it.
 *
 * A word boundary is useless here: in '%3Fcrid%3D' the character before 'crid'
 * is the 'F' of the encoded '?', so the separator has to be matched explicitly.
 */
const TRACKING_PARAMS_ENCODED = new RegExp('(%3F|%26)(' + TRACKING_KEYS + ')%3D(?:(?!%26)[^&"\'\\s>])*', 'gi');
/**
 * Attributes that legitimately hold long machine-generated identifiers. Amazon
 * names widgets things like 'ape_ABSearch...' and 'adFeedback...8058'; those are
 * layout identifiers, not secrets, and redacting them would break the very
 * selectors the fixture exists to exercise.
 */
const STRUCTURAL_ATTR = /^(class|id|style|alt|title|href|src|srcset|cel_widget_id|data-acp-path|data-scope|data-csa-c-item-id|data-card-metrics-id)$/i;
/**
 * @property {Function}isTokenLike Distinguishes a credential from an identifier.
 *          A widget id is lowercase-ish alphanumeric with dashes; a real token is
 *          long, mixed case, and base64 or hex encoded.
 * @param {string} value candidate string
 * @returns {boolean} true when the value looks like a secret
 */
function isTokenLike(value) {
    if (typeof value !== 'string' || value.length < 40) {
        return false;
    }
    //hex digest
    if (/^[0-9a-f]{32,}$/i.test(value)) {
        return true;
    }
    //base64 and base64url, padded or not: Amazon's glow validation token has no
    //'=' padding at all, so the alphabet alone cannot be the test
    if (!/^[A-Za-z0-9+/=_-]+$/.test(value)) {
        return false;
    }
    if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/[0-9]/.test(value)) {
        return false;
    }
    //an encoded blob has no readable words in it, while a widget identifier is
    //built from them ('ape_ABSearch_browse-search-results'). A run of six or
    //more lowercase letters means the string is named, not generated.
    return longestLowercaseRun(value) < 6;
}
/**
 * @property {Function}longestLowercaseRun Length of the longest a-z stretch.
 * @param {string} value string to measure
 * @returns {number} longest consecutive lowercase run
 */
function longestLowercaseRun(value) {
    var best = 0;
    var current = 0;
    for (var i = 0; i < value.length; i++) {
        if (value[i] >= 'a' && value[i] <= 'z') {
            current++;
            best = Math.max(best, current);
        } else {
            current = 0;
        }
    }
    return best;
}
/**
 * Phrases that introduce the signed-in shopper's own name. A logged-in capture
 * puts the account holder in the nav bar in several different wordings, so each
 * one is rewritten by pattern rather than relying on knowing the name up front.
 */
const NAME_PHRASES = [
    { re: /(Account for)\s+[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*)*/g, replace: '$1 REDACTED' },
    { re: /(Hello,)\s*[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*)*/g, replace: '$1 REDACTED' },
    { re: /(Hi,)\s*[A-Z][\w'’.-]*/g, replace: '$1 REDACTED' },
    { re: /[A-Z][\w'’-]*['’]s\s+(Amazon(?:\.com)?|Account|Lists?|Wish\s*List)/g, replace: 'REDACTED’s $1' },
    { re: /(Signed in as)\s+[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*)*/gi, replace: '$1 REDACTED' }
];
/** Elements whose entire text names the shopper or their delivery area. */
const IDENTIFYING_SELECTORS = [
    '#nav-link-accountList', '#glow-ingress-block', '.abnav-accountfor',
    '[class*=accountfor i]', '[data-csa-c-slot-id*=nav-account i]', '#nav-your-account'
];
/**
 * Checks a finished fixture for anything that looks personal or secret.
 * Runs against the output, not the input, so it is the last line of defence.
 */
const PII_PROBES = [
    { name: 'email address', re: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/ },
    { name: 'account greeting', re: /Hello,\s*(?!REDACTED)[A-Z][a-z]+/ },
    { name: 'account holder name', re: /Account for\s+(?!REDACTED)[A-Z][a-z]+/ },
    { name: 'possessive account name', re: /(?!REDACTED)\b[A-Z][a-z]+['’]s\s+(Amazon|Account|Wish)/ },
    { name: 'amazon session/order id', re: /\b\d{3}-\d{7}-\d{7}\b/ },
    {
        name: 'session-scoped tracking parameter',
        test: function (html) {
            var plain = html.match(TRACKING_PARAMS) || [];
            var encoded = html.match(TRACKING_PARAMS_ENCODED) || [];
            return plain.some(function (m) { return !/=REDACTED$/.test(m); })
                || encoded.some(function (m) { return !/%3[dD]REDACTED$/.test(m); });
        }
    },
    {
        name: 'sensitive value in embedded JSON',
        test: function (html) {
            var matches = html.match(SENSITIVE_JSON_KEY) || [];
            return matches.some(function (match) { return !/:\s*"(REDACTED)?"/.test(match); });
        }
    },
    { name: 'csrf token value', re: /csrf["'\s:=]+[A-Za-z0-9+/=_-]{16,}/i },
    /*
     * Every cart row carries a data-encoded-offering blob: a signed, percent
     * encoded description of the offer this shopper was quoted. The percent
     * escapes keep it out of isTokenLike's alphabet, so it needs its own probe.
     */
    { name: 'encoded offering blob', re: /encoded-offering="(?!REDACTED")[^"]+"/i },
    { name: 'session id value', re: /session[-_]?id["'\s:=]+[A-Za-z0-9-]{16,}/i },
    { name: 'bearer token', re: /bearer\s+[A-Za-z0-9._-]{20,}/i },
    {
        name: 'long opaque token',
        test: function (html) {
            //Chrome origin-trial tokens are public by design and appear on any
            //captured page, so they are not treated as a finding
            var scannable = html.replace(/<meta[^>]*origin-trial[^>]*>/gi, '');
            var doc = new JSDOM(scannable).window.document;
            var leaked = false;
            //an element id or class may legitimately be a long generated string
            //('QuickLink...' on Kroger sites), so those attributes are exempt.
            //Text is still scanned, because inline script is where tokens hide.
            doc.querySelectorAll('*').forEach(function (el) {
                Array.prototype.slice.call(el.attributes).forEach(function (attr) {
                    if (!STRUCTURAL_ATTR.test(attr.name) && isTokenLike(attr.value)) {
                        leaked = true;
                    }
                });
            });
            var quotedInText = scannable.replace(/<[^>]*>/g, ' ').match(/"[A-Za-z0-9+/=_-]{40,}"/g) || [];
            return leaked || quotedInText.some(function (run) {
                return isTokenLike(run.slice(1, -1));
            });
        }
    }
];

/**
 * @property {Function}pickEntry Finds the HTML document entry to turn into a fixture.
 * @param {Object} har parsed HAR archive
 * @param {string} match substring the request URL must contain
 * @returns {Object} the largest matching HTML response entry
 */
function pickEntry(har, match) {
    var candidates = har.log.entries.filter(function (entry) {
        return entry.request.url.indexOf(match) !== -1
            && /text\/html/.test(entry.response.content.mimeType || '')
            && (entry.response.content.text || '').length > 0;
    });
    if (candidates.length === 0) {
        throw new Error('no HTML response in the HAR matching: ' + match);
    }
    //the search page is by far the largest HTML document in a capture
    candidates.sort(function (a, b) {
        return b.response.content.text.length - a.response.content.text.length;
    });
    return candidates[0];
}

/**
 * @property {Function}sanitize Strips executable and identifying content from a page.
 * @param {string} html raw response body
 * @param {Object} options {names} extra literal names to strike out everywhere
 * @returns {string} a fixture safe to commit
 */
function sanitize(html, options) {
    var dom = new JSDOM(html);
    var doc = dom.window.document;

    //scripts carry almost every token and are never read by the extension
    doc.querySelectorAll('script, noscript, iframe, link[rel=preconnect], meta[name*=token i]')
        .forEach(function (el) { el.remove(); });

    //drop comment nodes, which Amazon uses to inline config blobs
    var walker = doc.createTreeWalker(doc.documentElement, dom.window.NodeFilter.SHOW_COMMENT);
    var comments = [];
    while (walker.nextNode()) {
        comments.push(walker.currentNode);
    }
    comments.forEach(function (node) { node.remove(); });

    //redact identifying attribute values but keep the attributes, so any
    //selector that keys off their presence still behaves the same
    doc.querySelectorAll('*').forEach(function (el) {
        Array.prototype.slice.call(el.attributes).forEach(function (attr) {
            if (STRUCTURAL_ATTR.test(attr.name)) {
                return;
            }
            if (SENSITIVE_ATTR.test(attr.name) || isTokenLike(attr.value)) {
                el.setAttribute(attr.name, 'REDACTED');
            } else if (attr.value.length > 80 && SENSITIVE_KEY.test(attr.value)) {
                el.setAttribute(attr.name, 'REDACTED');
            }
        });
    });

    //the signed-in greeting and the delivery area both name the shopper
    doc.querySelectorAll(IDENTIFYING_SELECTORS.join(', '))
        .forEach(function (el) { el.textContent = 'REDACTED'; });

    //a hidden input is named by its 'name', not by the attribute holding the
    //secret, so decide from the field name whether its value is sensitive
    doc.querySelectorAll('input, meta').forEach(function (el) {
        var label = (el.getAttribute('name') || '') + ' ' + (el.getAttribute('id') || '')
            + ' ' + (el.getAttribute('property') || '');
        if (SENSITIVE_ATTR.test(label) && el.hasAttribute('value')) {
            el.setAttribute('value', 'REDACTED');
        }
    });

    var out = dom.serialize();
    //JSON embedded in attributes, e.g. data-rctx='{"sid":"...","cid":"..."}'
    out = out.replace(SENSITIVE_JSON_KEY, function (match) {
        return match.replace(/:\s*"[^"]*"$/, ':"REDACTED"');
    });
    out = out.replace(AMAZON_ID, 'REDACTED');
    out = out.replace(TRACKING_PARAMS, function (match) {
        return match.slice(0, match.indexOf('=') + 1) + 'REDACTED';
    });
    out = out.replace(TRACKING_PARAMS_ENCODED, function (match, separator, key) {
        return separator + key + '%3DREDACTED';
    });
    //rewrite the phrases that introduce an account holder, whoever they are
    NAME_PHRASES.forEach(function (phrase) {
        out = out.replace(phrase.re, phrase.replace);
    });
    //then remove any name the caller told us about explicitly, including the
    //first name on its own, which the phrase patterns above would not catch
    var names = (options && options.names) || [];
    names.forEach(function (name) {
        String(name).split(/\s+/).concat([name]).forEach(function (part) {
            if (part.length < 3) {
                return;
            }
            out = out.replace(new RegExp('\\b' + escapeRegExp(part) + '\\b', 'gi'), 'REDACTED');
        });
    });
    //replaced with a non-address, so the fixture cannot trip the email probe
    out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, 'REDACTED');
    return out;
}

/**
 * @property {Function}escapeRegExp Makes a literal string safe inside a RegExp.
 * @param {string} value literal to escape
 * @returns {string} escaped literal
 */
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @property {Function}scanForPII Reports anything sensitive left in a fixture.
 * @param {string} html sanitized output
 * @param {Array} names literal names that must not appear anywhere
 * @returns {Array} names of probes that still match
 */
function scanForPII(html, names) {
    var found = PII_PROBES.filter(function (probe) {
        return probe.test ? probe.test(html) : probe.re.test(html);
    }).map(function (probe) { return probe.name; });
    //an explicitly supplied name surviving anywhere is always a failure
    (names || []).forEach(function (name) {
        if (new RegExp('\\b' + escapeRegExp(name) + '\\b', 'i').test(html)) {
            found.push('account holder name (literal)');
        }
    });
    return found;
}

/**
 * @property {Function}defaultNames Names to strike out when none were given.
 *          A HAR is captured from the machine running this script, so the git
 *          identity is almost always the account holder shown in the page nav.
 * @returns {Array} names to redact
 */
function defaultNames() {
    try {
        var configured = require('child_process')
            .execSync('git config user.name', { encoding: 'utf8' }).trim();
        return configured ? [configured] : [];
    } catch (error) {
        return [];
    }
}

if (require.main === module) {
    var positional = [];
    var names = [];
    for (var argIndex = 2; argIndex < process.argv.length; argIndex++) {
        if (process.argv[argIndex] === '--name') {
            names.push(process.argv[++argIndex]);
        } else {
            positional.push(process.argv[argIndex]);
        }
    }
    var harPath = positional[0];
    var urlMatch = positional[1];
    var outPath = positional[2];
    if (!harPath || !urlMatch || !outPath) {
        console.error('usage: node test/tools/harToFixture.js <file.har> <url-substring> <output-path> [--name "First Last"]');
        process.exit(1);
    }
    if (names.length === 0) {
        names = defaultNames();
    }
    var har = JSON.parse(fs.readFileSync(harPath, 'utf8'));
    var entry = pickEntry(har, urlMatch);
    var raw = entry.response.content.text;
    var clean = sanitize(raw, { names: names });
    var leaks = scanForPII(clean, names);
    console.log('redacting  : ' + (names.length ? names.map(function (n) {
        return n.replace(/\S/g, '*');
    }).join(', ') + ' (' + names.length + ' name(s))' : 'no explicit names given'));

    console.log('source url : ' + entry.request.url.slice(0, 100));
    console.log('raw size   : ' + raw.length);
    console.log('fixture    : ' + clean.length + ' bytes (' +
        Math.round((1 - clean.length / raw.length) * 100) + '% removed)');

    if (leaks.length > 0) {
        console.error('REFUSING TO WRITE, sanitizer missed: ' + leaks.join(', '));
        process.exit(1);
    }
    fs.writeFileSync(outPath, clean);
    console.log('clean      : no PII probe matched');
    console.log('wrote      : ' + outPath);
}

module.exports = { pickEntry, sanitize, scanForPII, isTokenLike };
