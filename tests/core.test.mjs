// Scoring-core tests. Run: node --test tests/*.test.mjs
// Loads the real app.js into node:vm with a stub DOM: no dependencies, nothing to install.
// This checks state, not rendering. Screens still need a browser over HTTP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

function stubElement() {
    const props = {};
    const classes = new Set(['hidden']);
    const classList = {
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        contains: c => classes.has(c),
        toggle: (c, force) => ((force ?? !classes.has(c)) ? classes.add(c) : classes.delete(c))
    };
    return new Proxy(function () {}, {
        get(_, key) {
            if (key === 'classList') return classList;
            if (key === 'then') return undefined;
            if (key === 'length') return 0;
            if (key === Symbol.toPrimitive) return () => '';
            if (key === Symbol.iterator) return function* () {};
            if (key === 'querySelectorAll' || key === 'getClientRects') return () => [];
            if (key === 'style' || key === 'dataset') return (props[key] ??= { setProperty() {} });
            if (key in props) return props[key];
            if (['value', 'textContent', 'innerHTML'].includes(key)) return '';
            return stubElement();
        },
        set(_, key, value) { props[key] = value; return true; },
        apply: () => stubElement()
    });
}

// Boots the app against `store`. Booting twice on one store is a page reload.
function boot(store = {}) {
    const byId = {};
    const window = {
        document: {
            getElementById: id => (byId[id] ??= stubElement()),
            querySelector: () => stubElement(),
            querySelectorAll: () => [],
            createElement: stubElement,
            createDocumentFragment: stubElement,
            addEventListener() {},
            documentElement: stubElement(),
            body: stubElement(),
            visibilityState: 'visible'
        },
        localStorage: {
            getItem: k => store[k] ?? null,
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: k => { delete store[k]; }
        },
        location: { hostname: 'localhost', hash: '', search: '', pathname: '/', origin: 'http://localhost', href: 'http://localhost/' },
        history: { replaceState() {} },
        navigator: {},
        addEventListener() {},
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        getComputedStyle: () => ({ getPropertyValue: () => '#112233' }),
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        requestAnimationFrame() {},
        console, performance, URL, URLSearchParams, TextEncoder, TextDecoder, btoa, atob
    };
    window.window = window.self = window;
    const context = vm.createContext(window);
    vm.runInContext(SOURCE, context);
    const run = code => vm.runInContext(code, context);
    return { run, store, byId, window, state: run('state') };
}

const ALPHA = Array.from({ length: 12 }, (_, i) => String(i + 1));  // libero 12
const BRAVO = Array.from({ length: 12 }, (_, i) => String(i + 21)); // libero 32

// Starts a match the way the app does: setup values, then confirmed starting lineups.
function startMatch({ sets = 5, settings = {}, rotation = true, store } = {}) {
    const app = boot(store);
    Object.assign(app.run('settings'), settings);
    Object.assign(app.state, {
        team1Name: 'Alpha', team2Name: 'Bravo',
        team1Players: [...ALPHA], team2Players: [...BRAVO],
        team1Libero: '12', team2Libero: '32',
        matchType: sets, setsToWin: Math.ceil(sets / 2), hasRotation: rotation
    });
    if (rotation) confirmLineups(app, false);
    else app.run('beginMatch()');
    return app;
}

function confirmLineups(app, isNewSet = true) {
    const setup = app.run('rotationSetupState');
    setup.isNewSet = isNewSet;
    for (const side of [1, 2]) {
        const six = app.state[`team${side}Players`].slice(0, 6);
        six.forEach((p, i) => { setup[`team${side}Rotation`][i + 1] = p; });
    }
    app.run('confirmRotationSetup()');
}

const sideOf = (app, name) => (app.state.team1Name === name ? 1 : 2);
const point = (app, name, n = 1) => { for (let i = 0; i < n; i++) app.run(`addPoint(${sideOf(app, name)})`); };
const undo = app => app.run('undoLastAction()');
const server = app => app.state[`team${app.state.serving}Name`];
const shown = (app, id) => !app.run(`document.getElementById('${id}')`).classList.contains('hidden');
const noticeText = app => (app.run("document.getElementById('appNotice')").classList.contains('is-on')
    ? app.run("document.getElementById('appNoticeText')").textContent : null);
