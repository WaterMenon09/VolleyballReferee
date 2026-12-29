// Google Analytics runs only after a yes. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ANALYTICS = 'https://www.googletagmanager.com/gtag/js?id=G-RBPL9H3D0Y';
const OFF = 'ga-disable-G-RBPL9H3D0Y';

function element(tag) {
    const classes = new Set(), on = {};
    let buttons;
    return {
        tag, on, classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
        setAttribute() {},
        addEventListener(type, fn) { on[type] = fn; },
        querySelectorAll() { return (buttons ??= ['no', 'yes'].map(value => ({ ...element('button'), value }))); },
        remove() { this.parent.splice(this.parent.indexOf(this), 1); }
    };
}

// A page load: the gtag stub's two entries, one switch with its label, then the real usage.js.
function open({ store = {}, url = 'https://spikesheet.test/', cookies = '', position = 'fixed' } = {}) {
    const head = [], body = [], heard = {}, cookieWrites = [], roomFreed = [];
    const box = element('input'), label = element('label');
    box.id = 'setUsage';
    [box, label].forEach(el => el.classList.add('hidden'));
    const into = list => ({ append(el) { el.parent = list; list.push(el); } });
    const window = {
        dataLayer: [['js'], ['config']],
        location: new URL(url),
        localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
        document: {
            currentScript: { src: new URL('usage.js', url).href },
            head: into(head), body: into(body),
            documentElement: { style: { setProperty() {}, removeProperty(name) { roomFreed.push(name); } } },
            createElement: element,
            querySelectorAll: q => ({ 'input[data-usage]': [box], 'label[for="setUsage"]': [label] })[q],
            querySelector: q => ({ 'label[for="setUsage"]': label })[q],
            get cookie() { return cookies; },
            set cookie(c) { cookieWrites.push(c); }
        },
        getComputedStyle: () => ({ position }),
        ResizeObserver: class { observe() {} },
        addEventListener(type, fn) { heard[type] = fn; },
        URL
    };
    window.window = window;
    const page = {
        window, store, box, label, heard, cookieWrites, roomFreed,
        requests: () => head.map(s => s.src),
        script: () => head.at(-1),
        asks: () => body.length,
        bar: () => body[0],
        press: value => body[0].querySelectorAll('button').find(b => b.value === value).on.click(),
        flip(on) { box.checked = on; box.on.change(); }
    };
    page.run = () => { vm.runInNewContext(read('usage.js'), window); return page; };
    return page.run();
}

test('nothing is loaded before an answer, and the page asks', () => {
    const page = open();
    assert.deepEqual(page.requests(), []);
    assert.equal(page.asks(), 1);
    assert.equal(page.store['vb-usage'], undefined);
    assert.equal(page.box.checked, false);
    assert.equal(page.box.classList.contains('hidden') || page.label.classList.contains('hidden'), false, 'the switch works, so it shows');
});

test('yes is kept, loads Google once and sends the visit from its start', () => {
    const page = open();
    page.window.dataLayer.push(['event', 'launch']);
    page.press('yes');
    assert.deepEqual(page.requests(), [ANALYTICS]);
    assert.deepEqual(page.window.dataLayer, [['js'], ['config'], ['event', 'launch']]);
    assert.equal(page.window[OFF], false);
    assert.equal(page.store['vb-usage'], 'yes');
    assert.equal(page.asks(), 0);
    assert.equal(page.box.checked, true);
    page.script().onload();
    page.flip(false);
    page.flip(true);
    assert.deepEqual(page.requests(), [ANALYTICS]);
});

test('no is kept and loads nothing', () => {
    const page = open();
    page.press('no');
    assert.deepEqual(page.requests(), []);
    assert.equal(page.window[OFF], true);
    assert.equal(page.store['vb-usage'], 'no');
    assert.equal(page.asks(), 0);
    assert.equal(page.box.checked, false);
});

test('a stored answer is followed without asking', () => {
    const yes = open({ store: { 'vb-usage': 'yes' } });
    assert.deepEqual([yes.requests(), yes.asks(), yes.box.checked], [[ANALYTICS], 0, true]);
    const no = open({ store: { 'vb-usage': 'no' } });
    assert.deepEqual([no.requests(), no.asks(), no.box.checked], [[], 0, false]);
    const odd = open({ store: { 'vb-usage': 'maybe' } });
    assert.deepEqual([odd.requests(), odd.asks()], [[], 1]);
});

test('what happened while the answer was no is never sent', () => {
    const page = open({ store: { 'vb-usage': 'no' } }), set = page_title => ['set', { page_title }];
    page.window.dataLayer.push(set('Home'), ['event', 'launch'], set('Setup'), ['event', 'page_view']);
    page.flip(true);
    // Without the last `set`, Google reads document.title, which holds the team names while a sheet prints.
    assert.deepEqual(page.window.dataLayer, [['js'], ['config'], set('Setup')]);
    assert.deepEqual(page.requests(), [ANALYTICS]);
    // Turned off and on again while Google's script is still on its way.
    page.flip(false);
    page.window.dataLayer.push(['event', 'match_end']);
    page.flip(true);
    assert.deepEqual(page.window.dataLayer, [['js'], ['config'], set('Setup')]);
    const guide = open({ store: { 'vb-usage': 'no' } }); // no app.js, so no `set`
    guide.flip(true);
    assert.deepEqual(guide.window.dataLayer, [['js'], ['config']]);
    // Once it runs, the queue is its own, and the off switch does the work.
    page.script().onload();
    page.flip(false);
    assert.equal(page.window[OFF], true);
    page.window.dataLayer.push(['event', 'settings_reset']);
    page.flip(true);
    assert.equal(page.window[OFF], false);
    assert.equal(page.window.dataLayer.length, 4);
    assert.equal(page.requests().length, 1);
});

