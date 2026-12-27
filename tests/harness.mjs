// Shared by the test files: loads the real app.js into node:vm with a stub DOM, and drives a match.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const SOURCE = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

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
export function boot(store = {}) {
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
        MutationObserver: class { observe() {} },
        CSS: { supports: () => false },
        console, performance, URL, URLSearchParams, TextEncoder, TextDecoder, btoa, atob
    };
    window.window = window.self = window;
    const context = vm.createContext(window);
    vm.runInContext(SOURCE, context);
    const run = code => vm.runInContext(code, context);
    return { run, store, byId, window, state: run('state') };
}

export const ALPHA = Array.from({ length: 12 }, (_, i) => String(i + 1));  // libero 12
export const BRAVO = Array.from({ length: 12 }, (_, i) => String(i + 21)); // libero 32

// Starts a match the way the app does: setup values, then confirmed starting lineups.
export function startMatch({ sets = 5, settings = {}, rotation = true, store, alpha } = {}) {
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
export function confirmLineups(app, isNewSet = true, alpha = {}) {
    const setup = app.run('rotationSetupState');
    setup.isNewSet = isNewSet;
    for (const side of [1, 2]) {
        const six = app.state[`team${side}Players`].slice(0, 6);
        six.forEach((p, i) => { setup[`team${side}Rotation`][i + 1] = p; });
    }
    Object.assign(setup[`team${sideOf(app, 'Alpha')}Rotation`], alpha);
    app.run('confirmRotationSetup()');
}

export const sideOf = (app, name) => (app.state.team1Name === name ? 1 : 2);
export const point = (app, name, n = 1) => { for (let i = 0; i < n; i++) app.run(`addPoint(${sideOf(app, name)})`); };
export const undo = app => app.run('undoLastAction()');
export const server = app => app.state[`team${app.state.serving}Name`];
export const shown = (app, id) => !app.run(`document.getElementById('${id}')`).classList.contains('hidden');
export const noticeText = app => (app.run("document.getElementById('appNotice')").classList.contains('is-on')
    ? app.run("document.getElementById('appNoticeText')").textContent : null);
export const oldSave = () => JSON.parse(readFileSync(new URL('./v4.32-save.json', import.meta.url), 'utf8'));
export const history = app => JSON.parse(app.store['vb-match-history'] || '[]');
export const nextSet = app => { app.run('closeSetBreakModal()'); if (app.state.hasRotation) confirmLineups(app); };
export const firstServe = (app, name) => app.run(`chooseFirstServe(${sideOf(app, name)})`);
export const winSet = (app, name) => { const set = app.state.currentSet; while (app.state.currentSet === set && !app.state.matchOver) point(app, name); };
export const plain = value => JSON.parse(JSON.stringify(value)); // vm objects have another realm's prototypes

// Everything undo must put back. lastStartingRotation* is a convenience for the next lineup, not match state.
export function matchState(app) {
    const { lastStartingRotation1, lastStartingRotation2, ...rest } = plain(app.state);
    return rest;
}

// The same, with team A always on side 1, so states compare across side swaps.
export function byTeam(app) {
    const flipped = app.state.team1OriginalId === 'B';
    if (flipped) app.run('swapTeams()');
    const seen = matchState(app);
    if (flipped) app.run('swapTeams()');
    return seen;
}
