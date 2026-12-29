// The two looks: which one shows, what is remembered, and the players' walk. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { boot, startMatch, confirmLineups, point, undo, plain, winSet, nextSet, sideOf } from './harness.mjs';

// A page load: boot() alone does not run the start-up code.
const open = store => { const app = boot(store); app.run('init()'); return app; };
const media = app => app.run("document.getElementById('courtCss')").media;
const classic = app => app.run('classicOn()');
// A match in progress as v4.37 saved it: no courtUi field.
function oldMatch() {
    const store = startMatch({ rotation: false }).store;
    const saved = JSON.parse(store['vb-match-state']);
    delete saved.state.courtUi;
    store['vb-match-state'] = JSON.stringify(saved);
    delete store['vb-new-look-seen'];
    return store;
}
const setLook = (app, on) => app.run(`onSettingChange({ type: 'checkbox', checked: ${on}, dataset: { setting: 'classicUi' } })`);

test('everyone gets the new look, and the switch survives a reload', () => {
    const app = open();
    assert.equal(classic(app), false);
    assert.equal(media(app), 'screen');
    setLook(app, true);
    assert.equal(media(app), 'not all');
    assert.equal(classic(open(app.store)), true);
    setLook(app, false);
    assert.equal(media(app), 'screen');
    assert.equal(classic(open(app.store)), false);
});

test('the look is no match rule: it stays out of presets and share links', () => {
    const app = boot();
    setLook(app, true);
    assert.equal(app.run("RULE_KEYS.includes('classicUi')"), false);
    assert.doesNotMatch(JSON.stringify(app.run("sanitizePreset({ name: 'x', matchType: 3, rules: { ...snapshotRules(), classicUi: true } })")), /classicUi/);
});

test('a match begun before v5.0 keeps the original look until it ends', () => {
    const app = open(oldMatch());
    assert.equal(classic(app), true);
    assert.equal(media(app), 'not all');
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    assert.equal(app.state.matchOver, true);
    assert.equal(media(app), 'screen');
    undo(app); // the match is live again, and must not jump back to the old look
    assert.equal(media(app), 'screen');
});

test('leaving such a match for setup shows the new look at once', () => {
    const app = open(oldMatch());
    app.run('resetToSetup()');
    assert.equal(media(app), 'screen');
});

test('during such a match the switch shows what is on screen, and using it wins', () => {
    const app = open(oldMatch());
    setLook(app, false);
    assert.equal(media(app), 'screen');
    assert.equal(classic(open(app.store)), false);
    const again = open(app.store);
    assert.equal(media(again), 'screen');
});

test('a match begun in v5.0 follows the switch only', () => {
    const app = startMatch({ rotation: false });
    assert.equal(classic(app), false);
    const again = open(app.store);
    assert.equal(classic(again), false);
});

test('returning users are told once, and only when the new look is showing', () => {
    const notice = app => (app.run("document.getElementById('appNotice')").classList.contains('is-on')
        ? app.run("document.getElementById('appNoticeText')").textContent : null);
    const fresh = open();
    assert.equal(notice(fresh), null);
    fresh.store['vb-settings'] = '{}';
    const second = open(fresh.store);
    assert.equal(notice(second), null, 'someone who started on v5.0 has nothing to be told');

    const store = { 'vb-settings': '{}' };
    const back = open(store);
    assert.match(notice(back), /new look/);
    back.run('_noticeUndo()');
    assert.equal(media(back), 'not all');
    assert.equal(classic(open(store)), true);
    const later = open(store);
    assert.equal(notice(later), null);

    const held = open(oldMatch());
    assert.equal(notice(held), null);
    held.run('chooseLook(false)');
    assert.equal(media(held), 'screen');
    assert.equal(notice(held), null, 'someone who just turned the switch knows where it is');
    assert.equal(notice(open(held.store)), null);
});

// What the toast says, or null.
const said = app => (app.byId.appNotice.classList.contains('is-on') ? app.byId.appNoticeText.textContent : null);
const returning = (more = {}) => ({ 'vb-settings': '{}', ...more });

