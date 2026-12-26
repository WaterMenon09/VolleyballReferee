// Scoring-core tests. Run: node --test tests/*.test.mjs
// Loads the real app.js into node:vm with a stub DOM: no dependencies, nothing to install.
// This checks state, not rendering. Screens still need a browser over HTTP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import vm from 'node:vm';
import { play, undo as undoRules, canUndo } from './rules.mjs';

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
        scrollTo() {},
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        getComputedStyle: () => ({ getPropertyValue: () => '#112233' }),
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        requestAnimationFrame() {},
        CSS: { supports: () => false },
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
function startMatch({ sets = 5, settings = {}, rotation = true, store, alpha } = {}) {
    const app = boot(store);
    Object.assign(app.run('settings'), settings);
    Object.assign(app.state, {
        team1Name: 'Alpha', team2Name: 'Bravo',
        team1Players: [...ALPHA], team2Players: [...BRAVO],
        team1Libero: '12', team2Libero: '32',
        matchType: sets, setsToWin: Math.ceil(sets / 2), hasRotation: rotation
    });
    if (rotation) confirmLineups(app, false, alpha);
    else app.run('beginMatch()');
    return app;
}

// `alpha`: { position: jersey } to enter for Alpha instead of the usual six.
function confirmLineups(app, isNewSet = true, alpha = {}) {
    const setup = app.run('rotationSetupState');
    setup.isNewSet = isNewSet;
    for (const side of [1, 2]) {
        const six = app.state[`team${side}Players`].slice(0, 6);
        six.forEach((p, i) => { setup[`team${side}Rotation`][i + 1] = p; });
    }
    Object.assign(setup[`team${sideOf(app, 'Alpha')}Rotation`], alpha);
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
const firstServe = (app, name) => app.run(`chooseFirstServe(${sideOf(app, name)})`);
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

test('the app asks who serves first in set 1 and in the deciding set, and only there (FIVB 7.1)', () => {
    for (const rotation of [true, false]) {
        const app = startMatch({ sets: 3, rotation });
        assert.ok(shown(app, 'firstServeModal'), 'set 1');
        firstServe(app, 'Bravo');
        assert.ok(!shown(app, 'firstServeModal'));
        assert.equal(server(app), 'Bravo');
        point(app, 'Bravo');
        if (rotation) assert.deepEqual(plain(app.state.team2Rotation), BRAVO.slice(0, 6), 'the serving team does not rotate on its first point');
        winSet(app, 'Alpha'); nextSet(app);
        assert.ok(!shown(app, 'firstServeModal'), 'set 2 alternates, so there is nothing to ask');
        assert.equal(server(app), 'Alpha');
        winSet(app, 'Bravo');
        assert.ok(!shown(app, 'firstServeModal'), 'not during the set break');
        nextSet(app);
        assert.ok(shown(app, 'firstServeModal'), 'deciding set');
        firstServe(app, 'Alpha');
        assert.equal(server(app), 'Alpha');
        assert.deepEqual(plain(app.state.log.filter(e => e.k === 'first').map(e => [e.set, app.run('eventText')(e)])),
            [[1, 'First serve: Bravo'], [3, 'First serve: Alpha']]);
        app.run('swapTeams()'); // the toss decides sides too
        assert.equal(server(app), 'Alpha');
        assert.ok(!shown(app, 'firstServeModal'));
    }
});

test('the first serve is asked again after a reload without an answer, and never once the set is under way', () => {
    const reload = app => { const next = boot(app.store); next.run('restoreSavedMatch()'); return next; };
    let app = reload(startMatch({ sets: 3 }));
    assert.ok(shown(app, 'firstServeModal'));
    firstServe(app, 'Bravo');
    app = reload(app);
    assert.ok(!shown(app, 'firstServeModal'));
    assert.equal(server(app), 'Bravo');

    point(app, 'Alpha');
    undo(app);
    assert.ok(!shown(app, 'firstServeModal'), 'undone back to 0-0, the answer still stands');
    assert.equal(server(app), 'Bravo');

    point(app, 'Alpha');
    app.state.log = []; // a match begun before v4.33 has points that are not in the log
    app.run('saveState()');
    assert.ok(!shown(reload(app), 'firstServeModal'));
});

test('undoing out of the deciding set and coming back asks for its first serve again', () => {
    const app = startMatch({ sets: 3 });
    firstServe(app, 'Alpha');
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Bravo'); nextSet(app);
    firstServe(app, 'Bravo');
    undo(app);
    assert.equal(app.state.currentSet, 2);
    assert.ok(!shown(app, 'firstServeModal'));
    point(app, 'Bravo'); nextSet(app);
    assert.equal(app.state.currentSet, 3);
    assert.ok(shown(app, 'firstServeModal'));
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
    let exceptional = 0, early = 0;
    for (let round = 0; round < 21; round++) { // from 12 on it is ended early after a while
        const app = startMatch({ settings: { regularSetPoints: 9, finalSetPoints: 9, technicalTimeouts: true, substitutionsPerSet: 2 } });
        const before = [];
        for (let i = 0; i < (round < 12 ? 160 : round * 5) && !app.state.matchOver; i++) {
            const team = 1 + rand(2), position = 1 + rand(6), action = rand(24);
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
            else if (action < 20) app.run(`if ([1,5,6].includes(${position}) && state.team${team}LiberoIn === null) makeSubstitution(${team}, ${position}, state.team${team}Libero, true)`);
            else if (action === 20) app.run(`giveCard(${team}, { who: state.team${team}Players[${rand(12)}] }, '${'WPED'[rand(4)]}')`);
            else if (action === 21) app.run(`giveDelay(${team})`);
            else {
                const [player] = app.run(`exceptionalSubs(${team}, ${position - 1})`);
                if (player) { exceptional++; app.run(`makeSubstitution(${team}, ${position}, '${player}', false, true)`); }
            }
            const changed = !isDeepStrictEqual({ ...byTeam(app), pointHistory: 0 }, { ...seen, pointHistory: 0 });
            assert.equal(app.state.pointHistory.length - steps, changed ? 1 : 0, `action ${action} on team ${team}`);
            if (changed) before.push(seen);
            if (app.state.currentSet !== set) nextSet(app);
            if (shown(app, 'deciderSwitchModal')) app.run('closeDeciderSwitchModal()');
        }
        if (!app.state.matchOver) {
            before.push(byTeam(app));
            app.run(`endEarly('${['incomplete', 'default', 'abandoned'][round % 3]}', ${round % 3 === 2 ? null : 1 + rand(2)}, '')`);
            assert.equal(app.state.matchOver, true);
            early++;
        }
        while (before.length) {
            undo(app);
            assert.deepEqual(byTeam(app), before.pop(), `round ${round}, step ${before.length}`);
        }
    }
    assert.ok(exceptional > 5, `${exceptional} exceptional substitutions`);
    assert.ok(early > 7, `${early} matches ended early`);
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

test('every new screen opens at its top, and an undo leaves the page where it is', () => {
    const app = boot();
    app.run('var jumps = 0; window.scrollTo = () => { jumps++; }');
    const jumps = () => { const n = app.run('jumps'); app.run('jumps = 0'); return n; };
    app.run("delete document.body.dataset.screen; showScreen('home')");
    assert.equal(jumps(), 0, 'the browser puts a reloaded page back where it was');
    for (const screen of ['setup', 'rotationSetup', 'scoreboard']) {
        app.run(`showScreen('${screen}')`);
        assert.equal(jumps(), 1, screen);
    }
    app.run("showScreen('scoreboard')"); // what an undo does
    assert.equal(jumps(), 0);
});

test('a lineup error goes away when the lineup changes or the screen opens again', () => {
    const app = startMatch();
    const open = () => { app.run('resetToSetup()'); app.state.hasRotation = true; app.run('showRotationSetup()'); };
    open();
    app.run('confirmRotationSetup()'); // nothing assigned yet
    assert.ok(shown(app, 'rotationSetupError'));
    open();
    assert.ok(!shown(app, 'rotationSetupError'));

    app.run('confirmRotationSetup()');
    assert.ok(shown(app, 'rotationSetupError'));
    app.run("handlePositionClick({ target: { dataset: { team: '1', pos: '1' } } })");
    assert.ok(!shown(app, 'rotationSetupError'), 'the error is about the lineup as it was, so any change takes it away');
});

// Corrects Alpha's lineup of this set the way the screen does. `alpha`: { position: jersey }.
function fixLineup(app, alpha) {
    app.run('openLineupFix()');
    Object.assign(app.run('rotationSetupState')[`team${sideOf(app, 'Alpha')}Rotation`], alpha);
    app.run('confirmRotationSetup()');
}
const timeless = app => JSON.parse(JSON.stringify(matchState(app), (k, v) => (/^(at|\w*startedAt|endedAt)$/i.test(k) ? undefined : v)));

test('a lineup corrected late leaves the same match as one entered right, at every undo step', () => {
    // Set 2, so the teams have changed sides. `starter` begins at position 4, where 4 belongs. Both teams
    // use the same numbers, and set 1 has its own replacements of 4 and 7: neither may change.
    const play = starter => {
        const app = startMatch();
        app.state.team2Players = [...ALPHA];
        app.state.team2Libero = '12';
        const move = (from, to, libero = false, team = 'Alpha') => {
            const side = sideOf(app, team);
            app.run(`makeSubstitution(${side}, ${app.state[`team${side}Rotation`].indexOf(from) + 1}, '${to}', ${libero})`);
        };
        const rally = names => names.forEach(name => point(app, name));
        move('4', '8');
        move('1', '7');
        move('2', '7', false, 'Bravo');
        winSet(app, 'Alpha');
        app.run('closeSetBreakModal()');
        confirmLineups(app, true, { 4: starter });
        move('2', '7', false, 'Bravo');
        rally(['Alpha', 'Bravo', 'Alpha']);
        move(starter, '9');
        app.run(`useTimeout(${sideOf(app, 'Alpha')})`);
        rally(['Bravo', 'Alpha', 'Bravo']);
        move('9', '12', true); // the libero covers the substitute
        app.run('swapTeams()');
        rally(['Alpha', 'Bravo', 'Bravo']);
        move('12', '9');
        move('9', starter);
        rally(['Alpha']);
        return app;
    };
    const right = play('4'), wrong = play('7');
    assert.equal(right.state.log.filter(e => ['sub', 'lib'].includes(e.k)).length, 8, 'the script plays every move');
    fixLineup(wrong, { 4: '4' });
    assert.deepEqual(plain(wrong.state.lastStartingRotation1), plain(right.state.lastStartingRotation1));
    while (right.state.pointHistory.length) {
        assert.deepEqual(timeless(wrong), timeless(right));
        undo(right);
        undo(wrong);
    }
    assert.deepEqual(timeless(wrong), timeless(right));
});

test('two players entered in each other’s place can be exchanged, before or after the first point', () => {
    for (const points of [0, 3]) {
        const [right, wrong] = [{}, { 4: '5', 5: '4' }].map(alpha => {
            const app = startMatch({ alpha });
            for (let i = 0; i < points; i++) point(app, i % 2 ? 'Alpha' : 'Bravo');
            return app;
        });
        fixLineup(wrong, { 4: '4', 5: '5' });
        assert.deepEqual(timeless(wrong), timeless(right));
    }
});

test('a lineup correction that contradicts a recorded replacement is refused and changes nothing', () => {
    const app = startMatch();
    app.run("makeSubstitution(1, 2, '9', false)"); // 9 for 2
    point(app, 'Alpha');
    const before = matchState(app);
    for (const alpha of [{ 4: '9' }, { 2: '3', 3: '2' }]) { // 9 came on, so did not start; 2 left from position 2
        fixLineup(app, alpha);
        assert.deepEqual(matchState(app), before);
        assert.ok(shown(app, 'rotationSetupError'));
        app.run('returnToSetupFromRotation()');
    }
    assert.ok(!shown(app, 'returnToSetupModal'), 'Cancel does not offer to abandon the match');
    app.run('openLineupFix()');
    assert.ok(!shown(app, 'rotationSetupError'), 'the next lineup screen starts without this error');
});

test('a starter who was sent off before the lineup was corrected can still be entered, and must then be replaced', () => {
    const app = startMatch({ alpha: { 4: '7' } });
    card(app, 'Alpha', '4', 'E'); // on the bench, as far as the app knows
    assert.ok(!shown(app, 'subModal'));
    app.run('openLineupFix()');
    assert.equal(app.run("lineupBlockReason(1, '4')"), null);
    app.run('closeLineupFix()');
    fixLineup(app, { 4: '4' });
    assert.ok(shown(app, 'subModal'));
});

test('leaving a lineup correction, by Cancel or by a reload, keeps the match and the next lineup screen as they were', () => {
    const app = startMatch();
    point(app, 'Bravo', 2);
    const before = matchState(app);
    app.run('openLineupFix()');
    app.run('rotationSetupState').team1Rotation[4] = '7';
    app.run('saveState()');
    const reloaded = boot(app.store);
    reloaded.run('restoreSavedMatch()');
    assert.equal(reloaded.run('_currentScreen'), 'scoreboard');
    assert.deepEqual(matchState(reloaded), before);
    app.run('returnToSetupFromRotation()');
    assert.deepEqual(matchState(app), before);
    assert.ok(shown(app, 'scoreboard'));
    winSet(app, 'Alpha');
    nextSet(app);
    assert.deepEqual(plain(app.state.log.filter(e => e.k === 'lineup').map(e => e.set)), [1, 2]);
});

test('correcting a lineup is offered only when the set has one in the log', () => {
    const app = startMatch();
    app.run('showSubModal(1, 4)');
    assert.ok(shown(app, 'subFixLineup'));
    const old = boot({ 'vb-match-state': JSON.stringify(oldSave()) });
    old.run('showSubModal(1, 4)');
    assert.ok(!shown(old, 'subFixLineup'));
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

// ── Cards, delays and exceptional substitutions (v4.34) ──
const score = app => [app.state[`team${sideOf(app, 'Alpha')}Score`], app.state[`team${sideOf(app, 'Bravo')}Score`]];
const card = (app, name, who, c) => app.run(`giveCard(${sideOf(app, name)}, ${JSON.stringify(typeof who === 'string' ? { who } : who)}, '${c}')`);
const out = (app, name, player) => app.run(`outReason(${sideOf(app, name)}, '${player}')`);
const kinds = app => plain(app.state.log).map(e => e.k);

test('a red card on the serving team gives the other team the point, the serve and a rotation, in one undo', () => {
    const app = startMatch();
    point(app, 'Alpha');
    const before = matchState(app);
    card(app, 'Alpha', '3', 'P');
    assert.deepEqual(score(app), [1, 1]);
    assert.equal(server(app), 'Bravo');
    assert.equal(app.state.team2Rotation[0], '22', 'Bravo rotated');
    const [given, won] = plain(app.state.log).slice(-2);
    assert.deepEqual([given.k, given.t, given.who, given.c, given.a, given.b], ['card', 'A', '3', 'P', 1, 0], 'the score before the point');
    assert.deepEqual([won.k, won.t, won.pen], ['pt', 'B', 1]);
    undo(app);
    assert.deepEqual(matchState(app), before);
    assert.equal(noticeText(app), 'Undone: Alpha card');
});

test('a red card on the receiving team gives the serving team a point and no rotation', () => {
    const app = startMatch();
    card(app, 'Bravo', { staff: 'C' }, 'P');
    assert.deepEqual(score(app), [1, 0]);
    assert.equal(server(app), 'Alpha');
    assert.equal(app.state.team1Rotation[0], '1');
    assert.equal(app.state.log.at(-2).staff, 'C');
});

test('a red card can win the set', () => {
    const app = startMatch();
    point(app, 'Alpha', 24);
    card(app, 'Bravo', '21', 'P');
    assert.equal(app.state.currentSet, 2);
    assert.ok(shown(app, 'setBreakModal'));
    undo(app);
    assert.deepEqual([app.state.currentSet, ...score(app)], [1, 24, 0]);
});

test('the first delay of the match is a warning, every later one a point for the opponent (FIVB 16.2)', () => {
    const app = startMatch();
    const delay = name => app.run(`giveDelay(${sideOf(app, name)})`);
    delay('Alpha');
    assert.deepEqual(score(app), [0, 0]);
    undo(app); delay('Alpha');
    assert.equal(app.state.log.at(-1).c, 'W', 'the undone warning does not count');
    delay('Alpha');
    assert.deepEqual(score(app), [0, 1]);
    delay('Bravo');
    assert.deepEqual(score(app), [0, 1], 'each team has its own warning');
    winSet(app, 'Bravo'); nextSet(app);
    delay('Alpha');
    assert.deepEqual(score(app), [0, 1], 'the warning still counts in the next set');
    undo(app);
    assert.equal(noticeText(app), 'Undone: Alpha delay sanction');
});

test('the next card grows with the person, and one yellow card warns the whole team (FIVB 21.1, 21.4.2)', () => {
    const app = startMatch();
    const next = (name, who) => app.run(`nextCard(${sideOf(app, name)}, ${JSON.stringify(who)})`);
    assert.equal(next('Alpha', { who: '3' }), 'W');
    card(app, 'Alpha', '3', 'W');
    assert.equal(next('Alpha', { who: '3' }), 'P');
    assert.equal(next('Alpha', { who: '4' }), 'P');
    assert.equal(next('Bravo', { who: '3' }), 'W');
    card(app, 'Alpha', { staff: 'C' }, 'P');
    assert.equal(next('Alpha', { staff: 'C' }), 'E');
    assert.equal(next('Alpha', { who: 'C' }), 'P', 'a player wearing C is not the coach');
    assert.equal(next('Alpha', { staff: 'T' }), 'P');
    card(app, 'Alpha', '3', 'E');
    assert.equal(next('Alpha', { who: '3' }), 'D');
    card(app, 'Alpha', '3', 'D');
    assert.equal(next('Alpha', { who: '3' }), null);
});

test('an expelled player is out for the set and a disqualified player for the match', () => {
    const app = startMatch();
    card(app, 'Alpha', '7', 'E');
    card(app, 'Alpha', '8', 'D');
    assert.match(out(app, 'Alpha', '7'), /expelled/);
    assert.equal(out(app, 'Bravo', '7'), null);
    const lineup = () => plain(app.state.team1Rotation);
    app.run("makeSubstitution(1, 1, '7', false)"); app.run("makeSubstitution(1, 1, '8', false)");
    assert.deepEqual(lineup(), ALPHA.slice(0, 6));
    winSet(app, 'Alpha'); nextSet(app);
    assert.equal(out(app, 'Alpha', '7'), null);
    assert.match(out(app, 'Alpha', '8'), /disqualified/);
    undo(app);
    assert.match(out(app, 'Alpha', '7'), /expelled/, 'back in the set of the expulsion');
});

test('sending off a player on court opens the substitution dialog for them', () => {
    const app = startMatch();
    card(app, 'Bravo', '29', 'E');
    assert.ok(!shown(app, 'subModal'), 'on the bench');
    card(app, 'Bravo', '23', 'E');
    assert.ok(shown(app, 'subModal'));
    assert.deepEqual(plain(app.run('[currentSubTeam, currentSubPosition]')), [2, 3]);
    app.run("makeSubstitution(2, 3, '32', true)");
    assert.equal(app.state.team2Rotation[2], '23', 'the libero cannot replace a player who must be substituted');
    app.run("makeSubstitution(2, 3, '27', false)");
    app.run("makeSubstitution(2, 3, '23', false)");
    assert.equal(app.state.team2Rotation[2], '27', 'the expelled starter cannot return');
});

test('a player sent off while the libero covers them must be replaced when the libero leaves', () => {
    const app = startMatch();
    app.run("makeSubstitution(1, 5, '12', true)");
    card(app, 'Alpha', '5', 'D');
    assert.ok(!shown(app, 'subModal'));
    point(app, 'Bravo'); point(app, 'Alpha'); // the libero reaches the front row
    assert.equal(app.state.team1Rotation[3], '5');
    assert.ok(shown(app, 'subModal'));
});

test('a sent-off player who is still on court brings the dialog back after each point, but not after the last one', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app);
    point(app, 'Alpha', 23);
    card(app, 'Bravo', '23', 'E');
    app.run('closeSubModal()');
    app.state.rules.substitutionsPerSet = 0; // only an exceptional substitution is left
    point(app, 'Alpha');
    assert.ok(shown(app, 'subModal'));
    app.run('closeSubModal()');
    point(app, 'Alpha');
    assert.equal(app.state.matchOver, true);
    assert.ok(!shown(app, 'subModal'));
});

test('an exceptional substitution is offered only when no legal one is left (FIVB 15.7)', () => {
    const app = startMatch({ settings: { substitutionsPerSet: 1 } });
    const offered = index => plain(app.run(`exceptionalSubs(1, ${index})`));
    assert.deepEqual(offered(0), []);
    app.run("makeSubstitution(1, 1, '7', false, true)");
    assert.equal(app.state.team1Rotation[0], '1', 'refused while a legal one exists');
    app.run("makeSubstitution(1, 2, '7', false)");
    app.run("makeSubstitution(1, 5, '12', true)");
    assert.deepEqual(offered(0), ['2', '8', '9', '10', '11'], 'not the libero, nor the player the libero covers');
    assert.deepEqual(offered(4), [], 'the libero is not substituted');
    card(app, 'Alpha', '8', 'E');
    assert.deepEqual(offered(0), ['2', '9', '10', '11']);
});

test('an exceptional substitution is free, final for the player who leaves, and undone in one step', () => {
    const app = startMatch({ settings: { substitutionsPerSet: 1 } });
    app.run("makeSubstitution(1, 1, '7', false)");
    const before = matchState(app);
    app.run("makeSubstitution(1, 1, '8', false, true)"); // 7 is injured, and the limit stops 1 from returning
    assert.equal(app.state.team1Rotation[0], '8');
    assert.equal(app.run('subEntriesUsed(1)'), 1);
    assert.equal(app.state.log.at(-1).ex, 1);
    assert.equal(app.state.team1Subs[0], undefined, 'nobody is waiting to return here');
    assert.match(out(app, 'Alpha', '7'), /15\.7/);
    undo(app);
    assert.deepEqual(matchState(app), before);
    app.run("makeSubstitution(1, 1, '8', false, true)");
    winSet(app, 'Alpha'); nextSet(app);
    assert.match(out(app, 'Alpha', '7'), /15\.7/, 'also in the next set');
});

test('no player is ever on court twice', () => {
    const app = startMatch();
    const sub = (position, player, exceptional) => app.run(`makeSubstitution(1, ${position}, '${player}', false, ${!!exceptional})`);
    sub(1, '7');
    sub(2, '8'); sub(2, '2');       // 2 has left and returned: nobody may legally replace them now
    sub(2, '1', true);              // so 1, waiting to return for 7, comes on for the injured 2
    assert.equal(app.state.team1Rotation[1], '1');
    sub(1, '1');
    app.run("makeSubstitution(1, 5, '12', true)");
    sub(6, '5');                    // 5 is only off court because the libero covers them
    assert.deepEqual(plain(app.state.team1Rotation), ['7', '1', '3', '4', '12', '6']);
});

test('a player the libero covers elsewhere cannot return for the substitute they left behind', () => {
    const app = startMatch();
    const sub = (position, player, exceptional) => app.run(`makeSubstitution(1, ${position}, '${player}', false, ${!!exceptional})`);
    sub(1, '7');
    sub(5, '8'); sub(5, '5'); sub(5, '1', true);
    app.run("makeSubstitution(1, 5, '12', true)"); // the libero covers 1, who has an open pair with 7
    sub(1, '1');
    point(app, 'Bravo'); point(app, 'Alpha');
    assert.equal(new Set(app.state.team1Rotation).size, 6);
});

test('a substitute who is hurt can be replaced when the only legal player is the starter who may be hurt too', () => {
    const app = startMatch();
    const offered = () => plain(app.run('exceptionalSubs(1, 0)'));
    assert.deepEqual(offered(), [], 'five legal substitutes: no exception');
    app.run("makeSubstitution(1, 1, '7', false)");
    assert.deepEqual(offered(), ['8', '9', '10', '11'], 'not 1, who can return normally');
    app.run("makeSubstitution(1, 1, '8', false, true)");
    assert.equal(app.state.team1Rotation[0], '8');
});

test('the substitution dialog stays closed when only the libero is left on the bench', () => {
    const app = startMatch();
    app.state.team1Players = ['1', '2', '3', '4', '5', '6', '12'];
    card(app, 'Alpha', '3', 'D');
    app.run('closeSubModal()');
    point(app, 'Alpha');
    assert.ok(!shown(app, 'subModal'));
});

test('a sent-off libero is asked off the court even when the substitution limit is reached', () => {
    const app = startMatch({ settings: { substitutionsPerSet: 0 } });
    app.run("makeSubstitution(1, 5, '12', true)");
    card(app, 'Alpha', '12', 'D');
    app.run('closeSubModal()');
    point(app, 'Alpha');
    assert.ok(shown(app, 'subModal'));
});

test('an open match log lists a technical timeout at once', () => {
    const app = startMatch({ settings: { technicalTimeouts: true } });
    app.run("document.getElementById('eventLog')").open = true;
    point(app, 'Alpha', 8);
    assert.match(app.run("document.getElementById('eventList').innerHTML"), /^<li>.*Technical timeout/);
});

test('with fewer than six players left the lineup can still be filled, so the match is never stuck', () => {
    const app = startMatch();
    const free = () => ALPHA.slice(0, 11).filter(p => !app.run(`lineupBlockReason(1, '${p}')`));
    assert.equal(free().length, 11);
    for (const p of ['1', '2', '3', '4', '5']) card(app, 'Alpha', p, 'D');
    assert.equal(free().length, 6);
    card(app, 'Alpha', '6', 'D');
    assert.equal(free().length, 11, 'the team is incomplete: the referee decides');
});

test('the match log reads as sentences, whichever side the teams are on', () => {
    const app = startMatch();
    point(app, 'Alpha');
    app.run("makeSubstitution(1, 1, '7', false)");
    card(app, 'Bravo', { staff: 'AC1' }, 'P');
    app.run('swapTeams()');
    assert.deepEqual(plain(app.run('state.log.map(e => eventText(e))')), [
        'Starting lineups: Alpha 1, 2, 3, 4, 5, 6. Bravo 21, 22, 23, 24, 25, 26',
        'Point Alpha',
        'Alpha substitution: #7 in, #1 out',
        'Red card (penalty): Bravo assistant coach 1',
        'Point Alpha (penalty)'
    ]);
});

// ── The match sheet (v4.35) ──

const sheet = app => plain(app.run('buildSheet(matchRecord())'));

// One team's section of a set as text, so an expected sheet can be written the way a scorer fills it in:
// team | starters | substitutes with their scores | service boxes | timeouts | points slashed.
// ✓ the box is ticked, ( ) the number is circled, X the receiving team's unused first box.
function sectionText(section) {
    const roman = i => ['I', 'II', 'III', 'IV', 'V', 'VI'][i];
    const ring = (value, circled) => (circled ? `(${value})` : value);
    const { cols } = section;
    return [
        section.team,
        cols.map(c => ring(c.no, c.out)).join(' '),
        cols.flatMap((c, i) => c.subs.map(s => [roman(i), ring(s.no, s.out || s.off), s.on, s.off].filter(Boolean).join(' '))).join(', '),
        [0, 1, 2].flatMap(round => cols.map((c, i) => [c.rounds[round], i]).filter(([box]) => box)
            .map(([box, i]) => `${roman(i)}${round ? round + 1 : ''}${box.tick ? '✓' : ''}${box.x ? 'X' : ''}${ring(box.v ?? '', box.last)}`)).join(' '),
        section.touts.join(' '),
        `${section.from}-${section.to}${section.pens.length ? ` pen ${section.pens}` : ''}`
    ].join(' | ');
}

// Best of 3, sets to 5, worked out by hand from the FIVB/USA International scorer's manual.
function shortMatch() {
    const app = startMatch({ sets: 3, settings: { regularSetPoints: 5, finalSetPoints: 5 } });
    const run = letters => [...letters].forEach(l => point(app, l === 'A' ? 'Alpha' : 'Bravo'));
    const sub = (name, position, player) => app.run(`makeSubstitution(${sideOf(app, name)}, ${position}, '${player}', false)`);

    run('AAB'); app.run(`useTimeout(${sideOf(app, 'Alpha')})`);
    run('B'); sub('Alpha', 3, '7');
    run('AB'); sub('Alpha', 2, '3');  // Alpha has rotated once since
    run('AA');
    nextSet(app);
    run('B'); card(app, 'Alpha', '5', 'P');
    run('A'); app.run(`giveDelay(${sideOf(app, 'Alpha')})`);
    run('BBB');
    nextSet(app);
    run('AB'); app.run(`useTimeout(${sideOf(app, 'Bravo')})`);
    run('B'); sub('Alpha', 1, '8');
    run('B'); app.run('closeDeciderSwitchModal()');
    run('AAB'); app.run(`useTimeout(${sideOf(app, 'Alpha')})`);
    run('B');
    return app;
}

test('the match sheet matches one filled in by hand', () => {
    const app = shortMatch();
    assert.equal(app.state.matchOver, true);
    const { sets, sanctions, sum } = sheet(app);
    assert.deepEqual(sets.map(s => s.sections.map(sectionText)), [
        ['A | 1 2 3 4 5 6 | III (7) 2:2 3:3 | I✓2 II✓3 III✓(5) | 2:1 | 1-5',
            'B | 21 22 23 24 25 26 |  | IX II✓2 III✓(3) |  | 1-3'],
        ['B | 21 22 23 24 25 26 |  | I✓2 II✓(5) |  | 1-5 pen 2',
            'A | 1 2 3 4 5 6 |  | IX II✓(1) |  | 1-1'],
        // Alpha starts on the left, so it has two sections: before and after the court change.
        ['A | 1 2 3 4 5 6 | I 8 1:2 | I✓1 |  | 1-1',
            'B | 21 22 23 24 25 26 |  | IX II✓3 III✓(5) | 1:1 | 1-5',
            'A | 1 2 3 4 5 6 | I 8 1:2 | II✓(3) | 3:4 | 2-3']
    ]);
    assert.deepEqual(sets.map(s => [s.serves, s.change]), [['A', null], ['B', null], ['A', 1]]);
    assert.deepEqual(sanctions, [
        { c: 'P', who: '5', team: 'A', set: 2, at: '0:1' },
        { c: 'W', who: 'D', team: 'A', set: 2, at: '1:2' }
    ]);
    const row = ({ T, S, W, P }) => [T, S, W, P].join(' ');
    assert.deepEqual(sets.map(s => [row(s.A), row(s.B)]), [['1 2 1 5', '0 0 0 3'], ['0 0 0 1', '0 0 1 5'], ['1 1 0 3', '1 0 1 5']]);
    assert.deepEqual([row(sum.A), row(sum.B)], ['2 3 1 9', '1 0 2 13']);
});

test('in any match, the circled points on the sheet are the final score', () => {
    for (let seed = 1; seed <= 60; seed++) { // from 31 on a team cannot continue at some point
        let x = seed, left = seed > 30 ? seed * 3 : Infinity;
        const rand = n => (x = (x * 48271) % 2147483647) % n;
        const app = startMatch({ settings: { substitutionsPerSet: 6 } });
        while (!app.state.matchOver) {
            if (!left--) { app.run(`endEarly('incomplete', ${1 + rand(2)}, '')`); break; }
            const team = 1 + rand(2), position = 1 + rand(6), player = app.state[`team${team}Players`][rand(11)];
            const act = rand(30);
            if (act === 0) app.run(`makeSubstitution(${team}, ${position}, '${player}', false)`);
            else if (act === 6) app.run(`if ([1,5,6].includes(${position}) && state.team${team}LiberoIn === null) makeSubstitution(${team}, ${position}, state.team${team}Libero, true)`);
            else if (act === 1) app.run(`useTimeout(${team})`);
            else if (act === 2) app.run(`giveCard(${team}, { who: '${player}' }, '${'WPED'[rand(4)]}')`);
            else if (act === 3) app.run(`giveDelay(${team})`);
            else if (act === 4) app.run('swapTeams()');
            else if (act === 5) app.run('performServiceSwitch()');
            else app.run(`addPoint(${team})`);
            app.run('closeSubModal(); closeDeciderSwitchModal()');
            if (app.state.hasRotation && !app.state.team1Rotation.length) nextSet(app);
        }
        const { sets, sum, winner } = sheet(app);
        assert.equal(sum[winner].W, app.state.setsToWin, `seed ${seed}: the sheet's winner is the app's`);
        assert.equal(app.run('matchWinner()'), app.state.team1OriginalId === winner ? 1 : 2);
        app.run('matchRecord().sets').forEach(({ a, b }, i) => {
            for (const [team, total] of [['A', a], ['B', b]]) {
                const sections = sets[i].sections.filter(s => s.team === team);
                const boxes = sections.flatMap(s => s.cols.flatMap(c => c.rounds)).filter(Boolean);
                assert.deepEqual(boxes.filter(box => box.last).map(box => box.v), boxes.some(box => 'v' in box) ? [total] : [], `seed ${seed}, set ${i + 1}, ${team}`);
                assert.equal(sections.reduce((n, s) => n + s.to - s.from + 1, 0), total);
                assert.equal(sets[i][team].P, total);
            }
        });
    }
});

test('exceptional substitutions and corrected serves are in the remarks, and an injured player is circled', () => {
    const app = startMatch({ sets: 3, settings: { substitutionsPerSet: 1 } });
    point(app, 'Alpha', 2);
    app.run("makeSubstitution(1, 1, '7', false)");
    app.run("makeSubstitution(1, 1, '8', false, true)");   // 7 is injured
    app.run("makeSubstitution(1, 2, '9', false, true)");   // so is 2
    app.run('performServiceSwitch()');
    point(app, 'Bravo');
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    const { sets, remarks } = sheet(app);
    // Bravo was given the serve at 2:0, so it serves from its first box, and Alpha's box closes with 2.
    assert.deepEqual(sets[0].sections.map(sectionText), [
        'A | 1 (2) 3 4 5 6 | I (7) 2:0 | I✓2 II✓(25) |  | 1-25',
        'B | 21 22 23 24 25 26 |  | I✓X(1) |  | 1-1'
    ]);
    assert.equal(sets[0].A.S, 1, 'exceptional ones are not counted');
    assert.deepEqual(remarks, [
        'Set 1, A 2:0: exceptional substitution, #7 out, #8 in.',
        'Set 1, A 2:0: exceptional substitution, #2 out, #9 in.',
        'Set 1, B 0:2: serve given to B by the referee.'
    ]);
    assert.deepEqual(sets[2].sections.map(s => s.team), [null, null, null], 'a set that was not played stays blank');
});

test('timeouts before the court change are written on both sides, and a serve chosen before the first point is no correction', () => {
    const app = startMatch({ sets: 3 });
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Bravo'); nextSet(app);
    app.run('performServiceSwitch()');
    app.run('useTimeout(1)');
    const early = app.state.team1Name;
    point(app, early, 8);
    app.run('closeDeciderSwitchModal()');
    winSet(app, early);
    const { sets, remarks } = sheet(app);
    assert.deepEqual(sets[2].sections.map(s => s.touts), [['0:0'], [], ['0:0']]);
    assert.deepEqual(remarks, []);
});

// Best of 3 at one set each, ready for the deciding set, with no court change confirmed yet.
function decider(settings) {
    const app = startMatch({ sets: 3, settings });
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Bravo'); nextSet(app);
    return app;
}

test('a serve that goes on through the court change is ticked once, before the change', () => {
    const app = decider();
    const early = app.state.team1Name, other = app.state.team2Name;
    if (server(app) !== early) app.run('performServiceSwitch()');
    point(app, early, 8);
    app.run('closeDeciderSwitchModal()');
    point(app, early, 2); point(app, other); point(app, early);
    winSet(app, early);
    const [before, , after] = sheet(app).sets[2].sections.map(s => sectionText(s).split(' | ')[3]);
    assert.equal(before, 'I✓');
    assert.equal(after, 'I10 II✓(15)');
});

test('the team written twice in the deciding set is the one on the left at the change', () => {
    const app = decider();
    const early = app.state.team1OriginalId;
    app.run('addPoint(1); swapTeams(); addPoint(2)');
    while (!shown(app, 'deciderSwitchModal')) app.run('addPoint(2)');
    app.run('closeDeciderSwitchModal()');
    while (!app.state.matchOver) app.run('addPoint(1)');
    const { sections, change } = sheet(app).sets[2];
    const late = early === 'A' ? 'B' : 'A';
    assert.deepEqual([sections.map(s => s.team), change], [[late, early, late], 0]);
});

test('only the player who left by an exceptional substitution is circled', () => {
    const app = startMatch({ sets: 3, settings: { substitutionsPerSet: 1 } });
    app.run("makeSubstitution(1, 1, '7', false)");
    app.run("makeSubstitution(1, 1, '8', false, true)"); // 7 is injured
    app.run("makeSubstitution(1, 1, '9', false, true)"); // then 8, who never had a box of their own
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    const [, starters, subs] = sectionText(sheet(app).sets[0].sections[0]).split(' | ');
    assert.deepEqual([starters, subs], ['1 2 3 4 5 6', 'I (7) 0:0']);
});

test('a card for a player whose number is a letter cannot be read as a delay or a member of staff', () => {
    const app = startMatch({ sets: 3 });
    app.state.team1Players[6] = 'D';
    card(app, 'Alpha', 'D', 'W');
    app.run('giveDelay(1)');
    card(app, 'Alpha', { staff: 'C' }, 'W');
    assert.deepEqual(sheet(app).sanctions.map(s => s.who), ['#D', 'D', 'C']);
});

test('a sheet file is named after the date and the teams, in any script', () => {
    const app = shortMatch();
    const named = (a, b) => {
        app.run(`_sheet = matchRecord(); _sheet.teams.A.name = ${JSON.stringify(a)}; _sheet.teams.B.name = ${JSON.stringify(b)}`);
        return app.run('sheetFileName()').replace(/^spikesheet-\d{4}-\d\d-\d\d-?/, '');
    };
    assert.equal(named('River City', 'বাংলাদেশ'), 'river-city-বাংলাদেশ');
    assert.equal(named('⚡⚡', '../../etc'), 'etc');
    assert.equal(named('a'.repeat(29) + ' b', 'x'), `${'a'.repeat(29)}-x`);
});

test('details typed on a match with no start time never reach another match', () => {
    const app = shortMatch();
    const old = { ...plain(app.run('matchRecord()')), startedAt: null };
    app.store['vb-match-history'] = JSON.stringify([{ record: old }, { record: old }]);
    app.run('resetMatchState()');
    app.run("_sheet = loadMatchHistory()[1].record; saveSheetInfo('place', 'Hall 2')");
    assert.deepEqual(history(app).map(entry => entry.record.info.place), ['', '']);
    assert.equal(app.state.sheetInfo.place, '');
});

test('a sheet without player lists, or with a missing start, says so and leaves out what is not known', () => {
    const app = startMatch({ sets: 3, rotation: false, settings: { regularSetPoints: 15 } });
    winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
    assert.equal(sheet(app).sets[0].sections[0].cols[0].no, null);
    assert.deepEqual(sheet(app).remarks, ['Sets to 15 points, deciding set to 15.', 'Kept without player lists.']);

    const old = boot({ 'vb-match-state': JSON.stringify(oldSave()) });
    old.run('restoreSavedMatch()');
    winSet(old, 'Bravo'); nextSet(old); point(old, 'Alpha', 3); old.run('closeDeciderSwitchModal()'); winSet(old, 'Alpha');
    const { sets, remarks } = sheet(old);
    assert.match(remarks.join(), /updated during this match/);
    for (const set of sets.slice(0, 2)) { // the update came during set 2
        assert.deepEqual(set.sections.flatMap(s => s.cols.flatMap(c => c.rounds)), [], 'no service boxes without the whole set');
    }
    assert.ok(sets[2].sections[0].cols[0].rounds.length);
    assert.equal(sets[0].A.P + sets[0].B.P > 0, true);
});

test('the match sheet is kept in the history for the newest 20 matches', () => {
    const store = {};
    for (let i = 0; i < 22; i++) {
        const app = startMatch({ sets: 3, settings: { regularSetPoints: 5 }, store });
        app.state.matchStartedAt = i;
        winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha');
        if (i === 21) assert.deepEqual(history(app)[0].record, plain(app.run('matchRecord()')));
    }
    const kept = JSON.parse(store['vb-match-history']).map(entry => !!entry.record);
    assert.deepEqual([kept.length, kept.lastIndexOf(true)], [22, 19]);
});

test('when storage is full the oldest sheets go first, and the referee is told if the match cannot be kept', () => {
    const finish = app => { winSet(app, 'Alpha'); nextSet(app); winSet(app, 'Alpha'); };
    const store = {};
    for (let i = 0; i < 3; i++) finish(startMatch({ sets: 3, settings: { regularSetPoints: 5 }, store }));
    const app = startMatch({ sets: 3, settings: { regularSetPoints: 5 }, store });
    const write = app.window.localStorage.setItem;
    let limit = store['vb-match-history'].length + 1000; // room for a result, not for its sheet
    app.window.localStorage.setItem = (key, value) => { if (key === 'vb-match-history' && value.length > limit) throw new Error('full'); write(key, value); };
    finish(app);
    assert.deepEqual(history(app).map(entry => !!entry.record), [true, true, true, false]);
    assert.equal(noticeText(app), null);
    undo(app);
    limit = 0;
    point(app, 'Alpha');
    assert.match(noticeText(app), /Match History/);
});

test('competition details typed on the sheet are saved with the match and with its history entry', () => {
    const app = shortMatch();
    app.run("openSheet(matchRecord()); saveSheetInfo('place', 'Hall 2')");
    assert.equal(history(app)[0].record.info.place, 'Hall 2');
    const reloaded = boot(app.store);
    reloaded.run('restoreSavedMatch()');
    assert.equal(reloaded.state.sheetInfo.place, 'Hall 2');
    reloaded.run("openSheet(loadMatchHistory()[0].record); saveSheetInfo('number', '14')");
    assert.deepEqual(plain(reloaded.state.sheetInfo), { competition: '', place: 'Hall 2', number: '14' });
    reloaded.run('resetMatchState()');
    assert.equal(reloaded.state.sheetInfo.place, '');
});

test('the sheet is drawn small enough for one page, and narrower on an iPhone, which cuts off the right side', () => {
    const app = shortMatch();
    const sheet = { style: {} };
    const width = (height, iPhone) => {
        sheet.offsetHeight = height + 16;
        app.window.CSS.supports = () => iPhone;
        app.run('openSheet(matchRecord())');
        return 1077 * sheet.style.zoom;
    };
    app.window.document.getElementById('sheetPage').querySelector = () => sheet;
    assert.equal(width(550, false), 1077);
    assert.ok(width(550, true) < 960);
    assert.ok(1000 * width(1000, true) / 1077 < 680);
});

test('the CSV has one row for each action and never lets a team name run as a formula', () => {
    const app = shortMatch();
    app.state.team1Name = '=SUM(1)'; app.state.team2Name = 'The "Bs", 2nd';
    const rows = app.run('matchCsv(matchRecord())').split('\r\n');
    assert.equal(rows.length, 1 + app.state.log.length);
    assert.equal(rows[0], `\ufeff"Set","Time","The ""Bs"", 2nd","'=SUM(1)","Event"`);
    assert.match(rows.find(row => row.includes('Timeout')), /^"1","\d{4}-\d\d-\d\d \d\d:\d\d:\d\d","2","1","Timeout The ""Bs"", 2nd"$/);
    assert.match(rows.find(row => row.includes('substitution')), /"The ""Bs"", 2nd substitution: #7 in, #3 out"$/);
});

test('the printed sheet escapes what the referee typed', () => {
    const app = shortMatch();
    app.state.team1Name = '<img src=x>';
    app.state.team1Players[0] = '<em>';
    app.state.sheetInfo.place = '<script>';
    const html = app.run('renderSheet(matchRecord())');
    assert.ok(!/<img|<em|<script/.test(html));
    assert.match(html, /&lt;img src=x&gt;/);
});

test('after 25:25 the set goes to the team that is two points ahead, on either side of the court', () => {
    for (const [winner, loser] of [['Alpha', 'Bravo'], ['Bravo', 'Alpha']]) {
        const app = startMatch({ sets: 3 });
        const longSet = level => {
            for (let i = 0; i < level; i++) { point(app, winner); point(app, loser); if (shown(app, 'deciderSwitchModal')) app.run('closeDeciderSwitchModal()'); }
            point(app, winner, 2);
        };
        longSet(25); nextSet(app);
        assert.equal(app.state[`team${sideOf(app, winner)}Sets`], 1, `${winner} won 27:25`);
        winSet(app, loser); nextSet(app);
        longSet(15); // the deciding set, 17:15
        assert.equal(app.state.matchOver, true);
        assert.equal(history(app)[0].winner, winner);
        assert.equal(sheet(app).sum[winner === app.run('matchRecord().teams.A.name') ? 'A' : 'B'].W, 2, 'the sheet agrees');
    }
});

// ── The scoring, against the rules written a second time (rules.mjs) ──
// What the app says, by team and never by side, in the shape play() returns.
function whatAppSays(app) {
    const s = app.state, id = side => s[`team${side}OriginalId`] ?? null;
    const byId = (one, two) => (id(1) === 'A' ? [one, two] : [two, one]);
    const rallies = (set, points) => {
        const logged = s.log.filter(e => e.k === 'pt' && e.set === set);
        assert.deepEqual(points.map(p => [id(p.team), ...byId(p.team1Score, p.team2Score)].join(' ')),
            logged.map(e => [e.t, e.a, e.b].join(' ')), 'the score log and the match log agree');
        return logged.map(e => [e.t, e.sv, e.l, e.a, e.b].join(' '));
    };
    const team = side => ({
        points: s[`team${side}Score`], sets: s[`team${side}Sets`], timeouts: s[`team${side}Timeouts`],
        entries: app.run(`subEntriesUsed(${side})`), court: s[`team${side}Rotation`]
    });
    const [A, B] = byId(team(1), team(2));
    return plain({
        set: s.currentSet, left: id(1), serving: shown(app, 'firstServeModal') || shown(app, 'setBreakModal') ? null : id(s.serving),
        winner: s.matchOver ? id(app.run('matchWinner()')) : null,
        done: s.setHistory.map(h => {
            const [a, b] = byId(h.team1Score, h.team2Score);
            return { A: a, B: b, winner: id(h.winner), rallies: rallies(h.set, h.points) };
        }),
        rallies: s.matchOver ? [] : rallies(s.currentSet, s.currentSetPoints),
        technical: s.techTimeoutsFired, A, B
    });
}

// 30 matches keep the pull request check short. After a change to the scoring, run some thousands with other seeds.
test('random matches follow the rules as written a second time from the rulebook', () => {
    let x = 1;
    const rand = n => (x = (x * 48271) % 2147483647) % n;
    const pick = list => list[rand(list.length)];
    const met = { lateLeft: 0, lateRight: 0, deciders: 0, undoneSets: 0, undoneMatches: 0, refused: 0, libero: 0 };

    for (let match = 0; match < 30; match++) {
        const [sets, points, decider] = pick([[5, 25, 15], [3, 25, 15], [5, 5, 4], [3, 6, 5], [5, 10, 7]]);
        const lineups = rand(8) > 0, cap = pick([null, 6, 1]);
        const rules = { sets, points, decider, timeouts: rand(4), substitutions: cap ?? Infinity,
            technical: rand(2) === 1, libero: { A: '12', B: '32' } };
        const six = names => {
            const left = names.slice(0, 11);
            return lineups ? Array.from({ length: 6 }, () => left.splice(rand(left.length), 1)[0]) : [];
        };

        const app = boot();
        Object.assign(app.run('settings'), { regularSetPoints: points, finalSetPoints: decider, timeoutsPerSet: rules.timeouts,
            substitutionsPerSet: cap, technicalTimeouts: rules.technical });
        Object.assign(app.state, { team1Name: 'Alpha', team2Name: 'Bravo', team1Players: [...ALPHA], team2Players: [...BRAVO],
            team1Libero: '12', team2Libero: '32', matchType: sets, setsToWin: Math.ceil(sets / 2), hasRotation: lineups });

        let events = [], said = play(rules, events), undos = 0;
        const side = team => (app.state.team1OriginalId === team ? 1 : 2);
        const inApp = {
            lineup: e => {
                const later = app.state.setHistory.length > 0;
                if (later) app.run('closeSetBreakModal()');
                if (!lineups) return later || app.run('beginMatch()');
                const setup = app.run('rotationSetupState');
                setup.isNewSet = later;
                for (const t of ['A', 'B']) e[t].forEach((p, i) => { setup[`team${side(t)}Rotation`][i + 1] = p; });
                app.run('confirmRotationSetup()');
            },
            first: e => app.run(`chooseFirstServe(${side(e.team)})`),
            serve: () => app.run('performServiceSwitch()'),
            point: e => app.run(`addPoint(${side(e.team)})`),
            penalty: e => app.run(`giveCard(${side(e.team)}, { staff: 'C' }, 'P')`),
            delay: e => app.run(`giveDelay(${side(e.team)})`),
            timeout: e => app.run(`useTimeout(${side(e.team)})`),
            swap: () => app.run('swapTeams()'),
            change: () => app.run('closeDeciderSwitchModal()'),
            libero: e => app.run(`makeSubstitution(${side(e.team)}, ${e.position}, '${rules.libero[e.team]}', true)`),
            sub: e => app.run(`makeSubstitution(${side(e.team)}, ${e.position}, '${e.player}', false)`)
        };
        const compare = last => {
            const { started, tossDue, changeDue, state } = said;
            assert.deepEqual({
                match, last, steps: app.state.pointHistory.length, tossDue: shown(app, 'firstServeModal'),
                changeDue: shown(app, 'deciderSwitchModal'), betweenSets: shown(app, 'setBreakModal'), ...whatAppSays(app)
            }, {
                match, last, steps: events.filter(e => canUndo([e])).length, tossDue, changeDue, betweenSets: !started, ...state
            });
        };
        const act = e => {
            const next = play(rules, [...events, e]);
            inApp[e.what](e);
            if (next.refused) met.refused++;
            else { events.push(e); said = next; }
            compare(e);
        };
        const takeBack = n => {
            for (; n > 0 && canUndo(events); n--) {
                const before = said.state.done.length;
                events = undoRules(events);
                said = play(rules, events);
                app.run(shown(app, 'setBreakModal') ? 'undoFromSetBreak()' : 'undoLastAction()');
                if (said.state.done.length < before) met.undoneSets++;
                compare('undo');
            }
        };

        for (;;) {
            const team = pick(['A', 'B']), position = 1 + rand(6), a = said.state.A, b = said.state.B;
            if (said.state.winner) {
                if (undos++ > 1 || rand(3)) break;
                met.undoneMatches++;
                takeBack(1 + rand(30));
            }
            else if (!said.started && events.length && rand(5) === 0) takeBack(1 + rand(4));
            else if (!said.started) act({ what: 'lineup', A: six(ALPHA), B: six(BRAVO) });
            else if (said.tossDue) act({ what: 'first', team });
            else if (said.changeDue) act({ what: 'change' });
            else {
                const roll = rand(60);
                if (roll < 3) act({ what: 'timeout', team });
                else if (roll < 5) act({ what: 'swap' });
                else if (roll < 6) act({ what: 'serve' });
                else if (roll < 7) act({ what: 'penalty', team });
                else if (roll < 8) act({ what: 'delay', team });
                else if (roll < 10) takeBack(1 + rand(rand(5) ? 3 : 80));
                else if (roll < 16 && lineups) act({ what: 'sub', team, position, player: pick((team === 'A' ? ALPHA : BRAVO).slice(0, 11)) });
                // The dialog never offers the libero as a substitute, and as a libero only in the back row and when not on court.
                else if (roll < 20 && lineups && [1, 5, 6].includes(position) && !said.state[team].court.includes(rules.libero[team])) {
                    act({ what: 'libero', team, position });
                }
                // Half of the points go to the team that is behind, so many sets go past the usual end.
                else act({ what: 'point', team: a.points === b.points || rand(2) ? team : a.points < b.points ? 'A' : 'B' });
            }
        }

        const { done, winner } = said.state;
        const [entry, ...more] = history(app);
        assert.deepEqual([entry.winner, more.length], [winner === 'A' ? 'Alpha' : 'Bravo', 0], `match ${match} is in the history once`);
        met.deciders += done.length === sets;
        done.forEach((set, i) => {
            if (Math.min(set.A, set.B) < (i + 1 === sets ? decider : points)) return;
            met[set.rallies.at(-1).split(' ')[2] === set.winner ? 'lateLeft' : 'lateRight']++;
        });
        met.libero += events.filter(e => e.what === 'libero').length;
    }
    for (const [what, n] of Object.entries(met)) assert.ok(n > 4, `${what} was met only ${n} times`);
});

// ── Ending a match early (v4.37, FIVB 6.4) ──
const endEarly = (app, how, name, why = '') => app.run(`endEarly('${how}', ${name ? sideOf(app, name) : null}, ${JSON.stringify(why)})`);
// The sets as [Alpha, Bravo], whichever side they are on.
const setScores = app => plain(app.state.setHistory).map(s => [s[`team${sideOf(app, 'Alpha')}Score`], s[`team${sideOf(app, 'Bravo')}Score`]]);
const heading = app => app.run("document.getElementById('winner')").textContent;

// Best of 5, one set each, then `alpha`:`bravo` in set 3.
function thirdSet(alpha, bravo) {
    const app = startMatch();
    winSet(app, 'Alpha'); nextSet(app);
    winSet(app, 'Bravo'); nextSet(app);
    for (let i = 0; i < Math.max(alpha, bravo); i++) { if (i < alpha) point(app, 'Alpha'); if (i < bravo) point(app, 'Bravo'); }
    return app;
}

test('a team that cannot continue keeps its points and sets, and the opponent gets what it needs to win (FIVB 6.4.3)', () => {
    for (const [alpha, bravo, bravoGets] of [[20, 14, 25], [0, 0, 25], [24, 23, 26], [24, 24, 26], [25, 25, 27]]) {
        const app = thirdSet(alpha, bravo);
        if (alpha === 20) app.run('swapTeams()');
        endEarly(app, 'incomplete', 'Alpha');
        assert.deepEqual(setScores(app), [[25, 0], [0, 25], [alpha, bravoGets], [0, 25]]);
        assert.equal(app.state.matchOver, true);
        assert.equal(heading(app), 'Bravo Wins!');
        assert.equal(history(app)[0].winner, 'Bravo');
    }
    const app = thirdSet(0, 0); // the opponent's last set can be the deciding one
    winSet(app, 'Alpha'); nextSet(app);
    point(app, 'Alpha', 3);
    endEarly(app, 'incomplete', 'Alpha');
    assert.deepEqual(setScores(app).slice(2), [[25, 0], [3, 25], [0, 15]]);
});

test('a team that refuses to play or never comes loses every set to zero, whatever the score was (FIVB 6.4.1, 6.4.2)', () => {
    const app = thirdSet(20, 3);
    endEarly(app, 'default', 'Alpha');
    assert.deepEqual(setScores(app), [[0, 25], [0, 25], [0, 25]]);
    assert.equal(heading(app), 'Bravo Wins!');
    assert.deepEqual([app.state[`team${sideOf(app, 'Alpha')}Sets`], app.state[`team${sideOf(app, 'Bravo')}Sets`]], [0, 3]);
});

test('an abandoned match has no winner and keeps the score of the set being played', () => {
    const app = thirdSet(20, 14);
    winSet(app, 'Alpha'); nextSet(app); // Alpha leads 2-1
    point(app, 'Bravo', 4);
    endEarly(app, 'abandoned');
    assert.deepEqual(setScores(app), [[25, 0], [0, 25], [25, 14], [0, 4]]);
    assert.equal(heading(app), 'No Winner');
    const { winner, sum } = sheet(app);
    assert.deepEqual([winner, sum.A.W, sum.B.W], [null, 2, 1], 'leading in a set is not winning it');
    assert.equal(history(app)[0].winner, null);
    assert.equal(app.run('buildResultSummary()').split('\n')[0], '🏐 Alpha 2-1 Bravo, abandoned (25-0, 0-25, 25-14, 0-4)');

    const between = thirdSet(0, 0);
    endEarly(between, 'abandoned');
    assert.equal(setScores(between).length, 2, 'a set without a point is not listed');
});

test('resuming a match that was ended early brings back exactly the state before', () => {
    for (const how of ['incomplete', 'default', 'abandoned']) {
        for (const [alpha, bravo] of [[7, 5], [0, 0]]) {
            const app = thirdSet(alpha, bravo);
            const before = matchState(app);
            endEarly(app, how, how === 'abandoned' ? null : 'Bravo', 'Reason');
            assert.equal(history(app).length, 1);
            undo(app);
            assert.deepEqual(matchState(app), before);
            assert.equal(history(app).length, 0);
            assert.equal(app.run('_currentScreen'), 'scoreboard');
            assert.equal(noticeText(app), 'Match resumed.');
            winSet(app, 'Alpha');
            assert.equal(app.state.setHistory.length, 3);
        }
    }
});

test('a match can be ended on the lineup screen, before set 1 too, and resuming goes back there', () => {
    const early = boot();
    Object.assign(early.state, {
        team1Name: 'Alpha', team2Name: 'Bravo', team1Players: [...ALPHA], team2Players: [...BRAVO],
        matchType: 3, setsToWin: 2, hasRotation: true
    });
    early.run('showRotationSetup()');
    endEarly(early, 'default', 'Bravo', 'Did not come');
    assert.deepEqual([setScores(early), heading(early), shown(early, 'firstServeModal')], [[[25, 0], [25, 0]], 'Alpha Wins!', false]);
    assert.deepEqual(sheet(early).sets.map(set => set.open), [false, false, false], 'points nobody used are crossed out');
    assert.deepEqual(sheet(early).remarks, ['Set 1, B 0:0: in default, every set lost to zero (FIVB 6.4). Reason: Did not come']);

    const app = startMatch();
    winSet(app, 'Alpha');
    app.run('closeSetBreakModal()');
    endEarly(app, 'incomplete', 'Alpha');
    assert.deepEqual(setScores(app), [[25, 0], [0, 25], [0, 25], [0, 25]]);
    for (const [match, set] of [[early, 1], [app, 2]]) {
        undo(match);
        assert.equal(match.run('_currentScreen'), 'rotationSetup');
        assert.deepEqual([match.state.currentSet, match.state.matchOver], [set, false]);
        confirmLineups(match);
        assert.equal(match.run('_currentScreen'), 'scoreboard');
    }
});

test('resuming on the lineup screen keeps the players already placed', () => {
    const app = startMatch();
    winSet(app, 'Alpha');
    app.run('closeSetBreakModal()');
    app.run("rotationSetupState.team1Rotation[2] = '22'");
    endEarly(app, 'abandoned');
    undo(app);
    assert.equal(app.run('rotationSetupState.team1Rotation[2]'), '22');
});

test('a service box keeps its score when the serve was corrected just before the match ended early', () => {
    const app = startMatch();
    point(app, 'Alpha', 2);
    app.run('performServiceSwitch()');
    endEarly(app, 'incomplete', 'Bravo');
    assert.equal(sectionText(sheet(app).sets[0].sections[0]).split(' | ')[3], 'I✓2 II(25)');
});

test('the screen may sleep again when a match ends before the phone has answered the stay-awake request', async () => {
    const app = boot();
    let held = 0;
    app.window.navigator.wakeLock = { request: async () => { held++; return { addEventListener() {}, release() { held--; } }; } };
    app.run("Object.assign(state, { team1Name: 'Alpha', team2Name: 'Bravo', matchType: 3, setsToWin: 2, hasRotation: true })");
    app.run('showRotationSetup()');
    endEarly(app, 'default', 'Bravo');
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(held, 0);
});

test('a match ended early looks the same after a reload, and can still be resumed', () => {
    const app = thirdSet(20, 14);
    endEarly(app, 'incomplete', 'Alpha', 'Injury');
    const result = a => a.run("document.getElementById('finalScore')").innerHTML;
    assert.match(result(app), /Set 3, 20–14[^<]*Alpha can’t continue: Injury/);
    const reloaded = boot(app.store);
    reloaded.run('restoreSavedMatch()');
    assert.equal(heading(reloaded), 'Bravo Wins!');
    const still = html => html.replace(/(<span id="ftDigit\d"[^>]*>)\d/g, '$1'); // counts up when live
    assert.equal(still(result(reloaded)), still(result(app)));
    undo(reloaded);
    assert.deepEqual(score(reloaded), [20, 14]);
});

test('points a team was given are no comeback, and a set nobody played is no set played', () => {
    const app = thirdSet(20, 14);
    endEarly(app, 'incomplete', 'Alpha');
    assert.equal(app.run('biggestComeback(state.setHistory)').deficit, 0);
    const card = app.run("buildMatchStoryCards().find(c => c.eyebrow === 'Total Rallies')");
    assert.deepEqual([card.value, card.detail], ['84', '3 sets played']);
});

test('the sheet of a match ended early shows what was played and what was given', () => {
    const start = () => {
        const app = startMatch({ sets: 3, settings: { regularSetPoints: 5, finalSetPoints: 5 } });
        winSet(app, 'Alpha'); nextSet(app);
        [...'BAAB'].forEach(l => point(app, l === 'A' ? 'Alpha' : 'Bravo')); // 2:2, Bravo to serve
        return app;
    };
    const first = ['A | 1 2 3 4 5 6 |  | I✓(5) |  | 1-5', 'B | 21 22 23 24 25 26 |  | IX |  | 1-0'];

    // Alpha cannot go on: Bravo is given points 3 to 5, circled, and the whole deciding set.
    const incomplete = start();
    endEarly(incomplete, 'incomplete', 'Alpha', 'Injury to #4');
    let made = sheet(incomplete);
    assert.deepEqual(made.sets.map(s => s.sections.map(sectionText)), [first, [
        'B | 21 22 23 24 25 26 |  | I✓1 II(5) |  | 1-5 pen 3,4,5',
        'A | 1 2 3 4 5 6 |  | IX II✓(2) |  | 1-2'
    ], [
        'A |       |  |  |  | 1-0', 'B |       |  |  |  | 1-5 pen 1,2,3,4,5', 'A |       |  |  |  | 1-0'
    ]]);
    assert.deepEqual(made.remarks.slice(1), ['Set 2, A 2:2: declared incomplete, the points and sets needed to win go to B (FIVB 6.4.3). Reason: Injury to #4']);
    assert.deepEqual([made.winner, made.sum.A.W, made.sum.B.W, made.sum.A.P, made.sum.B.P], ['B', 1, 2, 7, 10]);

    // Bravo cannot go on while it serves: Alpha's last score goes to the player who would serve next.
    const other = start();
    endEarly(other, 'incomplete', 'Bravo');
    assert.deepEqual(sheet(other).sets[1].sections.map(sectionText), [
        'B | 21 22 23 24 25 26 |  | I✓1 II(2) |  | 1-2',
        'A | 1 2 3 4 5 6 |  | IX II✓2 III(5) |  | 1-5 pen 3,4,5'
    ]);

    // Alpha forfeits: the grid keeps what was played, the results are 0:5 each.
    const forfeit = start();
    endEarly(forfeit, 'default', 'Alpha');
    made = sheet(forfeit);
    const open = ['B | 21 22 23 24 25 26 |  | I✓1 |  | 1-2', 'A | 1 2 3 4 5 6 |  | IX II✓2 |  | 1-2'];
    assert.deepEqual(made.sets.slice(0, 2).map(s => s.sections.map(sectionText)), [first, open]);
    assert.deepEqual([made.winner, made.sum.A.W, made.sum.A.P, made.sum.B.W, made.sum.B.P], ['B', 0, 0, 2, 10]);

    // Abandoned: nobody wins the open set or the match.
    const abandoned = start();
    endEarly(abandoned, 'abandoned', null, 'Power cut');
    made = sheet(abandoned);
    assert.deepEqual(made.sets.slice(0, 2).map(s => s.sections.map(sectionText)), [first, open]);
    assert.deepEqual([made.winner, made.sum.A.W, made.sum.B.W, made.sum.A.P, made.sum.B.P], [null, 1, 0, 7, 2]);
    assert.deepEqual(made.remarks.slice(1), ['Set 2, A 2:2: match abandoned, no winner. Reason: Power cut']);
    assert.match(abandoned.run('renderSheet(matchRecord())'), /No winner/);
    assert.match(abandoned.run('matchCsv(matchRecord())').split('\r\n').at(-1), /"Match abandoned: Power cut"$/);
});

test('a match ended early that is over already, or a second time, changes nothing', () => {
    const app = thirdSet(3, 2);
    endEarly(app, 'abandoned');
    const before = matchState(app);
    endEarly(app, 'default', 'Alpha');
    assert.deepEqual(matchState(app), before);
    assert.equal(history(app).length, 1);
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