const oldSave = () => JSON.parse(readFileSync(new URL('./v4.32-save.json', import.meta.url), 'utf8'));
const history = app => JSON.parse(app.store['vb-match-history'] || '[]');
const nextSet = app => { app.run('closeSetBreakModal()'); if (app.state.hasRotation) confirmLineups(app); };
const winSet = (app, name) => { const set = app.state.currentSet; while (app.state.currentSet === set && !app.state.matchOver) point(app, name); };
const plain = value => JSON.parse(JSON.stringify(value)); // vm objects have another realm's prototypes

// Everything undo must put back. lastStartingRotation* is a convenience for the next lineup, not match state.
function matchState(app) {
    const { lastStartingRotation1, lastStartingRotation2, ...rest } = plain(app.state);
    return rest;
}

// The same, with team A always on side 1, so states compare across side swaps.
function byTeam(app) {
    const flipped = app.state.team1OriginalId === 'B';
    if (flipped) app.run('swapTeams()');
    const seen = matchState(app);
    if (flipped) app.run('swapTeams()');
    return seen;
}

test('the team that did not serve first last set serves first in the next (FIVB 12.1.2)', () => {
    const app = startMatch();
    const servers = [server(app)];
    // Not always the set's first server: when it is, the last point's serve hides a wrong first serve.
    for (const winner of ['Bravo', 'Alpha', 'Alpha', 'Bravo']) { winSet(app, winner); nextSet(app); servers.push(server(app)); }
    assert.deepEqual(servers, ['Alpha', 'Bravo', 'Alpha', 'Bravo', 'Alpha']);
});

test('first serve still alternates after a manual side swap and an undone set point', () => {
    const app = startMatch();
    point(app, 'Alpha', 3);
    app.run('swapTeams()');
    winSet(app, 'Alpha');
    assert.equal(server(app), 'Bravo');
    undo(app);
    point(app, 'Alpha');
    assert.equal(app.state.currentSet, 2);
    assert.equal(server(app), 'Bravo');
    nextSet(app);
    winSet(app, 'Bravo');
    assert.equal(server(app), 'Alpha');
});

test('undoing a timeout gives it back and leaves the score alone', () => {
    const app = startMatch();
    point(app, 'Alpha');
    app.run('useTimeout(1)');
    undo(app);
    assert.equal(app.state.team1Timeouts, 2);
    assert.equal(app.state.team1Score, 1);
    assert.equal(app.state.currentSetPoints.length, 1);
});

test('undoing a serve change gives the serve back', () => {
    const app = startMatch();
    point(app, 'Alpha');
    const before = matchState(app);
    app.run('performServiceSwitch()');
    assert.equal(server(app), 'Bravo');
    undo(app);
    assert.deepEqual(matchState(app), before);
});

test('every undo names what it took back, points included', () => {
    const app = startMatch();
    point(app, 'Alpha');
    app.run('useTimeout(1)');
    app.run('swapTeams()'); // no undo step of its own, so the next undos reach past it
    undo(app);
    assert.equal(noticeText(app), 'Undone: Alpha timeout');
    undo(app);
    assert.equal(noticeText(app), 'Undone: Alpha point');
});

test('undoing a substitution brings the starter back and frees the pair', () => {
    const app = startMatch();
    point(app, 'Alpha');
    const before = matchState(app);
    app.run("makeSubstitution(1, 1, '7', false)");
    assert.equal(app.state.team1Rotation[0], '7');
    undo(app);
    assert.deepEqual(matchState(app), before);
});

test('a refused action leaves no undo step', () => {
    const app = startMatch();
    point(app, 'Alpha');
    const steps = app.state.pointHistory.length;
    app.run("makeSubstitution(1, 1, '12', true)"); // Alpha is serving: the libero cannot take position 1
    app.state.team2Timeouts = 0;
    app.run('useTimeout(2)');
    assert.equal(app.state.pointHistory.length, steps);
});