test('the notice about the new look waits its turn', () => {
    const app = open(oldMatch());
    app.window.localStorage.setItem = (k, v) => { if (k === 'vb-match-history') throw new Error('full'); app.store[k] = String(v); };
    app.run("endEarly('abandoned', null, '')");
    assert.match(said(app), /kept in Match History: storage full/, 'the only warning that this match is about to be lost');
    app.run('hideNotice(); resetToSetup()');
    assert.match(said(app), /new look/);

    const link = boot(returning());
    link.run("_pendingShare = 'nonsense'; init()");
    assert.doesNotMatch(said(link), /new look/, 'a shared link has its own message');
    link.run("hideNotice(); showScreen('home')");
    assert.match(said(link), /new look/);
});

test('the switch in Settings always shows the look on screen', () => {
    const app = open(oldMatch()), box = { type: 'checkbox', dataset: { setting: 'classicUi' } };
    app.window.document.querySelectorAll = q => (q.includes('[data-setting]') ? [box] : []);
    app.run('syncSettingsInputs()');
    assert.equal(box.checked, true, 'a match from before v5.0');
    app.run('chooseLook(false)');
    assert.equal(box.checked, false);
    app.run('chooseLook(true)'); // as the notice's Undo does, with Settings open
    assert.equal(box.checked, true);
});

test('the phone\u2019s status bar follows the look, and a page from before v5.0 keeps the original', () => {
    const app = boot(), bar = {};
    const find = app.window.document.querySelector;
    app.window.document.querySelector = q => (q.includes('theme-color') ? bar : find(q));
    app.run('applyUi()');
    assert.equal(bar.content, '#10292d');
    app.run('chooseLook(true)');
    assert.equal(bar.content, '#071545');
    const old = boot(), get = old.window.document.getElementById;
    old.window.document.getElementById = id => (id === 'courtCss' ? null : get(id));
    assert.equal(classic(old), true);
});

test('nothing in court.css reaches the text of the match sheet', () => {
    const css = readFileSync(new URL('../court.css', import.meta.url), 'utf8');
    assert.match(css, /\.modal-content p:where\(:not\(\.ms \*\)\)/);
    assert.doesNotMatch(css, /\.modal-content p[ ,{]/);
});

// index.html decides the look before the first paint; app.js must agree or the page flashes.
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const FIRST_PAINT = HTML.match(/id="courtCss">\s*<script>([\s\S]*?)<\/script>/)?.[1];
function firstPaint(store) {
    const link = {}, meta = {};
    vm.runInNewContext(FIRST_PAINT, {
        localStorage: { getItem: k => store[k] ?? null },
        document: { getElementById: () => link, querySelector: () => meta }
    });
    return link.media === 'not all';
}

test('the first-paint script and app.js pick the same look', () => {
    const live = { ...startMatch({ rotation: false }).store };
    const over = JSON.parse(oldMatch()['vb-match-state']); over.state.matchOver = true;
    const cases = {
        empty: {},
        'original chosen': { 'vb-settings': '{"classicUi":true}' },
        'new chosen': { 'vb-settings': '{"classicUi":false}' },
        'old match': oldMatch(),
        'new match': live,
        'new match, original chosen': { ...live, 'vb-settings': '{"classicUi":true}' },
        'old finished match': { 'vb-match-state': JSON.stringify(over) },
        'corrupt settings': { 'vb-settings': '{nope' },
        'null settings': { 'vb-settings': 'null' },
        'corrupt match': { 'vb-match-state': '"x' }
    };
    for (const [name, store] of Object.entries(cases)) {
        const app = open({ ...store });
        assert.equal(firstPaint(store), classic(app), name);
    }
});

test('every guide page and the privacy page pick their look with the same script as the app', () => {
    const root = new URL('../', import.meta.url);
    const guides = readdirSync(new URL('guides/', root)).filter(f => f.endsWith('.html')).map(f => 'guides/' + f);
    assert.equal(guides.length, 7);
    for (const f of [...guides, 'privacy.html']) {
        const page = readFileSync(new URL(f, root), 'utf8');
        assert.equal(page.match(/id="courtCss">\s*<script>([\s\S]*?)<\/script>/)?.[1], FIRST_PAINT, f);
        assert.ok(page.indexOf('styles.css"') < page.indexOf('court.css"'), f);
    }
});

test("the homepage's demo turns a team one place on every side-out", () => {
    const app = boot();
    app.window.matchMedia = () => ({ matches: true, addEventListener() {} }); // reduced motion: it goes straight to the last frame
    const el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {}, insertAdjacentHTML() {} });
    const parts = {}, tiles = { 1: Array.from({ length: 6 }, el), 2: Array.from({ length: 6 }, el) };
    const widget = { querySelector: s => (parts[s] ??= el()), querySelectorAll: s => tiles[s.includes('t1') ? 1 : 2] };
    app.window.homeDemo.init({ nodeType: 1, firstElementChild: widget });
    // Two side-outs each, so whoever stood in position 3 serves now.
    assert.deepEqual([1, 2].map(t => tiles[t].map(x => x.textContent).join(' ')), ['10 15 1 12 13 21', '5 16 8 7 20 11']);
    assert.deepEqual(['1', '2'].map(t => parts[`[data-score="${t}"]`].textContent), ['16', '14']);
});