test('after a failed load, off and on tries again', () => {
    const page = open({ store: { 'vb-usage': 'yes' } });
    page.script().onerror();
    page.flip(false);
    page.flip(true);
    assert.equal(page.requests().length, 2);
});

test('without a yes the cookies that hold the ID are deleted, and only those', () => {
    const cookies = '_ga=GA1.1.5; other=1; _ga_RBPL9H3D0Y=GS2.1; _ga_ANOTHERSITE=GS2.1'; // the host has other sites
    const deleted = page => {
        const writes = page.cookieWrites.splice(0);
        assert.ok(writes.every(c => /=; path=\/; max-age=0/.test(c)));
        assert.equal(writes.filter(c => c.endsWith('; domain=spikesheet.test')).length, writes.length / 2);
        return writes.map(c => c.split('=')[0]);
    };
    const both = ['_ga', '_ga', '_ga_RBPL9H3D0Y', '_ga_RBPL9H3D0Y'];
    const page = open({ cookies });
    assert.deepEqual(deleted(page), both, 'left from before the app asked');
    page.press('yes');
    assert.deepEqual(deleted(page), []);
    page.flip(false);
    assert.deepEqual(deleted(page), both);
    assert.deepEqual(deleted(open({ cookies, store: { 'vb-usage': 'yes' } })), []);
    assert.deepEqual(deleted(open({ cookies, store: { 'vb-usage': 'no' } })), both);
});

test('an answer given in another tab, or on the page behind Back, is followed', () => {
    const page = open();
    page.store['vb-usage'] = 'yes';
    page.heard.storage({ key: 'vb-match-state' });
    assert.equal(page.asks(), 1);
    page.heard.storage({ key: 'vb-usage' });
    assert.deepEqual([page.requests(), page.asks(), page.box.checked], [[ANALYTICS], 0, true]);
    page.store['vb-usage'] = 'no';
    page.heard.pageshow({ persisted: true });
    assert.deepEqual([page.window[OFF], page.box.checked], [true, false]);
});

test('this computer and the local network never load Google, but can ask', () => {
    for (const url of ['http://localhost:8000/', 'http://127.0.0.1/', 'http://[::1]:8000/', 'http://192.168.1.4:8000/', 'http://10.0.0.2/', 'http://172.20.0.2/', 'file:///app/index.html']) {
        const page = open({ url });
        assert.equal(page.asks(), 1, url);
        page.press('yes');
        assert.deepEqual(page.requests(), [], url);
        assert.equal(page.box.checked, true, url);
    }
});

test('storage that throws does not break the page', () => {
    const page = open();
    page.window.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    page.bar().remove();
    page.run();
    assert.equal(page.asks(), 1);
    page.press('yes');
    assert.equal(page.asks(), 0);
    assert.deepEqual(page.requests(), [ANALYTICS]);
});

test('with the previous stylesheet still cached, the question waits for the next visit', () => {
    const page = open({ position: 'static' });
    assert.equal(page.asks(), 0);
    assert.equal(page.store['vb-usage'], undefined);
});

test('every page asks through usage.js, and none loads Google by itself', () => {
    const guides = readdirSync(new URL('../guides/', import.meta.url)).filter(f => f.endsWith('.html')).map(f => 'guides/' + f);
    const pages = ['index.html', 'privacy.html', ...guides].filter(f => existsSync(new URL('../' + f, import.meta.url)));
    for (const page of pages) {
        const html = read(page), tag = `<script defer src="${page.includes('/') ? '../' : ''}usage.js"></script>`;
        assert.doesNotMatch(html, /googletagmanager\.com/, page);
        assert.equal(html.split(tag).length, 2, page);
        assert.ok(html.indexOf(tag) < html.indexOf("gtag('config'"), page);
        const options = html.match(/gtag\('config', 'G-RBPL9H3D0Y', \{([^}]*)\}\);/)?.[1] ?? '';
        assert.match(options, /allow_google_signals: false/, page);
        assert.match(options, /allow_ad_personalization_signals: false/, page);
        assert.equal(/send_page_view: false/.test(options), page === 'index.html', page);
    }
});

test('the homepage answers "Where does my match data go?" the same way for people and for search engines', () => {
    const html = read('index.html'), flat = text => text.replace(/\s+/g, ' ').trim();
    const shown = Object.fromEntries([...html.matchAll(/<summary>([^<]*)<\/summary>\s*<p>([^<]*)<\/p>/g)].map(m => [flat(m[1]), flat(m[2])]));
    const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const asked = data['@graph'].find(x => x['@type'] === 'FAQPage').mainEntity;
    assert.deepEqual(Object.fromEntries(asked.map(q => [q.name, q.acceptedAnswer.text])), shown);
    assert.match(shown['Where does my match data go?'], /If you say yes when the app asks, Google Analytics/);
});

test('storage cleared in another tab takes the yes back and asks again', () => {
    const page = open({ store: { 'vb-usage': 'yes' } });
    delete page.store['vb-usage'];
    page.heard.storage({ key: null });
    assert.equal(page.window[OFF], true);
    assert.equal(page.asks(), 1);
});

test('the room kept for the bar goes with it, also in a tab in the background', () => {
    const page = open();
    page.roomFreed.length = 0;
    page.store['vb-usage'] = 'no';
    page.heard.storage({ key: 'vb-usage' });
    assert.deepEqual(page.roomFreed, ['--usage-h']);
});