test('each undo in a random match restores exactly the state before that action', () => {
    let seed = 7;
    const rand = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
    for (let round = 0; round < 12; round++) {
        const app = startMatch({ settings: { regularSetPoints: 9, finalSetPoints: 9, technicalTimeouts: true, substitutionsPerSet: 6 } });
        const before = [];
        for (let i = 0; i < 160 && !app.state.matchOver; i++) {
            const team = 1 + rand(2), position = 1 + rand(6), action = rand(20);
            const set = app.state.currentSet, steps = app.state.pointHistory.length, seen = byTeam(app);
            if (action < 12) app.run(`addPoint(${team})`);
            else if (action === 12) app.run(`useTimeout(${team})`);
            else if (action === 13) app.run('performServiceSwitch()');
            else if (action === 14) app.run('swapTeams()');
            else if (action < 17) { // the dialog's first bench player who may come on, returning starters first
                const bench = app.state[`team${team}Players`].slice(0, 11).filter(p => !app.state[`team${team}Rotation`].includes(p));
                const legal = bench.find(p => app.run(`substitutionBlockReason(${team}, ${position - 1}, '${p}')`) === null);
                if (legal) app.run(`makeSubstitution(${team}, ${position}, '${legal}', false)`);
            }
            else app.run(`if ([1,5,6].includes(${position}) && state.team${team}LiberoIn === null) makeSubstitution(${team}, ${position}, state.team${team}Libero, true)`);
            const changed = !isDeepStrictEqual({ ...byTeam(app), pointHistory: 0 }, { ...seen, pointHistory: 0 });
            assert.equal(app.state.pointHistory.length - steps, changed ? 1 : 0, `action ${action} on team ${team}`);
            if (changed) before.push(seen);
            if (app.state.currentSet !== set) nextSet(app);
            if (shown(app, 'deciderSwitchModal')) app.run('closeDeciderSwitchModal()');
        }
        while (before.length) {
            undo(app);
            assert.deepEqual(byTeam(app), before.pop(), `round ${round}, step ${before.length}`);
        }
    }
});

test('undoing the set point after new lineups restores the finished set, and replaying ends it again', () => {
    const app = startMatch();
    point(app, 'Bravo', 4);
    point(app, 'Alpha', 24);
    const before = matchState(app);
    point(app, 'Alpha');
    nextSet(app);
    undo(app);
    assert.deepEqual(matchState(app), before);
    point(app, 'Alpha');
    assert.equal(app.state.setHistory.length, 1);
    assert.equal(app.state.setHistory[0].points.length, 29);
});

test('a mis-tapped match point can be undone, and winning again records the match once', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app);
    point(app, 'Alpha', 25);
    assert.equal(app.state.matchOver, true);
    assert.equal(history(app).length, 1);
    undo(app);
    assert.equal(app.state.matchOver, false);
    assert.equal(app.state.matchDurationSec, null);
    assert.equal(app.state.setHistory.length, 1);
    assert.equal(app.run('_currentScreen'), 'scoreboard');
    assert.equal(history(app).length, 0);
    point(app, 'Alpha');
    assert.equal(history(app).length, 1);
    assert.equal(app.state.setHistory.length, 2);
});

test('undo from the set break closes the break and returns to the scoreboard', () => {
    const app = startMatch();
    point(app, 'Alpha', 25);
    assert.ok(shown(app, 'setBreakModal'));
    app.run('undoFromSetBreak()');
    assert.ok(!shown(app, 'setBreakModal'));
    assert.equal(app.run('_currentScreen'), 'scoreboard');
    assert.ok(shown(app, 'scoreboard'));
    assert.equal(app.state.team1Score, 24);
});

test('undoing the point that changed sides in the decider changes them back, and the change is offered again', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app);
    winSet(app, 'Bravo'); nextSet(app);
    const left = app.state.team1Name;
    point(app, 'Alpha', 8);
    app.run('closeDeciderSwitchModal()');
    assert.notEqual(app.state.team1Name, left);
    undo(app);
    assert.equal(app.state.team1Name, left);
    assert.equal(app.state.deciderSideSwitched, false);
    point(app, 'Alpha');
    assert.ok(shown(app, 'deciderSwitchModal'));
});

test('a technical timeout fires once at 8 and never at 9, even after the 8th point is undone', () => {
    const app = startMatch({ settings: { technicalTimeouts: true } });
    const fired = () => app.state.log.filter(e => e.k === 'tto').length;
    point(app, 'Alpha', 8);
    app.run('closeTimeoutModal()');
    undo(app);
    assert.equal(app.state.team1Score, 7);
    assert.equal(fired(), 0);
    point(app, 'Alpha');
    assert.equal(fired(), 1);
    point(app, 'Alpha');
    assert.equal(fired(), 1);
});

test('reloading during a set break asks for lineups instead of showing the wrong players', () => {
    const app = startMatch();
    winSet(app, 'Alpha');
    const reloaded = boot(app.store);
    reloaded.run('restoreSavedMatch()');
    assert.equal(reloaded.run('_currentScreen'), 'rotationSetup');
    assert.deepEqual(plain(reloaded.state.team1Rotation), []);
});