test('text on a team colour is readable in the new look, and unchanged in the original', () => {
    const app = boot();
    const presets = [...new Set([...HTML.matchAll(/data-color="(#[0-9a-f]{6})"/gi)].map(m => m[1]))];
    assert.ok(presets.length >= 8);
    const lum = hex => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const hex of presets) {
        const ink = app.run(`inkFor(hexToRgb('${hex}'))`);
        const [a, b] = [lum(hex), lum(ink)].sort((x, y) => y - x);
        assert.ok((a + 0.05) / (b + 0.05) >= 3, `${ink} on ${hex}`);
    }
    setLook(app, true);
    assert.equal(app.run("inkFor('46, 204, 113')"), '#ffffff');
    assert.equal(app.run("inkFor('255, 235, 59')"), '#0a1437');
});

// ── The walk: `step` is 1 for a rotation, -1 for undoing one, 0 for anything else ──
const six = (...p) => p.map(String);
const step = (app, before, after) => app.run(`walkStep(${JSON.stringify(before)}, ${JSON.stringify(after)})`);

test('players walk on a rotation and back on its undo, and for nothing else', () => {
    const app = boot();
    const line = six(1, 2, 3, 4, 5, 6), next = six(2, 3, 4, 5, 6, 1);
    assert.equal(step(app, line, next), 1);
    assert.equal(step(app, next, line), -1);
    assert.equal(step(app, line, line), 0);
    assert.equal(step(app, line, six(2, 3, 4, 5, 9, 1)), 1, 'the libero comes off on the same side-out');
    assert.equal(step(app, line, six(2, 3, 4, 9, 8, 1)), 0, 'four of six is not a rotation');
    assert.equal(step(app, line, six(1, 2, 9, 4, 5, 6)), 0, 'a substitution');
    assert.equal(step(app, line, six(2, 1, 3, 4, 5, 6)), 0, 'a corrected lineup');
    assert.equal(step(app, line, six(21, 22, 23, 24, 25, 26)), 0, 'the other team, after a court swap');
    assert.equal(step(app, [], line), 0);
    assert.equal(step(app, undefined, line), 0);
});