test('the log records each action with its team, set and score, whichever side they are on', () => {
    const app = startMatch();
    point(app, 'Alpha');
    point(app, 'Bravo');
    app.run('swapTeams()');
    app.run(`useTimeout(${sideOf(app, 'Bravo')})`);
    app.run(`makeSubstitution(${sideOf(app, 'Alpha')}, 1, '7', false)`);
    app.run('performServiceSwitch()');
    const log = plain(app.state.log).map(({ at, ...entry }) => entry);
    assert.deepEqual(log, [
        { k: 'lineup', set: 1, t: null, l: 'A', a: 0, b: 0, A: ALPHA.slice(0, 6), B: BRAVO.slice(0, 6) },
        { k: 'pt', set: 1, t: 'A', l: 'A', a: 1, b: 0, sv: 'A' },
        { k: 'pt', set: 1, t: 'B', l: 'A', a: 1, b: 1, sv: 'A' },
        { k: 'to', set: 1, t: 'B', l: 'B', a: 1, b: 1 },
        { k: 'sub', set: 1, t: 'A', l: 'B', a: 1, b: 1, in: '7', out: '1' },
        { k: 'serve', set: 1, t: 'A', l: 'B', a: 1, b: 1 }
    ]);
});

test('the log keeps lineups with their own team, and records the court change in a deciding set', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app);
    winSet(app, 'Bravo'); nextSet(app);
    point(app, 'Alpha', 8);
    app.run('closeDeciderSwitchModal()');
    const lineups = plain(app.state.log).filter(e => e.k === 'lineup');
    assert.deepEqual(lineups.map(e => [e.set, e.l, e.A[0], e.B[0]]), [[1, 'A', '1', '21'], [2, 'B', '1', '21'], [3, 'A', '1', '21']]);
    assert.deepEqual(plain(app.state.log).filter(e => e.k === 'sides').map(e => [e.set, e.a, e.b]), [[3, 8, 0]]);
    point(app, 'Alpha');
    assert.equal(app.state.log.at(-1).l, 'B', 'the teams have changed courts');
});

test('a set-winning point is logged in the set it won, for the team that won it', () => {
    const app = startMatch();
    point(app, 'Alpha', 25);
    const last = app.state.log.at(-1);
    assert.deepEqual([last.k, last.set, last.t, last.a, last.b], ['pt', 1, 'A', 25, 0]);
});

test('libero replacements are logged as such, including the automatic exit, and never as substitutions', () => {
    const app = startMatch();
    app.run("makeSubstitution(1, 5, '12', true)"); // position 5 reaches the front row on the next side-out
    point(app, 'Bravo');
    point(app, 'Alpha');
    const moves = plain(app.state.log).filter(e => e.k === 'lib' || e.k === 'sub').map(e => [e.k, e.in, e.out]);
    assert.deepEqual(moves, [['lib', '12', '5'], ['lib', '5', '12']]);
    const kinds = app.state.log.map(e => e.k);
    assert.ok(kinds.lastIndexOf('pt') < kinds.lastIndexOf('lib'), 'the exit follows the rally that caused it');
    app.run("makeSubstitution(1, 6, '12', true)");
    app.run("makeSubstitution(1, 6, state.team1Subs[5].original, false)"); // "Return original player"
    assert.equal(app.state.log.at(-1).k, 'lib');
    assert.equal(app.run('subEntriesUsed(1)'), 0);
});

test('a match saved by v4.32 loads, and undo works back across its set break', () => {
    const app = boot({ 'vb-match-state': JSON.stringify(oldSave()) });
    app.run('restoreSavedMatch()');
    assert.equal(app.state.partial, true);
    assert.equal(app.state.currentSet, 2);
    undo(app);
    assert.equal(app.state.team1Timeouts, 1, 'a timeout taken on v4.32 has no undo step, so it stays taken');
    undo(app); undo(app);
    assert.equal(app.state.currentSet, 1);
    assert.equal(app.state.team1Name, 'Alpha');
    assert.deepEqual([app.state.team1Score, app.state.team2Score], [4, 1]);
    assert.equal(app.state.setHistory.length, 0);
    assert.equal(app.state.currentSetPoints.length, 5);
    assert.deepEqual(plain(app.state.log), []);
});

test('a match saved by v4.32 during a set break asks for lineups; one with lineups confirmed does not', () => {
    const open = change => {
        const save = oldSave(), st = save.state;
        // Back to 0-0 in set 2, just after its lineups were confirmed.
        Object.assign(st, { team1Score: 0, team2Score: 0, currentSetPoints: [], pointHistory: st.pointHistory.filter(s => s.currentSet === 1) });
        for (const n of [1, 2]) st[`team${n}Rotation`] = st[`lastStartingRotation${n}`];
        change(st);
        const app = boot({ 'vb-match-state': JSON.stringify(save) });
        app.run('restoreSavedMatch()');
        return app.run('_currentScreen');
    };
    assert.equal(open(() => {}), 'scoreboard');
    // v4.32 changed the names' sides at the break but left each lineup where it was.
    assert.equal(open(st => { [st.team1Rotation, st.team2Rotation] = [st.team2Rotation, st.team1Rotation]; }), 'rotationSetup');
});

test('matches saved by much older versions still load and undo to the start', () => {
    for (const version of [2, 3]) {
        const save = oldSave(), st = save.state;
        save._schema = version;
        for (const step of [st, ...st.pointHistory]) for (const key of ['team1SubPairs', 'team2SubPairs', 'currentSetStartedAt']) delete step[key];
        if (version === 2) { delete st.rules; delete st.techTimeoutsFired; }
        const app = boot({ 'vb-match-state': JSON.stringify(save) });
        assert.equal(app.run('restoreSavedMatch()'), true);
        assert.equal(app.run('getRules().substitutionsPerSet'), null, 'played without a limit');
        if (version === 2) assert.equal(app.run('state.rules.regularSetPoints'), 25);
        while (app.state.pointHistory.length) undo(app);
        assert.deepEqual([app.state.currentSet, app.state.team1Score, app.state.team2Score, app.state.team1Name], [1, 0, 0, 'Alpha']);
        assert.deepEqual(plain(app.state.team1SubPairs), []);
    }
});

test('a match finished on v4.32, undone and won again is in the history once', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    // What v4.33 finds after v4.32 ended the match: no startedAt in the entry, and an empty log.
    app.store['vb-match-history'] = JSON.stringify(history(app).map(({ startedAt, ...entry }) => entry));
    app.state.log = [];
    app.state.pointHistory.forEach(step => { step.nLog = 0; });
    undo(app);
    assert.equal(history(app).length, 0);
    point(app, 'Alpha');
    assert.equal(history(app).length, 1);
});

test('a long match with many replacements stays far below the browser storage limit', () => {
    const app = startMatch();
    let replacements = 0, points = 0;
    for (const winner of ['Alpha', 'Bravo', 'Alpha', 'Bravo', 'Alpha']) {
        const loser = winner === 'Alpha' ? 'Bravo' : 'Alpha';
        const set = app.state.currentSet;
        for (let i = 0; app.state.currentSet === set && !app.state.matchOver; i++) {
            const side = sideOf(app, winner);
            if (app.state[`team${side}LiberoIn`] === null) {
                app.run(`makeSubstitution(${side}, 6, state.team${side}Libero, true)`);
                replacements++;
            }
            point(app, i < 46 && i % 2 ? loser : winner); points++;
        }
        if (!app.state.matchOver) nextSet(app);
    }
    assert.ok(points > 220 && replacements > 40, `${points} points, ${replacements} replacements`);
    const size = app.store['vb-match-state'].length;
    assert.ok(size < 300_000, `saved ${size} characters`);
});

test('a failed save warns the referee once', () => {
    const app = startMatch();
    app.window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    app.run('var notices = []; showNotice = text => notices.push(text);');
    point(app, 'Alpha', 3);
    assert.equal(app.run('notices.length'), 1);
});

test('an undo never hides the warning that the match is not being saved', () => {
    const app = startMatch();
    point(app, 'Alpha');
    app.run('useTimeout(1)');
    app.window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    undo(app); // the first save to fail
    assert.match(noticeText(app), /can’t be saved/);
    undo(app);
    assert.match(noticeText(app), /can’t be saved/);
});

test('a match without player lists shows no courts and goes straight from the set break to the scoreboard', () => {
    const app = startMatch({ rotation: false });
    assert.ok(!shown(app, 'rotation1') && !shown(app, 'rotation2'));
    winSet(app, 'Alpha');
    app.run('closeSetBreakModal()');
    assert.equal(app.run('_currentScreen'), 'scoreboard');
    assert.ok(!shown(app, 'rotation1') && !shown(app, 'rotation2'));
    undo(app);
    assert.deepEqual([app.state.currentSet, app.state.team1Score], [1, 24]);
});