test('in a match, a side-out and its undo walk; a substitution, a lineup fix, a court swap and a new set do not', () => {
    const app = startMatch();
    app.run('var walks = []; walkTiles = (tiles, step) => walks.push(step)');
    const walks = act => { app.run('walks.length = 0'); act(); return plain(app.run('walks')); };
    assert.deepEqual(walks(() => point(app, 'Alpha')), [], 'the serving team scores: nobody moves');
    assert.deepEqual(walks(() => point(app, 'Bravo')), [1]);
    assert.deepEqual(walks(() => undo(app)), [-1]);
    assert.deepEqual(walks(() => app.run(`makeSubstitution(${sideOf(app, 'Alpha')}, 2, '9', false)`)), []);
    assert.deepEqual(walks(() => app.run('swapTeams()')), []);
    assert.deepEqual(walks(() => point(app, 'Bravo')), [1], 'the side the team stands on does not matter');
    assert.deepEqual(walks(() => { winSet(app, 'Alpha'); app.run('walks.length = 0'); nextSet(app); }), []);
    const again = startMatch(), side = sideOf(again, 'Bravo');
    again.run('var walks = []; walkTiles = (tiles, step) => walks.push(step)');
    point(again, 'Bravo');
    again.run('walks.length = 0; resetToSetup()');
    again.state.hasRotation = true;
    again.run(`state.team1Rotation = ${JSON.stringify(six(1, 2, 3, 4, 5, 6))}; state.team2Rotation = ${JSON.stringify(six(21, 22, 23, 24, 25, 26))}; beginMatch()`);
    assert.deepEqual(plain(again.run('walks')), [], `the next match with the same lineups (side ${side})`);
    app.run('settings.classicUi = true');
    assert.deepEqual(walks(() => { point(app, 'Alpha'); point(app, 'Bravo'); }), [], 'the original look stays still');
});

// ── The result screen ──
const result = app => app.run("document.getElementById('finalScore')").innerHTML;
const winnerSide = app => app.run("document.getElementById('matchResult')").dataset.winner;

test('the result is filled with the colour of the side that won, also after a reload or a replayed ending', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    assert.equal(winnerSide(app), sideOf(app, 'Alpha'));
    const reloaded = boot(app.store);
    reloaded.run('restoreSavedMatch()');
    assert.equal(winnerSide(reloaded), sideOf(reloaded, 'Alpha'));
    undo(app);
    app.run("endEarly('incomplete', " + sideOf(app, 'Alpha') + ", '')");
    assert.equal(winnerSide(app), sideOf(app, 'Bravo'));
    undo(app);
    app.run("endEarly('abandoned', null, '')");
    assert.equal(winnerSide(app), 0, 'nobody won, so nobody\u2019s colour');
});

test('the lead chart rises for the left team, falls for the right, and names the largest lead', () => {
    const app = startMatch({ rotation: false });
    const [left, right] = [app.state.team1Name, app.state.team2Name];
    point(app, left, 2); point(app, right, 7); // 2-7: the left team by 2, then the right by 5
    app.run("endEarly('abandoned', null, '')");
    const chart = result(app).match(/<div class="lead-chart[^]*?<\/div>/)[0];
    assert.match(chart, new RegExp(`aria-label="Largest lead: ${right} by 5"`));
    assert.match(chart, /viewBox="0 -3 9 8"/, 'at least 3 a side, so a close set does not look wild');
    assert.match(chart, /class="lead-edge" d="M0 0 1 -1 2 -2 3 -1 4 0 5 1 6 2 7 3 8 4 9 5"/);
    assert.match(chart, /class="lead-1" d="M0 0L0 0 1 -1 2 -2 3 -1 4 0 5 0 6 0 7 0 8 0 9 0 9 0Z"/, 'the left team only above the line');
    assert.match(chart, /lead-most-2" style="--x:100.0%;--y:100.0%">by 5</);
});

test('a chart says what was played when the rest of the set was given to the other team', () => {
    const app = startMatch({ rotation: false });
    const [left, right] = [app.state.team1Name, app.state.team2Name];
    point(app, left, 20); point(app, right, 3);
    app.run("endEarly('incomplete', 1, '')"); // the team that led 20-3 cannot go on, and loses it 20-25
    assert.match(result(app), /set-chart-score">20 – 25<[^]*set-chart-played court-only">20–3 played</);
    const normal = startMatch({ sets: 3 });
    winSet(normal, 'Alpha'); nextSet(normal); winSet(normal, 'Alpha');
    assert.doesNotMatch(result(normal), /set-chart-played/);
});

test('a team name cannot break out of the chart it labels', () => {
    const app = startMatch({ rotation: false });
    app.state.team1Name = 'A" onclick="alert(1)';
    point(app, app.state.team1Name, 3);
    app.run("endEarly('abandoned', null, '')");
    assert.doesNotMatch(result(app), /" onclick="/);
});