test('a court tile still says who was replaced after the libero has covered it', () => {
    const app = startMatch();
    const badge = () => app.state.team1Subs[5]?.original;
    app.run("makeSubstitution(1, 6, '7', false)");
    app.run("makeSubstitution(1, 6, '12', true)");
    assert.equal(badge(), '7');
    app.run("makeSubstitution(1, 6, '7', false)");
    assert.equal(badge(), '6', '7 is still on for 6');
    app.run("makeSubstitution(1, 6, '6', false)");
    assert.equal(badge(), undefined, 'the starter is back');
    // The same when the libero is forced off by the rotation instead.
    app.run("makeSubstitution(1, 5, '8', false)");
    app.run("makeSubstitution(1, 5, '12', true)");
    point(app, 'Bravo'); point(app, 'Alpha');
    assert.equal(app.state.team1Rotation[3], '8');
    assert.equal(app.state.team1Subs[3]?.original, '5');
});

test('the lineup screen opens without the previous error', () => {
    const app = startMatch();
    const open = () => { app.run('resetToSetup()'); app.state.hasRotation = true; app.run('showRotationSetup()'); };
    open();
    app.run('confirmRotationSetup()'); // nothing assigned yet
    assert.ok(shown(app, 'rotationSetupError'));
    open();
    assert.ok(!shown(app, 'rotationSetupError'));
});

test('the libero may be the captain (FIVB 2025-2028, chapter 5)', () => {
    assert.deepEqual(plain(boot().run(`validateSetup('Alpha', 'Bravo', ${JSON.stringify(ALPHA)}, [], '12', null, '12', null)`)), []);
});

test('starting a match with only a team name keeps the players saved for that team', () => {
    const app = boot();
    const fill = (side, name, players) => {
        const values = { Name: name, Players: players, Color: '#2979ff' };
        for (const [field, value] of Object.entries(values)) app.run(`document.getElementById('team${side}${field}')`).value = value;
    };
    const saved = () => plain(app.run('loadSavedTeams()')).map(t => [t.name, t.players.length]).sort();
    fill(1, 'Falcons', ALPHA.join(', ')); fill(2, 'Rockets', '');
    app.run('autoSaveTeams()');
    assert.deepEqual(saved(), [['Falcons', 12], ['Rockets', 0]]);
    fill(1, 'falcons', '');
    app.run('autoSaveTeams()');
    assert.deepEqual(saved(), [['Falcons', 12], ['Rockets', 0]]);
    app.run("document.getElementById('team1Captain')").value = '3';
    app.run('autoSaveTeams()');
    assert.deepEqual(saved(), [['Falcons', 12], ['Rockets', 0]], 'nor does typing only a captain');
    fill(1, 'Falcons', ALPHA.slice(0, 7).join(', '));
    app.run('autoSaveTeams()');
    assert.deepEqual(saved(), [['Falcons', 7], ['Rockets', 0]], 'a new player list replaces the old one');
});

test('share links bring back what was shared and refuse anything else', () => {
    const app = boot();
    const link = (type, item, v = 1) => app.run(`b64urlEncode(${JSON.stringify(JSON.stringify({ v, t: type, d: item }))})`);
    const load = payload => plain(app.run(`importShare(${JSON.stringify(payload)})`));
    const team = { name: 'Falcons ⚡', players: ALPHA, captain: '3', libero: '12', color: '#112233' };
    assert.deepEqual(load(link('team', team)).item, team);
    assert.equal(load(link('team', { ...team, color: 'red;background:url(//x)' })).status, 'invalid');
    assert.equal(load(link('team', { ...team, players: ['<b>', ...ALPHA] })).status, 'invalid');
    assert.equal(load(link('team', team, 2)).status, 'invalid');
    assert.equal(load(link('rules', { name: 'X', matchType: 4, rules: {} })).status, 'invalid');
    assert.equal(load('A'.repeat(5000)).status, 'invalid');
    const rules = load(link('rules', { name: 'Juniors', matchType: 5, rules: { regularSetPoints: 900, timeoutsPerSet: 'x' } })).item.rules;
    assert.deepEqual([rules.regularSetPoints, rules.timeoutsPerSet], [50, 2], 'out of range is clamped, nonsense is the default');
});

test('stored settings outside their limits are brought back inside', () => {
    const app = boot({ 'vb-settings': JSON.stringify({ regularSetPoints: 0, finalSetPoints: 99, substitutionsPerSet: null, timeoutsPerSet: 'x', matchType: 4 }) });
    app.run('loadSettings()');
    const s = app.run('settings');
    assert.deepEqual([s.regularSetPoints, s.finalSetPoints, s.substitutionsPerSet, s.timeoutsPerSet, s.matchType], [5, 50, null, 2, 3]);
});

test('match statistics are right for a set worked out by hand', () => {
    const app = boot();
    let a = 0, b = 0; // side 1 leads 1-0, falls behind 1-4, then wins 6-4
    const points = [1, 2, 2, 2, 2, 1, 1, 1, 1, 1].map(team => ({ team, team1Score: team === 1 ? ++a : a, team2Score: team === 2 ? ++b : b }));
    const stat = name => plain(app.run(`${name}(${JSON.stringify([{ set: 1, winner: 1, team1Score: 6, team2Score: 4, points }])})`));
    assert.deepEqual(stat('biggestComeback'), { deficit: 3, set: 1, winner: 1 });
    assert.deepEqual(stat('longestRun'), { len: 5, team: 1, set: 1 });
    assert.deepEqual(stat('largestLead'), { lead: 3, team: 2, set: 1 });
    assert.equal(stat('leadChanges').total, 2);
});

// ── sw.js ──
function bootWorker({ network, cached = {} }) {
    const on = {}, added = [];
    const cache = { addAll: async list => { added.push(...list); }, put: async () => {} };
    vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), vm.createContext({
        self: { addEventListener: (type, fn) => { on[type] = fn; }, skipWaiting() {}, location: { origin: 'https://x' } },
        caches: { open: async () => cache, keys: async () => [], match: async req => cached[req.url ?? req] },
        fetch: network, URL,
        Request: class { constructor(url, init) { Object.assign(this, { url }, init); } },
        setTimeout: fn => setTimeout(fn, 20) // the real wait is seconds
    }));
    const navigate = url => new Promise((resolve, reject) => on.fetch({
        request: { method: 'GET', mode: 'navigate', url, headers: { get: () => 'text/html' } },
        respondWith: answer => Promise.resolve(answer).then(resolve, reject)
    }));
    return { on, added, navigate };
}

test('a new offline copy is checked against the server, never filled from the browser cache', async () => {
    const worker = bootWorker({});
    await new Promise(resolve => worker.on.install({ waitUntil: work => work.then(resolve) }));
    assert.ok(worker.added.length > 5);
    assert.ok(worker.added.every(req => req.cache === 'no-cache'));
});

test('a page opens from the offline copy when the network hangs or fails, and waits when there is no copy', { timeout: 5000 }, async () => {
    const cached = { 'https://x/': 'saved page', './index.html': 'saved app' };
    const never = () => new Promise(() => {});
    const fresh = { ok: false, page: 'fresh' };
    assert.equal(await bootWorker({ network: never, cached }).navigate('https://x/'), 'saved page');
    assert.equal(await bootWorker({ network: async () => fresh, cached }).navigate('https://x/'), fresh);
    const slow = () => new Promise(resolve => setTimeout(resolve, 60, fresh));
    assert.equal(await bootWorker({ network: slow, cached }).navigate('https://x/guide.html'), fresh, 'a guide never opened before');
    const offline = async () => { throw new Error('offline'); };
    assert.equal(await bootWorker({ network: offline, cached }).navigate('https://x/guide.html'), 'saved app');
});

test('rule numbers shown to the referee match the FIVB 2025-2028 rulebook', () => {
    const app = startMatch({ settings: { substitutionsPerSet: 1 } });
    app.run("makeSubstitution(1, 1, '7', false)");
    assert.match(app.run('subCapBlockReason(1)'), /FIVB 15\.1\)/);
    assert.match(app.run("substitutionBlockReason(1, 0, '8')"), /FIVB 15\.6\.2\)/); // a substitute's exit
    assert.match(app.run("substitutionBlockReason(1, 1, '1')"), /FIVB 15\.6\.1\)/); // a starter's return
    assert.doesNotMatch(SOURCE, /15\.6\.3|19\.3\.2\.5/);
});
