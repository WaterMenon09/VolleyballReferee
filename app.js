const state = {
    team1Name: 'Team A',
    team2Name: 'Team B',
    team1Players: [],
    team2Players: [],
    team1Captain: null,
    team2Captain: null,
    team1Libero: null,
    team2Libero: null,
    team1Rotation: [],
    team2Rotation: [],
    team1Subs: {},
    team2Subs: {},
    // v4.21 (Tasks 1 + 10): per-set substitution pairing log, keyed by PLAYER IDENTITY —
    // never by court position, because rotateTeam() remaps position keys on every side-out.
    // One record per starter<->substitute pair: { starter, sub, returned }. Enforces FIVB
    // 15.6.1 / 15.6.2 and doubles as the per-set substitution counter (see subEntriesUsed).
    // Libero replacements are NOT substitutions (FIVB 19) and never appear here.
    team1SubPairs: [],
    team2SubPairs: [],
    team1LiberoIn: null,
    team2LiberoIn: null,
    hasRotation: false,
    matchType: 3,
    setsToWin: 2,
    currentSet: 1,
    team1Score: 0,
    team2Score: 0,
    team1Sets: 0,
    team2Sets: 0,
    team1Timeouts: 2,
    team2Timeouts: 2,
    setHistory: [],
    pointHistory: [],
    currentSetPoints: [],
    serving: 1,
    firstServer: 1,
    matchOver: false,
    team1OriginalId: 'A',
    team2OriginalId: 'B',
    lastStartingRotation1: null,
    lastStartingRotation2: null,
    matchStarted: false,
    deciderSideSwitched: false,
    matchStartedAt: null,
    // v4.21 (Task 9): transient per-set start stamp. setHistory entries are only pushed at
    // set END, so the start time cannot be written to the entry during the set — it is
    // stamped at the set's first rally here and copied into the entry at push time.
    currentSetStartedAt: null,
    matchDurationSec: null,
    rules: null,
    techTimeoutsFired: [],
    // v4.33: every match action, in order (see logEvent). `partial` marks a match that started
    // on an older version, so its log has no beginning.
    log: [],
    partial: false,
    sheetInfo: { competition: '', place: '', number: '' } // typed on the match sheet (v4.35)
};

const rotationSetupState = {
    team1Rotation: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null },
    team2Rotation: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null },
    selectedPosition: null,
    selectedTeam: null,
    isNewSet: false
};

const MIN_LEAD = 2; // win-by-2, fixed (FIVB)

// ── Settings ──────────────────────────────────────────────────────────────
// Configurable rules + app prefs. Rules are snapshotted into state.rules at
// match start (getRules()); app prefs are read live from `settings`.
const SETTINGS_KEY = 'vb-settings';
const DEFAULT_SETTINGS = Object.freeze({
    // match rules (snapshotted into state.rules at match start)
    timeoutDuration: 30,      // seconds, 10–120
    timeoutsPerSet: 2,        // per team, 0–4
    technicalTimeouts: false, // FIVB-style: 8 & 16 pts, non-deciding sets, 60s
    setBreakDuration: 180,    // seconds, 30–600
    regularSetPoints: 25,     // 5–50
    finalSetPoints: 15,       // 5–50
    // v4.21: per team, per set. null = unlimited (the default — purely additive, so existing
    // users see no behaviour change). NOT Infinity: JSON.stringify(Infinity) is `null`, so it
    // cannot survive the vb-settings round-trip as a distinct value. NOT 0 either — 0 is a
    // legitimate literal setting meaning "no substitutions permitted".
    substitutionsPerSet: null,
    // app prefs (read live)
    sound: true,
    vibration: true,
    keepAwake: true,
    classicUi: false,         // the look from before v5.0: see classicOn()
    // v4.31 setup default: the format radio's last choice, so a Best-of-5 preset survives a
    // reload. NOT a rule (absent from RULE_KEYS): state.matchType still comes from the radio.
    matchType: 3
});
const RULE_KEYS = ['timeoutDuration', 'timeoutsPerSet', 'technicalTimeouts',
                   'setBreakDuration', 'regularSetPoints', 'finalSetPoints',
                   'substitutionsPerSet'];
const SETTINGS_RANGES = {
    timeoutDuration: [10, 120], timeoutsPerSet: [0, 4],
    setBreakDuration: [30, 600], regularSetPoints: [5, 50], finalSetPoints: [5, 50],
    substitutionsPerSet: [0, 15]  // clamp applies only when a number is actually present
};
// Numeric settings for which an EMPTY field is a real value (null), not invalid input.
// onSettingChange() would otherwise hit parseInt('') -> NaN and revert the field.
const NULLABLE_SETTINGS = new Set(['substitutionsPerSet']);
// Competition convention, not a rule: the FIVB 2025-2028 rulebook has no technical timeouts.
const TECH_TIMEOUT_DURATION = 60;        // seconds, fixed
const TECH_TIMEOUT_THRESHOLDS = [8, 16]; // leading-score thresholds, fixed

let settings = { ...DEFAULT_SETTINGS };

const TIMER_CIRCLE_RADIUS = 45; // SVG circle radius from viewBox
const TIMER_CIRCLE_CIRCUMFERENCE = 2 * Math.PI * TIMER_CIRCLE_RADIUS;

let timeoutInterval = null;
let timeoutPrevSeconds = -1;
let setBreakInterval = null;
let vibrateInterval = null;
let _alertContentEl = null;
let _scorePulseTeam = null;
let _dndInitialized = false;
let _restoredRotationSetup = null;

const STORAGE_KEY = 'vb-match-state';
const STORAGE_SCHEMA = 5;
const HISTORY_KEY = 'vb-match-history';
const HISTORY_MAX = 50;
const HISTORY_RECORDS = 20;  // the newest matches that keep their sheet, about 25,000 characters each

// v4.31 saved teams, rule presets and share links. The caps bound storage and link size.
const SAVED_TEAMS_KEY = 'vb-saved-teams';
const RULE_PRESETS_KEY = 'vb-rule-presets';
const SAVED_TEAMS_MAX = 30;   // full → evict the least recently used: auto-save must never nag
const RULE_PRESETS_MAX = 12;  // full → refuse
const TEAM_NAME_MAX = 60;     // code points; the name is the key, so longer is skipped, never truncated
const PRESET_NAME_MAX = 30;
const TEAM_PLAYERS_MAX = 30;
const SHARE_ENC_MAX = 2800;   // payload chars, checked before decoding
const SHARE_BYTES_MAX = 2048; // decoded bytes, checked before JSON.parse

const APP_VERSION = 'v5.02';

// ── Changelog (homepage "What's New" modal) ────────────────────────────────
// User-facing rewrite of CHANGELOG.md, not a copy of it — the file is developer-toned (internal
// notes, code names) and this is read by a referee. Deliberately an in-app array rather than
// fetch('./CHANGELOG.md'): fetching would need the raw file added to sw.js's APP_SHELL to work
// offline, for text nobody but a developer would want to read anyway.
const CHANGELOG_ENTRIES = [
    {
        version: 'v5.02',
        date: 'Dec 30, 2026',
        changes: [
            'SpikeSheet now asks before it counts how it is used. Until you say yes, nothing is sent, and you can change your answer in Settings.',
            'A new privacy page says in plain words what stays on your device and what does not.',
            'Fixed: when Start match finds a mistake in the setup, the page now takes you to the message. On a phone it was often out of sight.',
            'On Android, the Back button closes what you opened, such as Settings or a substitution, instead of leaving the app.',
            'SpikeSheet has a new icon. If you installed the app, it can take a while to change. On an iPhone, you may have to add it to the home screen again.'
        ]
    },
    {
        version: 'v5.01',
        date: 'Dec 29, 2026',
        changes: [
            'Need a paper scoresheet? The new scoresheet guide has blank ones to print, for best of 3 and best of 5.',
            'The guide also shows a completed sheet and explains what goes in each box.'
        ]
    },
    {
        version: 'v5.0',
        date: 'Dec 27, 2026',
        changes: [
            'SpikeSheet has a new look. The scoreboard is now the court itself: both teams face each other over the net, and the players walk one place round on every side-out.',
            'Prefer the old one? Turn on Original look in Settings. A match that was already running keeps the original until it ends.',
            'On a phone, the score, the court and both +1 buttons fit on one screen, with bigger numbers and bigger places to tap.',
            'The result screen opens in the winner’s colour, and new charts show who was ahead and by how much.',
            'Fixed: sharing a result, a team or a set of rules now copies the text when the browser can’t share or copy the usual way.'
        ]
    },
    {
        version: 'v4.37',
        date: 'Dec 27, 2026',
        changes: [
            'End a match early and keep its result and match sheet. Use it when a team can’t continue, forfeits or never came, or when the match is abandoned.',
            'Fixed: a set won after 25–25 by the team on the right was given to the team on the left. If a saved result has a set like 25–27, check who really won it.',
            'The app works out the points and sets the other team is given, and shows the result before you confirm.',
            'Ended it by mistake? Resume Match on the result brings everything back.'
        ]
    },
    {
        version: 'v4.36',
        date: 'Dec 27, 2026',
        changes: [
            'Entered a wrong number in the starting lineup? Tap a player on court, then "Wrong number? Fix the lineup". The score and everything else stay, and the match sheet shows the right starter.',
            'The app now asks who serves first in set 1 and in the deciding set. Before, it always gave the serve to the team on the left unless you changed it.',
            'On the lineup screen, replacing a player takes two taps instead of three.'
        ]
    },
    {
        version: 'v4.35',
        date: 'Dec 27, 2026',
        changes: [
            'Print a match sheet when the match ends. It is laid out like the international scoresheet: service rounds, substitutions, timeouts, cards and results on one page. Your browser can also save it as a PDF.',
            'Add the competition, place and match number, and leave the signatures for pen.',
            'Open the sheet of an older match from Match History. The newest 20 matches keep theirs.',
            'Export a match as CSV for a spreadsheet, or as JSON.'
        ]
    },
    {
        version: 'v4.34',
        date: 'Dec 26, 2026',
        changes: [
            'Give yellow and red cards from the scoreboard, to players and to staff. A penalty adds the point and the serve for the other team, and one undo takes it all back.',
            'Record a delay from the same button. The app knows whether it is the warning or the penalty.',
            'A player who is sent off can\'t be picked again for that set, or for the whole match after a disqualification. If they are on court, the app asks who comes on.',
            'When a player is injured and no legal substitute is left, you can make an exceptional substitution. Before, every option was greyed out.',
            'Open "Match log" under the scoring timeline to see every point, substitution, timeout and card with its score.'
        ]
    },
    {
        version: 'v4.33',
        date: 'Dec 26, 2026',
        changes: [
            'Undo now takes back whatever you did last, not only points: a timeout, a substitution, a libero swap or a serve change. You can also undo from the set break and from the final result, so a mis-tapped set or match point is no longer stuck.',
            'The first serve now alternates between sets, as the rules require. Before, the same team was set to serve first in every set. A deciding set reminds you to hold a new coin toss.',
            'If the app closes or reloads during a set break, it asks for the new lineups again. Before, it could put one team\'s players on the other team\'s court. The lineup screen also shows each team in its own colour in every set.',
            'Starting a match with only a team\'s name no longer erases the players you saved for that team.',
            'The app opens within a few seconds on weak Wi-Fi, and updates always arrive.',
            'You can set lineups and make substitutions with a keyboard or a screen reader. A libero can also be captain.',
            'Rule numbers shown for substitutions and the libero now match the FIVB 2025-2028 rulebook.',
            'If your phone runs out of storage and a match can\'t be saved, the app now tells you.'
        ]
    },
    {
        version: 'v4.32',
        date: 'Nov 16, 2026',
        changes: [
            'On phones, the player tiles on the scoreboard court now stay inside each team\'s card in every set — including the fifth set of a best-of-5, where they used to spill out the most.',
            'The small badge showing who was substituted off now sits on the tile\'s corner, so it no longer covers the jersey number.'
        ]
    },
    {
        version: 'v4.31',
        date: 'Nov 16, 2026',
        changes: [
            'Your teams are now remembered. Start a match once, and next time pick the roster, captain, libero and colour from "Saved teams" instead of typing them again.',
            'Save your match rules as a named preset — points, timeouts, substitutions, best of 3 or 5 — and switch between competitions in one tap.',
            'Share a team or a preset as a link. On iPhone, paste the link into "Import a shared link" on the setup screen to bring it into the installed app.'
        ]
    },
    {
        version: 'v4.30',
        date: 'Nov 16, 2026',
        changes: [
            'Undoing the point that won a set now puts that set back exactly as it was — the right team names beside the right scores, plus their timeouts. Before, the names could end up beside the other team\'s score, and the set could be recorded for the wrong team.'
        ]
    },
    {
        version: 'v4.29',
        date: 'Sep 2, 2026',
        changes: [
            'New rules guides: rotation, keeping score, substitutions, the libero, and timeouts. Plain explanations of the things that actually come up mid-match — linked from the welcome page under "Learn the rules".'
        ]
    },
    {
        version: 'v4.28',
        date: 'Sep 2, 2026',
        changes: [
            'The welcome page no longer jumps as it loads — the scoreboard replay now has its space held for it, so the page below stops sliding down under your thumb.'
        ]
    },
    {
        version: 'v4.27',
        date: 'Sep 2, 2026',
        changes: [
            'SpikeSheet now loads about 40 KB lighter, so it opens faster on a phone and on a weak connection at the side of a court. Nothing about how it works has changed.'
        ]
    },
    {
        version: 'v4.26',
        date: 'Sep 2, 2026',
        changes: [
            'Long team names are no longer cut off. The full-time score, the set-by-set table and your match history now wrap the whole name instead of trimming it to "MSBY Black…".',
            'On iPhone and iPad, the "Add to Home Screen" tip now appears once instead of on every visit — including after you have already added it.'
        ]
    },
    {
        version: 'v4.25',
        date: 'Sep 2, 2026',
        changes: [
            'SpikeSheet now opens on a welcome page that explains what it does — but only when no match is running. If a match is in progress, the app still goes straight back to it, exactly as before.',
            'The welcome page shows a live scoreboard replaying the end of a deciding set, so you can see how scoring works before you start.',
            'A banner on that page offers to add SpikeSheet to your home screen, when your browser supports it. Dismiss it once and it stays gone.',
            'Pinch-to-zoom works throughout the app again.',
            'A damaged saved match can no longer strand you: the app discards it and takes you to the welcome page instead.'
        ]
    },
    {
        version: 'v4.24',
        date: 'Aug 10, 2026',
        changes: [
            'Every pop-up can now be used from a keyboard. Tab stays inside the open dialog instead of wandering onto the buttons behind it, and Escape closes most of them.',
            'Escape always means "cancel" — it will never confirm something for you. The Switch Sides notice and the Set Break timer ignore Escape entirely, since their button is the only way forward.',
            'The What\'s New and Match History panels no longer hide their own Close button on a phone held sideways.',
            'Screen readers now announce each pop-up and its title when it opens.'
        ]
    },
    {
        version: 'v4.23',
        date: 'Aug 10, 2026',
        changes: [
            'The app is now called SpikeSheet. Same app, same address — only the name on the door changed.',
            'Nothing else moved: a match in progress, your saved history, team colours, and settings all carry over untouched.'
        ]
    },
    {
        version: 'v4.22',
        date: 'Aug 7, 2026',
        changes: [
            'Added this "What’s new" panel, so you can see what has changed without leaving the app. It lives on the home screen only — the app bar stays out of the way once a match is underway.',
            'Sharing a link to the app now shows a proper title, description, and icon instead of bare text.'
        ]
    },
    {
        version: 'v4.21',
        date: 'Aug 6, 2026',
        changes: [
            'Substitutions now follow the official rulebook: a starter and their substitute are locked to each other for the rest of the set, so a player can no longer be walked around the court by subbing out and back in somewhere else.',
            'New "Substitutions per team per set" match rule in Settings. Leave it blank for unlimited (the default), or set a number — 6 is standard for indoor volleyball. The substitution screen shows how many you have used.',
            'The result screen now shows how long each set took.',
            'Fixed a couple of substitution edge cases involving the libero that could lock the wrong player out of a set.'
        ]
    },
    {
        version: 'v4.20',
        date: 'Aug 5, 2026',
        changes: [
            'Redesigned the match result screen: a big scoreline, a set-by-set box score, and highlight cards for longest run, biggest comeback, lead changes, and more.',
            'Set charts now mark exactly where the longest scoring run happened, and swipe like a carousel on phones instead of shrinking to fit.'
        ]
    },
    {
        version: 'v4.12',
        date: 'Aug 5, 2026',
        changes: [
            'Added a "Match Settings" button on the setup screen and a "Return to Setup" button during rotation setup.',
            'Switching the serving team mid-set now asks for confirmation, to prevent accidental taps.',
            'Smoothed out the timeout countdown so the numbers no longer jitter.'
        ]
    }
];

// ── Feedback (Web3Forms) ──────────────────────────────────────────────────
const WEB3FORMS_ACCESS_KEY = '24f54e6d-d6a5-4b1e-82bf-7952024d7886'; // TODO(owner): paste key from web3forms.com
const WEB3FORMS_ENDPOINT = 'https://api.web3forms.com/submit';

const ANALYTICS_DISABLED = (() => {
    try {
        const h = location.hostname;
        return location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '::1'
            || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h); // a phone opening this computer over Wi-Fi
    } catch (_) { return false; }
})();

function track(name, params) {
    if (ANALYTICS_DISABLED) return;
    try {
        if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
            window.gtag('event', name, Object.assign({ app_version: APP_VERSION }, params || {}));
        }
    } catch (_) {}
}

// ── Share-link intake (v4.31) ──
// Top level, NOT in init(): this must run before init()'s first GA hit. index.html's head gate
// normally strips #share= first (window.__vbShare); this is the fallback, plus the path for a
// link pasted into an already-open tab. The payload carries roster data, so it never reaches GA.
function takeShareFromHash() {
    const h = location.hash;
    if (h.indexOf('#share=') !== 0) return null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
    return h.slice(7);
}
let _pendingShare = typeof window.__vbShare === 'string' ? window.__vbShare : takeShareFromHash();
// popstate comes first, and Google's tag reads the address on it.
for (const type of ['popstate', 'hashchange']) window.addEventListener(type, () => {
    const p = takeShareFromHash(); // in-page anchors fire both
    if (p !== null) handleIncomingShare(p, 'link');
});

// ── Virtual page views (v4.21) ────────────────────────────────────────────────────────
// The app never navigates, so GA4 records exactly ONE page_view per session and attributes
// every second of engagement to it. That makes "which screen gets the most traffic" and
// "which screen holds attention" unanswerable. Sending a virtual page_view whenever a screen
// becomes visible drives GA4's built-in Pages-and-screens report — views AND average
// engagement time per screen — with no timer code of our own, because GA4 attributes its
// automatic engagement measurement to the most recent page_view.
//
// Screen entry points do NOT call trackScreen() directly any more. showScreen() (just below
// trackVisibleScreen) owns both the `hidden` toggling and the page_view, so the two can never
// disagree about which screen is live. What this replaced: ten scattered toggle sites, each
// hand-listing its siblings, plus a separately hand-placed tail call at each entry point.
// To add a screen entry point, call showScreen() — the analytics follow. See its header.
const SCREEN_TITLES = {
    home: 'Home',
    setup: 'Setup',
    rotationSetup: 'Rotation Setup',
    scoreboard: 'Scoreboard',
    matchResult: 'Match Result'
};
// 'home' is FIRST deliberately: trackVisibleScreen() reports the first visible screen in
// this order, and #home is the markup default, so on a fresh load it is the visible one.
const SCREEN_IDS = ['home', 'setup', 'rotationSetup', 'scoreboard', 'matchResult'];
let _currentScreen = null;

// A real path per screen, NOT a '#fragment'. GA4 strips everything after '#' when deriving the
// page-path dimension, so a hash-based location collapses all four screens onto a single row in
// every path-keyed report and landing-page report. Nothing is ever written to location.hash —
// this string is reported to GA4 only, so the URL bar and back button are untouched.
// `isFirst` preserves the landing campaign params on the FIRST virtual pageview only.
// Every page_view previously reported a clean per-screen path with no query string, so
// landing-page and campaign reports keyed on page_location saw nothing. (GA4 may still have
// derived session campaign from the earlier `track('launch')` hit, which gtag stamps with the
// real document.location — so treat this as fixing page_location-keyed reports, not as proof
// that all attribution was lost. Unverified against the live property either way.)
// Later screens stay clean, or the campaign would be re-credited on every screen change.
// Allowlist, not passthrough. Forwarding location.search verbatim would ship whatever a shared
// link happens to carry — `?email=...`, a reset token, a session id — into GA4's page_location,
// which is both a GA4 terms problem and flatly at odds with the homepage FAQ promising that
// nothing leaves the device. Only attribution params travel.
const CAMPAIGN_PARAM = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|ttclid|twclid|igshid|mc_eid|ref|source)$/i;
function campaignQuery() {
    try {
        const keep = new URLSearchParams();
        new URLSearchParams(location.search).forEach((v, k) => {
            if (CAMPAIGN_PARAM.test(k)) keep.append(k, v);
        });
        const s = keep.toString();
        return s ? '?' + s : '';
    } catch (_) { return ''; }
}

function screenUrl(name, isFirst) {
    const base = location.pathname.replace(/index\.html$/, '');
    const path = location.origin + (base.endsWith('/') ? base : base + '/') + name;
    return isFirst ? path + campaignQuery() : path;
}

// The changelog button lives in the app bar but only makes sense on the homepage — mid-match
// it would just be one more thing competing for a referee's attention. trackScreen() already
// fires at every screen's entry point (see below), so it is the single hook that keeps this
// correct on first load, after "Play Again", after "Return to Setup", and after a reload that
// restores straight into rotation setup / the scoreboard / the result screen.
function updateAppBarForScreen(name) {
    const btn = document.getElementById('changelogBtn');
    if (btn) btn.style.display = (name === 'home' || name === 'setup') ? '' : 'none';
}

function trackScreen(name) {
    // Dedupe. Several flows hide and re-show the SAME screen — showSetBreakModal() /
    // closeSetBreakModal() do it to the scoreboard every set break — and each of those would
    // otherwise land as a fresh page_view, inflating views and chopping engagement time into
    // meaningless slices.
    if (name === _currentScreen) return;
    // Captured BEFORE the assignment below: null means nothing has been reported yet, i.e. this
    // is the landing hit and the one that must carry the campaign query string.
    const isFirst = _currentScreen === null;
    _currentScreen = name;
    updateAppBarForScreen(name);

    const page_title = SCREEN_TITLES[name] || name;
    const page_location = screenUrl(name, isFirst);

    // gtag('set', ...) BEFORE the event, deliberately. Event-scoped params apply only to their
    // own event, so without this GA4's automatic user_engagement hits — the ones that actually
    // carry engagement_time_msec — would keep reporting the bare landing URL, and per-screen
    // dwell time (the entire point of this change) would pool onto one row. `set` params are
    // inherited by every subsequent hit, which is what makes the attribution follow the screen.
    if (!ANALYTICS_DISABLED) {
        try {
            if (typeof window.gtag === 'function') window.gtag('set', { page_title, page_location });
        } catch (_) {}
    }

    track('page_view', { page_title, page_location });
}

// Reports whichever screen actually ended up visible. Since showScreen() landed, every screen
// transition reports for itself, and routeInitialScreen() calls showScreen() on BOTH of its
// branches — so as of the homepage there is no longer any entry path this is load-bearing for.
// Kept as a pure safety net: nothing structurally stops a future path from un-hiding a screen
// directly, and the trackScreen dedupe makes a redundant call free.
function trackVisibleScreen() {
    const visible = SCREEN_IDS.find(id => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
    });
    if (visible) trackScreen(visible);
}

// ── The screen router ─────────────────────────────────────────────────────────────────
// The four screens used to be toggled at ten scattered sites, each hand-listing which siblings
// to hide. Two bugs shipped from a site forgetting one, both the same class: a screen was shown
// without #setup being hidden, and since #setup carries no `hidden` class in the markup it is
// the default-visible screen, so the entire setup form rendered ABOVE the real screen.
//   - v4.20: reloading onto the result screen (restoreSavedMatch's matchOver branch).
//   - through v4.20: reloading into set-2 rotation setup (~1400px below the fold).
// showScreen() makes "exactly one screen visible" structural instead of a convention that each
// site re-implements, and folds in the page_view so the analytics cannot drift from the DOM.
//
// Modals are OUT of scope: they overlay screens, and the v4.24 MutationObserver system owns
// them. Do not route modal visibility through here.
//
// ONE deliberate omission, marked at the site: showSetBreakModal() hides #scoreboard as a modal
// backdrop without showing any screen, so ZERO screens are visible during a set break, by
// design. It has no target screen and must not become a showScreen() call.
//
// Keep the `if (el)` guard. It is unreachable today — every SCREEN_IDS entry exists in
// index.html — and is there so SCREEN_IDS *may* name a screen a given page lacks; it mirrors the
// same guard in trackVisibleScreen above. Don't remove it as dead code.
function showScreen(name) {
    SCREEN_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', id !== name);
    });
    // A new screen opens at its top. Not on load, where the browser restores the place, nor on an undo,
    // which shows the scoreboard again.
    if (document.body.dataset.screen && document.body.dataset.screen !== name) window.scrollTo(0, 0);
    // Screen-scoped CSS hook. #home needs it because .container caps at 800px and carries
    // app-bar top padding, both wrong for a full-width homepage — CSS collapses .container
    // on home rather than restructuring the markup the other four screens live in.
    document.body.dataset.screen = name;
    applyUi(); // a match from before v5.0 may just have ended
    // The demo owns real timers and an IntersectionObserver, so showScreen() owns its
    // lifecycle: lazily built the first time #home is shown (init() is idempotent, so
    // re-showing home is free, and a user who never sees home never builds its DOM), and
    // paused on the way anywhere else so nothing ticks behind the scoreboard.
    // try/catch because this is decorative and showScreen() is not: a throw in the demo would
    // otherwise abort the router mid-flight, skipping trackScreen() and — on the entry path —
    // routeInitialScreen()'s data-entry removal, which strands the user on a blank page.
    if (window.homeDemo) {
        try {
            if (name === 'home') {
                window.homeDemo.init(document.getElementById('homeDemoRoot'));
                window.homeDemo.start();
            } else {
                window.homeDemo.pause();
            }
        } catch (_) { /* a broken hero animation must never cost you the app */ }
    }
    // v4.26: the iOS install banner reveals HERE rather than in initHome(), because it writes a
    // permanent one-time flag and initHome() runs before this router knows where the load lands
    // — see initInstallBanner(). Same try/catch reasoning as the demo above: a banner must never
    // cost the user the router.
    if (name === 'home' && _revealIosInstallBanner) {
        try { _revealIosInstallBanner(); } catch (_) { /* an install nudge is never load-bearing */ }
    }
    trackScreen(name);
}

window.addEventListener('error', e => {
    track('js_error', {
        message: String(e.message || '').slice(0, 200),
        source: String(e.filename || '').slice(0, 100).replace(/^.*\//, ''),
        line: e.lineno || 0
    });
});
window.addEventListener('unhandledrejection', e => {
    const r = e && e.reason;
    track('js_promise_rejection', {
        reason: String((r && (r.message || r)) || '').slice(0, 200)
    });
});

// ── SoundFX ───────────────────────────────────────────────────────────────
// Synthesized referee pea-whistle: square-wave carrier ~2300 Hz + 38 Hz
// sine LFO modulating frequency ±220 Hz. No audio files — no APP_SHELL change.
const SoundFX = (() => {
    let ctx = null;
    function unlock() {
        try {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === 'suspended') ctx.resume();
        } catch (_) {}
    }
    function blast(t0, dur) {
        const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = 2300;
        const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 38;
        const lfoGain = ctx.createGain(); lfoGain.gain.value = 220;
        lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.25, t0 + 0.015);
        g.gain.setValueAtTime(0.25, Math.max(t0 + 0.015, t0 + dur - 0.05));
        g.gain.linearRampToValueAtTime(0, t0 + dur);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(t0); lfo.start(t0);
        osc.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
    }
    const PATTERNS = {
        timeoutEnd: [[0, 0.35]],
        techTimeout: [[0, 0.35]],
        setEnd:     [[0, 0.3], [0.45, 0.45]],
        matchEnd:   [[0, 0.25], [0.35, 0.25], [0.7, 0.9]]
    };
    function play(name) {
        if (!settings.sound) return;
        unlock();
        if (!ctx || ctx.state !== 'running') return; // load-bearing on iOS — never throws
        const t = ctx.currentTime + 0.02;
        (PATTERNS[name] || []).forEach(([off, dur]) => blast(t + off, dur));
    }
    return { unlock, play };
})();

// ── Wake Lock ─────────────────────────────────────────────────────────────
let _wakeLock = null;
let _wakeLockPending = false;
async function acquireWakeLock() {
    if (!settings.keepAwake || !('wakeLock' in navigator)) return;
    if (_wakeLock || _wakeLockPending) return;
    _wakeLockPending = true;
    try {
        _wakeLock = await navigator.wakeLock.request('screen');
        _wakeLock.addEventListener('release', () => { _wakeLock = null; });
        if (!matchIsLive()) releaseWakeLock(); // the match ended while this was pending
    } catch (_) {
        _wakeLock = null;
    } finally {
        _wakeLockPending = false;
    }
}
function releaseWakeLock() {
    try { if (_wakeLock) _wakeLock.release(); } catch (_) {}
    _wakeLock = null;
}
function matchIsLive() { return state.matchStarted && !state.matchOver; }

// ── The two looks (v5.0) ──
// court.css restyles the whole app and guides; the original look is styles.css alone. A match saved before
// v5.0 has no courtUi and keeps the original until it ends. index.html applies the same rule before first paint.
// A cached page from before v5.0 has no court.css, so it is always the original.
const classicOn = () => !document.getElementById('courtCss') || settings.classicUi || (matchIsLive() && !state.courtUi);
const NEW_LOOK_KEY = 'vb-new-look-seen';
let _tellNewLook = false; // set in init(), for someone who used the app before v5.0
function newLookTold() {
    _tellNewLook = false;
    try { localStorage.setItem(NEW_LOOK_KEY, '1'); } catch (_) {}
}
function applyUi() {
    const css = document.getElementById('courtCss'), classic = classicOn();
    if (!css) return; // the page is older than this file
    css.media = classic ? 'not all' : 'screen';
    document.querySelector('meta[name="theme-color"]').content = classic ? '#071545' : '#10292d';
    updateTeamColors();
    // Never over another message: it may be the only warning that a match was not kept. The next screen asks again.
    if (classic || !_tellNewLook || _pendingShare !== null || document.getElementById('appNotice').classList.contains('is-on')) return;
    newLookTold();
    showNotice('SpikeSheet has a new look. The original is in Settings.', () => {
        chooseLook(true);
        track('settings_changed', { setting: 'classicUi', value: 'true' });
    });
}
function chooseLook(classic) {
    newLookTold();
    settings.classicUi = classic;
    saveSettings();
    if (matchIsLive()) { state.courtUi = true; saveState(); }
    applyUi();
    syncSettingsInputs();
}

function getDisplayMode() {
    try {
        if (window.matchMedia('(display-mode: standalone)').matches) return 'standalone';
        if (window.matchMedia('(display-mode: minimal-ui)').matches) return 'minimal-ui';
        if (window.matchMedia('(display-mode: fullscreen)').matches) return 'fullscreen';
        if (window.navigator.standalone) return 'standalone-ios';
    } catch (_) {}
    return 'browser';
}

let _vitalsReported = false;
let _cls = 0;
let _inp = 0;
function reportWebVitals() {
    if (_vitalsReported) return;
    _vitalsReported = true;
    track('web_vital', { metric: 'CLS', value: Math.round(_cls * 1000) });
    if (_inp > 0) track('web_vital', { metric: 'INP', value: Math.round(_inp) });
}
function initWebVitals() {
    if (typeof PerformanceObserver === 'undefined') return;
    try {
        new PerformanceObserver(list => {
            const entries = list.getEntries();
            const lcp = entries[entries.length - 1];
            if (lcp) track('web_vital', { metric: 'LCP', value: Math.round(lcp.startTime) });
        }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch (_) {}
    try {
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) _cls += entry.value;
            }
        }).observe({ type: 'layout-shift', buffered: true });
    } catch (_) {}
    try {
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (entry.interactionId && entry.duration > _inp) _inp = entry.duration;
            }
        }).observe({ type: 'event', buffered: true, durationThreshold: 40 });
    } catch (_) {}
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') reportWebVitals();
    });
    window.addEventListener('pagehide', reportWebVitals);
}

// One coercion for vb-settings and for rule presets / share links (sanitizeRules), so a preset
// can never hold a value loadSettings() would reject. undefined = invalid → caller keeps default.
// matchType runs first: it has no SETTINGS_RANGES entry, so parseInt would let 4 through.
function coerceSettingValue(key, raw) {
    if (key === 'matchType') return raw === 5 || raw === '5' ? 5 : 3;
    if (typeof DEFAULT_SETTINGS[key] === 'boolean') return !!raw;
    if (raw === null && NULLABLE_SETTINGS.has(key)) return null;
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) return undefined;
    const range = SETTINGS_RANGES[key];
    return range ? Math.min(range[1], Math.max(range[0], n)) : n;
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) { settings = { ...DEFAULT_SETTINGS }; return; }
        const parsed = JSON.parse(raw);
        const next = { ...DEFAULT_SETTINGS };
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
            if (!(key in parsed)) continue; // missing → keep default (`in` throws on a primitive → catch)
            const v = coerceSettingValue(key, parsed[key]);
            if (v !== undefined) next[key] = v;
        }
        settings = next;
    } catch (_) { settings = { ...DEFAULT_SETTINGS }; }
}

function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {}
}

// Pick the rule keys from current settings into a fresh, match-frozen object.
function snapshotRules() {
    const out = {};
    for (const key of RULE_KEYS) out[key] = settings[key];
    return out;
}

// Active rules for the in-progress match; defensive fallback if state.rules
// was never snapshotted (e.g. legacy state restored without migration).
function getRules() {
    return state.rules || snapshotRules();
}

// ── Settings modal ───────────────────────────────────────────────────────
function openSettingsModal() {
    syncSettingsInputs();
    const note = document.getElementById('settingsRuleNote');
    note.classList.toggle('hidden', !(state.matchStarted && !state.matchOver));
    document.getElementById('settingsModal').classList.remove('hidden');
    track('settings_open');
}

function closeSettingsModal() {
    document.getElementById('settingsModal').classList.add('hidden');
}

// ── Feedback modal ───────────────────────────────────────────────────────
function openFeedbackModal() {
    document.getElementById('feedbackModal').classList.remove('hidden');
    track('feedback_open');
    const statusEl = document.getElementById('feedbackStatus');
    if (statusEl) { statusEl.className = 'feedback-status hidden'; statusEl.textContent = ''; }
    updateFeedbackOnlineState();
}

function closeFeedbackModal() {
    document.getElementById('feedbackModal').classList.add('hidden');
    // Intentionally keep form contents on cancel per spec.
}

function updateFeedbackOnlineState() {
    const submitBtn = document.getElementById('submitFeedback');
    const statusEl = document.getElementById('feedbackStatus');
    if (!submitBtn || !statusEl) return;

    if (!navigator.onLine) {
        submitBtn.disabled = true;
        statusEl.textContent = "You're offline — connect to the internet to send feedback.";
        statusEl.className = 'feedback-status'; // info styling (no error/success modifier)
        statusEl.classList.remove('hidden');
    } else {
        submitBtn.disabled = false;
        // Only hide the status if it was showing the offline notice.
        // Don't clobber a success/error result that's currently visible.
        if (statusEl.textContent === "You're offline — connect to the internet to send feedback.") {
            statusEl.classList.add('hidden');
            statusEl.textContent = '';
        }
    }
}

async function submitFeedback(e) {
    e.preventDefault();

    const form = document.getElementById('feedbackForm');
    const messageInput = document.getElementById('feedbackMessage');
    const emailInput = document.getElementById('feedbackEmail');
    const botcheck = document.getElementById('feedbackBotcheck');
    const statusEl = document.getElementById('feedbackStatus');
    const submitBtn = document.getElementById('submitFeedback');

    const message = messageInput.value.trim();
    const email = emailInput.value.trim();
    const category = (form.querySelector('input[name="feedbackCategory"]:checked') || {}).value || 'other';

    // Clear previous status
    statusEl.className = 'feedback-status hidden';
    statusEl.textContent = '';

    // Validate message
    if (!message) {
        statusEl.textContent = 'Please enter a message before sending.';
        statusEl.className = 'feedback-status error';
        statusEl.classList.remove('hidden');
        messageInput.focus();
        return;
    }

    // Validate email if provided
    if (email && !emailInput.checkValidity()) {
        statusEl.textContent = 'Please enter a valid email address, or leave it blank.';
        statusEl.className = 'feedback-status error';
        statusEl.classList.remove('hidden');
        emailInput.focus();
        return;
    }

    // Honeypot check: bot filled the hidden checkbox — fake success, no network call
    if (botcheck.checked) {
        statusEl.textContent = 'Thanks — feedback sent!';
        statusEl.className = 'feedback-status success';
        statusEl.classList.remove('hidden');
        messageInput.value = '';
        setTimeout(() => closeFeedbackModal(), 1500);
        return;
    }

    // Submit to Web3Forms
    submitBtn.disabled = true;
    statusEl.textContent = 'Sending…';
    statusEl.className = 'feedback-status';
    statusEl.classList.remove('hidden');

    try {
        const res = await fetch(WEB3FORMS_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({
                access_key: WEB3FORMS_ACCESS_KEY,
                subject: `[SpikeSheet] ${category} feedback`,
                from_name: 'SpikeSheet PWA',
                category,
                message,
                email: email || undefined,
                botcheck: false,
                app_version: APP_VERSION,
                display_mode: getDisplayMode(),
                user_agent: navigator.userAgent.slice(0, 200)
            })
        });

        const data = await res.json().catch(() => ({}));

        if (res.ok && data.success) {
            track('feedback_submit', { category, has_email: !!email });
            statusEl.textContent = 'Thanks — feedback sent!';
            statusEl.className = 'feedback-status success';
            statusEl.classList.remove('hidden');
            messageInput.value = ''; // clear message; keep email
            submitBtn.disabled = false;
            setTimeout(() => closeFeedbackModal(), 1500);
        } else {
            track('feedback_error', { reason: `http_${res.status}` });
            statusEl.textContent = "Couldn’t send — please try again.";
            statusEl.className = 'feedback-status error';
            statusEl.classList.remove('hidden');
            submitBtn.disabled = false;
        }
    } catch (_) {
        track('feedback_error', { reason: 'network' });
        statusEl.textContent = "Couldn’t send — please try again.";
        statusEl.className = 'feedback-status error';
        statusEl.classList.remove('hidden');
        submitBtn.disabled = false;
    }
}

function syncSettingsInputs() {
    document.querySelectorAll('#settingsModal [data-setting]').forEach(input => {
        const key = input.dataset.setting;
        if (input.type === 'checkbox') {
            input.checked = key === 'classicUi' ? classicOn() : !!settings[key];
        } else {
            // `?? ''` explicitly: substitutionsPerSet is the first setting that can be null,
            // and an empty field is what "unlimited" looks like. Don't rely on the DOM's
            // null-to-empty coercion — it renders undefined as the string "undefined".
            input.value = settings[key] ?? '';
        }
    });

    // Disable keepAwake toggle on browsers that don't support the Screen Wake Lock API
    const keepAwakeInput = document.getElementById('setKeepAwake');
    if (keepAwakeInput) {
        const supported = 'wakeLock' in navigator;
        keepAwakeInput.disabled = !supported;
        let hint = document.getElementById('keepAwakeUnsupportedHint');
        if (!supported) {
            if (!hint) {
                hint = document.createElement('span');
                hint.id = 'keepAwakeUnsupportedHint';
                hint.className = 'settings-hint';
                hint.textContent = 'Not supported in this browser';
                keepAwakeInput.insertAdjacentElement('afterend', hint);
            }
            hint.classList.remove('hidden');
        } else if (hint) {
            hint.classList.add('hidden');
        }
    }
}

function onSettingChange(input) {
    const key = input.dataset.setting;
    if (input.type === 'checkbox') {
        settings[key] = !!input.checked;
        if (key === 'classicUi') chooseLook(settings.classicUi);
        if (key === 'keepAwake') {
            if (settings.keepAwake && state.matchStarted && !state.matchOver) {
                acquireWakeLock();
            } else if (!settings.keepAwake) {
                releaseWakeLock();
            }
        }
    } else {
        const raw = String(input.value).trim();
        if (raw === '' && NULLABLE_SETTINGS.has(key)) {
            // Clearing the field is a real choice ("unlimited"), not invalid input.
            settings[key] = null;
            input.value = '';
        } else {
            const n = parseInt(raw, 10);
            const range = SETTINGS_RANGES[key];
            if (Number.isNaN(n)) {
                input.value = settings[key] ?? ''; // invalid → revert (null renders as empty)
                return;
            }
            const clamped = range ? Math.min(range[1], Math.max(range[0], n)) : n;
            settings[key] = clamped;
            input.value = clamped; // reflect clamping back to the field
        }
    }
    saveSettings();
    refreshPresetUI();
    track('settings_changed', { setting: key, value: String(settings[key]) });
}

let _saveWarned = false; // once per page load: saveState() runs on every tap
function saveState() {
    try {
        const payload = { _schema: STORAGE_SCHEMA, state, rotationSetup: { ...rotationSetupState } };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {
        if (_saveWarned) return;
        _saveWarned = true;
        showNotice('Match can’t be saved: storage full or blocked. Keep the app open.');
    }
}

// Extension point for schema upgrades. Add a case per version step.
// Each call must advance _schema by exactly one step (fromVersion → fromVersion+1).
// Return the upgraded payload { _schema, state, rotationSetup } or null to discard.
function migrate(saved, fromVersion) {
    if (fromVersion === 2) {
        const st = saved.state || {};
        // Hardcoded v2-era values — do NOT use DEFAULT_SETTINGS here; a v2 match
        // was definitionally played under the old fixed constants.
        st.rules = {
            timeoutDuration: 30, timeoutsPerSet: 2, technicalTimeouts: false,
            setBreakDuration: 180, regularSetPoints: 25, finalSetPoints: 15
        };
        st.techTimeoutsFired = [];
        return { _schema: 3, state: st, rotationSetup: saved.rotationSetup || null };
    }
    if (fromVersion === 3) {
        // v4.21 — Tasks 1, 9 and 10 all add persisted state; one bump covers all three.
        const st = saved.state || {};
        st.team1SubPairs = [];
        st.team2SubPairs = [];
        st.currentSetStartedAt = null;   // v3 never recorded it; the set's duration stays hidden
        // A v3 match was definitionally played with no substitution limit — same reasoning as
        // the hardcoded v2-era constants above. getRules() reads `== null` so an absent key
        // would also fail open, but seed it explicitly so the snapshot states its own rules.
        if (st.rules) st.rules.substitutionsPerSet = null;
        // Undo snapshots are hand-maintained field lists; seed the new fields in the ones
        // already on the stack or an undo into a v3 point would restore `undefined`.
        (Array.isArray(st.pointHistory) ? st.pointHistory : []).forEach(snap => {
            snap.team1SubPairs = [];
            snap.team2SubPairs = [];
            snap.currentSetStartedAt = null;
        });
        return { _schema: 4, state: st, rotationSetup: saved.rotationSetup || null };
    }
    if (fromVersion === 4) {
        // v4.33: undo steps hold list lengths instead of copies of the lists, and undo restores
        // every field they hold. Up to v4.32 a timeout was not an undo step, so a step from the
        // current set takes the live per-set values: undoing an old point must not refund one.
        const st = saved.state || {};
        (Array.isArray(st.pointHistory) ? st.pointHistory : []).forEach(snap => {
            snap.nSets = (snap.setHistory || []).length;
            snap.nPts = (snap.currentSetPoints || []).length;
            snap.nLog = 0;
            delete snap.setHistory;
            delete snap.currentSetPoints;
            const live = snap.currentSet === st.currentSet;
            if (live || typeof snap.team1Timeouts !== 'number') { // absent before v4.30
                snap.team1Timeouts = st.team1Timeouts;
                snap.team2Timeouts = st.team2Timeouts;
                snap.firstServer = st.firstServer;
            }
            if (live) snap.techTimeoutsFired = [...(st.techTimeoutsFired || [])];
            else if (!Array.isArray(snap.techTimeoutsFired)) {
                snap.techTimeoutsFired = TECH_TIMEOUT_THRESHOLDS.filter(t => t <= Math.max(snap.team1Score, snap.team2Score));
            }
        });
        // v4.32 changed the names' sides at a set break but left both lineups where they were. Up to
        // the first action of a set, a confirmed lineup still equals the starting one: if not, this
        // was saved in the break. Blank them, and restore asks for lineups.
        if (st.hasRotation && st.currentSet > 1 && !(st.currentSetPoints || []).length
                && [1, 2].every(n => !Object.keys(st[`team${n}Subs`] || {}).length)
                && [1, 2].some(n => String(st[`team${n}Rotation`]) !== String(st[`lastStartingRotation${n}`]))) {
            st.team1Rotation = [];
            st.team2Rotation = [];
        }
        st.log = [];
        st.partial = true;
        return { _schema: 5, state: st, rotationSetup: saved.rotationSetup || null };
    }
    return null;
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        let cur = JSON.parse(raw);
        while (cur?._schema !== STORAGE_SCHEMA) {
            const next = migrate(cur, cur?._schema);
            if (!next || next._schema === cur._schema) { clearState(); return null; }
            cur = next;
        }
        return { state: cur.state || null, rotationSetup: cur.rotationSetup || null };
    } catch (_) { return null; }
}

function clearState() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
}

function saveMatchToHistory(matchData) {
    if (!writeHistory([matchData, ...loadMatchHistory()].slice(0, HISTORY_MAX))) {
        showNotice('This match can’t be kept in Match History: storage full or blocked. Export its sheet now.');
    }
}

// When storage is full, the oldest match sheets go first; the results stay.
function writeHistory(history) {
    history.slice(HISTORY_RECORDS).forEach(entry => { delete entry.record; });
    for (;;) {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
            return true;
        } catch (_) {
            const oldest = history.filter(entry => entry.record).pop();
            if (!oldest) return false;
            delete oldest.record;
        }
    }
}

function loadMatchHistory() {
    try {
        const raw = localStorage.getItem(HISTORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
}

function initDragAndDrop() {
    if (_dndInitialized) return;
    _dndInitialized = true;
    const container = document.getElementById('rotationSetup');
    let ghost = null;
    let dragSource = null;
    let dragTeam = null;
    let dragFromPos = null;
    let didMove = false;
    let startX = 0;
    let startY = 0;
    let activePointerId = null;
    let suppressNextClick = false;

    function getRotation(team) {
        return team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;
    }

    function getPlayerAt(team, pos) { return getRotation(team)[pos] || null; }

    function setPlayer(team, pos, player) {
        getRotation(team)[pos] = player;
    }

    function clearPlayer(team, pos) {
        getRotation(team)[pos] = null;
    }

    function refreshUI(team) {
        updateAvailablePlayers(team);
        updateRotationSetupDisplay();
    }

    function createGhost(el) {
        const { width, height } = el.getBoundingClientRect(); // on <body> the grid no longer sizes it
        ghost = el.cloneNode(true);
        ghost.style.cssText = `width:${width}px;height:${height}px;position:fixed;pointer-events:none;z-index:9999;opacity:0.85;transform:scale(1.15);transition:none;`;
        document.body.appendChild(ghost);
    }

    function moveGhost(x, y) {
        if (!ghost) return;
        const r = ghost.getBoundingClientRect();
        ghost.style.left = `${x - r.width / 2}px`;
        ghost.style.top = `${y - r.height / 2}px`;
    }

    function removeGhost() {
        if (ghost) { ghost.remove(); ghost = null; }
        document.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
    }

    function getDropTarget(x, y) {
        if (!ghost) return null;
        ghost.style.display = 'none';
        const el = document.elementFromPoint(x, y);
        ghost.style.display = '';
        if (!el) return null;
        return el.closest('.rotation-setup-pos') || el.closest('.available-player');
    }

    container.addEventListener('pointerdown', e => {
        suppressNextClick = false;
        const src = e.target.closest('.available-player:not(.used), .rotation-setup-pos');
        if (!src) return;
        const team = parseInt(src.dataset.team);
        if (!team) return;

        const isPos = src.classList.contains('rotation-setup-pos');
        const fromPos = isPos ? parseInt(src.dataset.pos) : null;
        if (isPos && !getRotation(team)[fromPos]) return;

        dragSource = src;
        dragTeam = team;
        dragFromPos = fromPos;
        didMove = false;
        startX = e.clientX;
        startY = e.clientY;
        activePointerId = e.pointerId;
        src.setPointerCapture(e.pointerId);
        createGhost(src);
        moveGhost(e.clientX, e.clientY);
        src.classList.add('dragging');
        e.preventDefault();
    }, { passive: false });

    container.addEventListener('pointermove', e => {
        if (!dragSource || e.pointerId !== activePointerId) return;
        // A click or tap is never perfectly still. Under 8px it is not a drag yet.
        if (!didMove && Math.hypot(e.clientX - startX, e.clientY - startY) < 8) return;
        didMove = true;
        moveGhost(e.clientX, e.clientY);

        document.querySelectorAll('.drop-hint').forEach(el => el.classList.remove('drop-hint'));
        const target = getDropTarget(e.clientX, e.clientY);
        if (target && target.classList.contains('rotation-setup-pos') && parseInt(target.dataset.team) === dragTeam) {
            target.classList.add('drop-hint');
        }
    });

    container.addEventListener('pointerup', e => {
        if (!dragSource || e.pointerId !== activePointerId) return;
        dragSource.classList.remove('dragging');

        if (!didMove) {
            removeGhost();
            dragSource = null;
            return;
        }

        suppressNextClick = true;

        const target = getDropTarget(e.clientX, e.clientY);
        removeGhost();

        if (target && target.classList.contains('rotation-setup-pos')) {
            const targetTeam = parseInt(target.dataset.team);
            const targetPos = parseInt(target.dataset.pos);

            if (targetTeam === dragTeam) {
                const player = dragFromPos !== null
                    ? getPlayerAt(dragTeam, dragFromPos)
                    : dragSource.dataset.player;

                if (player) {
                    const displaced = getPlayerAt(dragTeam, targetPos);
                    setPlayer(dragTeam, targetPos, player);
                    if (dragFromPos !== null) {
                        // Slot-to-slot: put displaced player back in source slot
                        setPlayer(dragTeam, dragFromPos, displaced);
                    }
                    refreshUI(dragTeam);
                    saveState();
                }
            }
        }

        dragSource = null;
        dragTeam = null;
        dragFromPos = null;
        activePointerId = null;
    });

    container.addEventListener('pointercancel', () => {
        if (dragSource) dragSource.classList.remove('dragging');
        removeGhost();
        dragSource = null;
        dragTeam = null;
        dragFromPos = null;
        activePointerId = null;
    });

    container.addEventListener('click', e => {
        if (!suppressNextClick) return;
        suppressNextClick = false;
        if (e.detail && e.target.closest('.rotation-setup-pos, .available-player')) { // detail 0: a key press
            e.stopPropagation();
        }
    }, true);
}

function hexToRgb(hex) {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    const v = parseInt(h, 16);
    return `${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}`;
}

function applyTeamColors(c1, c2) {
    const root = document.documentElement.style;
    root.setProperty('--team1-color', c1);
    root.setProperty('--team1-rgb', hexToRgb(c1));
    root.setProperty('--team2-color', c2);
    root.setProperty('--team2-rgb', hexToRgb(c2));
    document.getElementById('team1Color').value = c1;
    document.getElementById('team2Color').value = c2;
    updateTeamColors();
    try { localStorage.setItem('vb-team-colors', JSON.stringify({ c1, c2 })); } catch (_) {}
    const clash = document.getElementById('colorClashNote');
    if (clash) {
        const wasHidden = clash.classList.contains('hidden');
        const same = c1.toLowerCase() === c2.toLowerCase();
        clash.classList.toggle('hidden', !same);
        if (same && wasHidden) announce(clash.textContent);
    }
}

// #rotation1/#rotation2 are panels INSIDE #scoreboard, not screens: showScreen() never touches them.
function showScoreboard() {
    showScreen('scoreboard');
    for (const id of ['rotation1', 'rotation2']) {
        document.getElementById(id).classList.toggle('hidden', !state.hasRotation);
    }
    askFirstServe();
}

function restoreSavedMatch() {
    const loaded = loadState();
    if (!loaded) return false;
    const { state: saved, rotationSetup: savedRS } = loaded;

    Object.assign(state, saved);

    // matchStarted covers no-jersey matches; team1Players.length covers old saves from jersey matches
    const inProgress = state.matchStarted || state.team1Players.length > 0;

    let onScoreboard = false;

    if (state.matchOver) {
        // Route BEFORE endMatch(), not just via the showScreen() inside it. endMatch() reads
        // state.setHistory (two reduces) before it gets there, and loadState() does no field
        // validation — externally corrupted storage throws in those reduces, and then nothing
        // has hidden #setup, which carries no `hidden` class in the markup. Without this line
        // the throw leaves the setup form as the ONLY visible screen with #matchResult still
        // hidden — the v4.20 bug's shape — so the hide stays unconditional here. endMatch()'s own
        // showScreen('matchResult') then dedupes via _currentScreen, so exactly one page_view
        // still fires.
        //
        // Deliberately NOT fixed by hoisting showScreen() to the top of endMatch(): on the live
        // path that would move the page_view ahead of track('match_complete'), re-attributing
        // that event from the scoreboard URL to the result URL.
        showScreen('matchResult');
        endMatch({ fromRestore: true });
    } else if (!inProgress) {
        return false;
    } else if (state.team1Players.length > 0 && state.hasRotation && (!Array.isArray(state.team1Rotation) || state.team1Rotation.length === 0) && !state.matchStarted) {
        // reloaded mid-first-set rotation setup
        _restoredRotationSetup = savedRS || null;
        showRotationSetup();
        return true;
    } else if (state.hasRotation && state.team1Rotation.length === 6) {
        showScoreboard();
        updateDisplay();
        onScoreboard = true;
    } else if (state.hasRotation) {
        _restoredRotationSetup = savedRS || null;
        showNewSetRotationSetup();
    } else {
        showScoreboard();
        updateDisplay();
        onScoreboard = true;
    }

    if (onScoreboard && !state.matchOver && !state.deciderSideSwitched
            && isDeciderSet()
            && (state.team1Score >= deciderSwitchPoint() || state.team2Score >= deciderSwitchPoint())) {
        showDeciderSwitchModal();
    }

    if (matchIsLive()) acquireWakeLock();

    return true;
}

function init() {
    loadSettings();
    try {
        _tellNewLook = !localStorage.getItem(NEW_LOOK_KEY)
            && [SETTINGS_KEY, STORAGE_KEY, HISTORY_KEY, SAVED_TEAMS_KEY, 'vb-team-colors'].some(k => localStorage.getItem(k));
    } catch (_) {}
    if (!_tellNewLook) newLookTold();
    track('launch', { display_mode: getDisplayMode(), online: navigator.onLine });
    initWebVitals();
    window.addEventListener('appinstalled', () => {
        track('pwa_installed');
        // The offer is spent. Hide it and remember, so a browser tab left open next to the
        // freshly installed app does not keep advertising an install.
        const b = document.getElementById('homeInstall');
        if (b) b.classList.add('hidden');
        try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
    });

    // Restore saved team colors
    try {
        const saved = JSON.parse(localStorage.getItem('vb-team-colors') || 'null');
        if (saved) applyTeamColors(saved.c1, saved.c2);
    } catch (_) {}

    document.getElementById('team1Color').addEventListener('input', e => {
        const c2 = getComputedStyle(document.documentElement).getPropertyValue('--team2-color').trim();
        applyTeamColors(e.target.value, c2);
    });
    document.getElementById('team2Color').addEventListener('input', e => {
        const c1 = getComputedStyle(document.documentElement).getPropertyValue('--team1-color').trim();
        applyTeamColors(c1, e.target.value);
    });
    document.querySelectorAll('.color-swatch').forEach(btn => {
        btn.addEventListener('click', e => {
            const team = e.currentTarget.dataset.team;
            const color = e.currentTarget.dataset.color;
            if (team === '1') {
                const c2 = getComputedStyle(document.documentElement).getPropertyValue('--team2-color').trim();
                applyTeamColors(color, c2);
            } else {
                const c1 = getComputedStyle(document.documentElement).getPropertyValue('--team1-color').trim();
                applyTeamColors(c1, color);
            }
            track('color_swatch_used', { team: parseInt(team), color });
        });
    });

    document.getElementById('startMatch').addEventListener('click', startMatch);
    document.getElementById('shareResult').addEventListener('click', shareResult);
    document.getElementById('playAgain').addEventListener('click', resetToSetup);
    document.getElementById('undoPoint').addEventListener('click', undoLastAction);
    // `?.`: for up to 10 minutes after a deploy, a browser can pair this file with the previous index.html.
    // Hidden in the markup: for one load after an update, the new page can run with the previous
    // app.js, which would show these and do nothing.
    [['undoMatchPoint', undoLastAction], ['undoSetPoint', undoFromSetBreak]].forEach(([id, fn]) => {
        const btn = document.getElementById(id);
        btn?.addEventListener('click', fn);
        btn?.classList.remove('hidden');
    });
    document.getElementById('historyBtn').addEventListener('click', () => { track('history_open'); showHistoryModal(); });
    document.getElementById('closeHistory').addEventListener('click', closeHistoryModal);
    document.getElementById('historyModal').addEventListener('click', e => {
        if (e.target === document.getElementById('historyModal')) closeHistoryModal();
    });
    updateHistoryButton();

    // Changelog modal
    document.getElementById('changelogBtn').addEventListener('click', openChangelogModal);
    document.getElementById('closeChangelog').addEventListener('click', closeChangelogModal);
    document.getElementById('changelogModal').addEventListener('click', e => {
        if (e.target === document.getElementById('changelogModal')) closeChangelogModal();
    });

    // Feedback modal
    document.getElementById('feedbackBtn').addEventListener('click', openFeedbackModal);
    document.getElementById('cancelFeedback').addEventListener('click', closeFeedbackModal);
    document.getElementById('feedbackModal').addEventListener('click', e => {
        if (e.target === document.getElementById('feedbackModal')) closeFeedbackModal();
    });
    document.getElementById('feedbackForm').addEventListener('submit', submitFeedback);
    window.addEventListener('online', updateFeedbackOnlineState);
    window.addEventListener('offline', updateFeedbackOnlineState);

    // Settings modal
    document.getElementById('settingsBtn').addEventListener('click', openSettingsModal);
    document.getElementById('closeSettings').addEventListener('click', closeSettingsModal);
    document.getElementById('settingsModal').addEventListener('click', e => {
        if (e.target === document.getElementById('settingsModal')) closeSettingsModal();
    });
    document.getElementById('resetSettings').addEventListener('click', () => {
        settings = { ...DEFAULT_SETTINGS };
        saveSettings();
        applyUi();
        syncSettingsInputs();
        setMatchTypeRadio(settings.matchType); // A3
        refreshPresetUI();
        if (settings.keepAwake && matchIsLive()) acquireWakeLock();
        track('settings_reset');
    });
    document.querySelectorAll('#settingsModal [data-setting]').forEach(input => {
        input.addEventListener('change', () => onSettingChange(input));
    });

    document.querySelectorAll('.btn-score').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const team = parseInt(e.target.dataset.team);
            addPoint(team);
        });
    });

    document.getElementById('serveIndicator').addEventListener('click', toggleService);
    // Undo, swap, serve and the court tiles are divs with role="button": give them a button's keys.
    document.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && e.target.matches?.('[role="button"]')) {
            e.preventDefault();
            e.target.click();
        }
    });
    document.getElementById('swapTeams').addEventListener('click', () => { track('swap_teams_manual', { set: state.currentSet }); swapTeams(); });

    document.getElementById('timeout1').addEventListener('click', () => useTimeout(1));
    document.getElementById('timeout2').addEventListener('click', () => useTimeout(2));
    document.getElementById('continueEarly').addEventListener('click', closeTimeoutModal);
    document.getElementById('continueSetBreak').addEventListener('click', closeSetBreakModal);
    document.getElementById('confirmRotation').addEventListener('click', confirmRotationSetup);
    document.getElementById('cancelSub').addEventListener('click', closeSubModal);
    // `?.` and `hidden` in the markup: see undoMatchPoint above.
    document.getElementById('subExceptional')?.addEventListener('click', () => showSubModal(currentSubTeam, currentSubPosition, true));
    document.getElementById('subFixLineup')?.addEventListener('click', openLineupFix);
    [1, 2].forEach(team => document.getElementById(`firstServe${team}`)?.addEventListener('click', () => chooseFirstServe(team)));
    document.getElementById('cardsBtn')?.addEventListener('click', openCardModal);
    // On phones court.css pins the court and slides the panel below over it. It needs the court's height, and a
    // control the panel covers has to come back into view when the keyboard reaches it.
    const court = document.querySelector('.current-set'), panel = document.querySelector('.point-timeline');
    if (window.ResizeObserver) {
        new ResizeObserver(() => court.parentElement.style.setProperty('--court-h', court.offsetHeight + 'px')).observe(court);
    }
    court.addEventListener('focusin', e => {
        const covered = e.target.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
        if (covered > 0 && e.target.matches(':focus-visible')) window.scrollBy(0, -covered - 60);
    });
    document.getElementById('closeCard')?.addEventListener('click', closeCardModal);
    document.getElementById('cardDelay')?.addEventListener('click', () => confirmSanction(() => giveDelay(_cardTeam)));
    document.getElementById('cardNumber')?.addEventListener('input', e => {
        const who = e.target.value.trim();
        _cardPerson = who ? { who } : null;
        renderCardModal();
    });
    document.querySelectorAll('[data-card-team]').forEach(btn => btn.addEventListener('click', () => pickCardTeam(Number(btn.dataset.cardTeam))));
    document.querySelectorAll('[data-card]').forEach(btn => btn.addEventListener('click', () => confirmSanction(() => giveCard(_cardTeam, _cardPerson, btn.dataset.card))));
    document.getElementById('eventLog')?.addEventListener('toggle', renderEventLog);
    document.getElementById('matchSheet')?.addEventListener('click', () => openSheet(matchRecord()));
    document.getElementById('historyList').addEventListener('click', e => {
        const index = e.target.closest('[data-sheet]')?.dataset.sheet;
        if (!index) return;
        closeHistoryModal();
        openSheet(loadMatchHistory()[index].record);
    });
    document.querySelectorAll('[data-sheet-info]').forEach(input => input.addEventListener('change', () => saveSheetInfo(input.dataset.sheetInfo, input.value)));
    document.getElementById('printSheet')?.addEventListener('click', printSheet);
    window.addEventListener('beforeprint', saveOpenField);
    document.querySelectorAll('[data-sheet-export]').forEach(btn => btn.addEventListener('click', () => exportSheet(btn.dataset.sheetExport)));
    document.getElementById('closeSheet')?.addEventListener('click', closeSheet);
    ['endEarly', 'endEarlyFromRotation'].forEach(id => document.getElementById(id)?.addEventListener('click', openEndModal));
    document.querySelectorAll('[data-end]').forEach(btn => btn.addEventListener('click', () => { _end.how = btn.dataset.end; renderEndModal(); }));
    document.querySelectorAll('[data-end-team]').forEach(btn => btn.addEventListener('click', () => { _end.team = Number(btn.dataset.endTeam); renderEndModal(); }));
    document.getElementById('cancelEnd')?.addEventListener('click', closeEndModal);
    document.getElementById('confirmEnd')?.addEventListener('click', confirmEnd);
    ['cardsBtn', 'eventLog', 'matchSheet', 'endEarly', 'endEarlyFromRotation', 'setClassicUi', 'setClassicUiLabel'].forEach(id => document.getElementById(id)?.classList.remove('hidden'));
    document.getElementById('returnToSetup').addEventListener('click', showReturnToSetupModal);
    document.getElementById('cancelReturnToSetup').addEventListener('click', closeReturnToSetupModal);
    document.getElementById('confirmReturnToSetup').addEventListener('click', confirmReturnToSetup);
    document.getElementById('confirmDeciderSwitch').addEventListener('click', closeDeciderSwitchModal);
    document.getElementById('cancelServeSwitch').addEventListener('click', closeServeSwitchModal);
    document.getElementById('confirmServeSwitch').addEventListener('click', confirmServeSwitch);
    document.getElementById('returnToSetupFromRotation').addEventListener('click', returnToSetupFromRotation);
    document.getElementById('openSettingsFromSetup').addEventListener('click', openSettingsModal);

    document.querySelectorAll('.rotation-setup-pos').forEach(pos => {
        pos.addEventListener('click', handlePositionClick);
    });

    document.querySelectorAll('#rotation1 .rotation-pos, #rotation2 .rotation-pos').forEach(pos => {
        pos.addEventListener('click', handleGamePositionClick);
    });

    document.querySelectorAll('.use-prev-rotation').forEach(btn => {
        btn.addEventListener('click', e => {
            const team = parseInt(e.currentTarget.dataset.team);
            const prev = team === 1 ? state.lastStartingRotation1 : state.lastStartingRotation2;
            if (!prev || prev.length < 6) return;
            const target = team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;
            for (let i = 0; i < 6; i++) target[i + 1] = lineupBlockReason(team, prev[i]) ? null : prev[i];
            rotationSetupState.selectedPosition = null;
            rotationSetupState.selectedTeam = null;
            updateAvailablePlayers(team);
            updateRotationSetupDisplay();
            saveState();
            track('use_prev_rotation', { team, set: state.currentSet });
        });
    });

    // SoundFX: unlock AudioContext on first gesture (required by browser autoplay policy)
    ['pointerdown', 'keydown'].forEach(evt =>
        document.addEventListener(evt, () => SoundFX.unlock(), { once: true, passive: true }));

    // Wake Lock: re-acquire when tab becomes visible mid-match (OS may have released it)
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && matchIsLive()) acquireWakeLock();
    });

    // Modal accessibility: focus trap + Escape + invoker-restore (Batch E / Task 4). Must be
    // registered BEFORE restoreSavedMatch() below — that call can itself open
    // #deciderSwitchModal (a reload landing mid-decider-set, past the side-switch score) with no
    // preceding user gesture, and the MutationObserver has to already be attached to catch it.
    document.addEventListener('pointerdown', stashModalInvoker, true);
    document.addEventListener('keydown', stashModalInvoker, true);
    document.addEventListener('keydown', handleModalKeydown, true);
    MODAL_IDS.forEach(id => observeModalVisibility(document.getElementById(id)));

    try { initSavedItems(); } catch (_) {}
    initHome();
    routeInitialScreen();
    // After routing, so a restored match keeps its own screen; the import only saves and toasts.
    if (_pendingShare !== null) {
        const p = _pendingShare;
        _pendingShare = null;
        try { handleIncomingShare(p, 'link'); } catch (_) {}
    }

    // Pure safety net now: routeInitialScreen() calls showScreen() on BOTH branches, so every
    // entry path has already reported. Kept because nothing structurally prevents a future
    // path from un-hiding a screen without showScreen(), and the trackScreen dedupe makes a
    // redundant call free.
    trackVisibleScreen();
}

// The homepage gate. A match in progress always wins; everyone else gets the homepage —
// including returning users and installed/standalone launches (owner decision, 31-Aug-2026:
// "homepage should always show unless a preexisting match was running"). There is deliberately
// NO 'has used this app before' flag: the only question asked is whether a match is restorable.
// That stands for the website. The Android app's start address asks for setup with ?start=setup.
function routeInitialScreen() {
    let restored = false;
    try {
        restored = restoreSavedMatch();
    } catch (err) {
        // loadState() does NO field validation, so a corrupt or hand-edited vb-match-state can
        // throw anywhere inside restore — e.g. `team1Players: null` throws on the .length read
        // at the top. Before the homepage landed, that was survivable: #setup was the markup
        // default, so the user still got a usable form. Now #setup carries `hidden`, so an
        // unhandled throw here paints NOTHING, and the bad key reproduces it on every reload.
        // Drop the poisoned state so the next load is clean, and fall through to the homepage.
        try { resetMatchState(); } catch (_) {}
        restored = false;
        track('js_error', {
            message: 'restore failed: ' + String((err && err.message) || err).slice(0, 140),
            source: 'routeInitialScreen',
            line: 0
        });
    }
    try {
        const toSetup = _pendingShare !== null || /[?&]start=setup(&|$)/.test(location.search);
        if (!restored) showScreen(toSetup ? 'setup' : 'home');
    } finally {
        // MUST run even if showScreen() throws. While data-entry is set the gate's own rule
        // hides #home, and #setup is `hidden` in the markup — so skipping this leaves the page
        // with no visible screen at all. This is the recovery path for a stale-but-
        // unrestorable vb-match-state, which suppresses #home pre-JS and then routes here.
        document.documentElement.removeAttribute('data-entry');
    }
    return restored;
}

// ── Homepage (#home) ──────────────────────────────────────────────────────────────
// Entirely additive: no match-flow function behaves differently because this exists. The
// only touchpoints are showScreen() (which owns #home like any other screen) and init().
function initHome() {
    const startScoring = () => {
        showScreen('setup');
        // Move focus to the new screen. Without this, activating a <button> leaves focus on a
        // now-hidden element, so a keyboard user's next Tab restarts from the app bar. Focus
        // the panel rather than its first input: an input would pop the on-screen keyboard on
        // a phone, which is the wrong first impression for a form you have not read yet.
        const panel = document.getElementById('setup');
        if (panel) panel.focus({ preventScroll: true });
        track('home_start_scoring');
    };
    ['homeStartBtn', 'homeStartBtn2'].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.addEventListener('click', startScoring);
    });

    const cl = document.getElementById('homeChangelogLink');
    if (cl) cl.addEventListener('click', openChangelogModal);

    const fb = document.getElementById('homeFeedbackLink');
    if (fb) fb.addEventListener('click', openFeedbackModal);

    renderHomeWhatsNew();
    initHomeReveals();
    initInstallBanner();
}

// ── Install banner ────────────────────────────────────────────────────────────────
// Deliberately pessimistic: the banner stays hidden unless there is a real offer behind it.
// Chromium fires `beforeinstallprompt` only when the app actually qualifies, so gating on the
// event means the Install button can never be a dead end. iOS/Safari never fires it at all, so
// there the banner is copy-only — the share-sheet route is the only truthful instruction.
//
// §11 forbids install nagging: ONE dismissible banner, and the dismissal sticks. The key keeps
// the `vb-` prefix like every other key in this app; never rename an existing one.
const INSTALL_DISMISSED_KEY = 'vb-install-dismissed';
let _deferredInstallPrompt = null;
// v4.26: armed by initInstallBanner()'s iOS branch, fired by showScreen() the first time #home
// is actually displayed. See both call sites for why it cannot fire at init() time.
let _revealIosInstallBanner = null;

function isIosSafari() {
    // iPadOS 13+ reports as a Mac, so the touch-point check is not optional.
    const ua = navigator.userAgent || '';
    const iosLike = /iPhone|iPad|iPod/.test(ua)
        || (/Macintosh/.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);
    return iosLike && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function initInstallBanner() {
    const banner = document.getElementById('homeInstall');
    if (!banner) return;

    // Already installed: there is nothing to offer, and a courtside phone must never see this.
    const mode = getDisplayMode();
    if (mode === 'standalone' || mode === 'standalone-ios' || mode === 'fullscreen') return;

    let dismissed = false;
    try { dismissed = localStorage.getItem(INSTALL_DISMISSED_KEY) === '1'; } catch (_) {}
    if (dismissed) return;

    const btn = document.getElementById('homeInstallBtn');
    const dismiss = document.getElementById('homeInstallDismiss');

    const reveal = () => banner.classList.remove('hidden');

    dismiss.addEventListener('click', () => {
        banner.classList.add('hidden');
        try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
        track('install_banner_dismissed');
    });

    if (isIosSafari()) {
        // No programmatic install exists here, so do not show a button that cannot work.
        btn.hidden = true;
        document.getElementById('homeInstallCopy').textContent =
            'Tap the Share button, then “Add to Home Screen”. It then opens like any other app '
            + 'and scores a full match with no signal.';
        // v4.26: ARM the reveal; do not fire it here. init() runs initHome() BEFORE
        // routeInitialScreen(), so at this point we do not yet know whether this load lands on
        // the homepage or restores straight into a match — and `matchOver` counts as
        // restorable, so a referee who finished a match reloads onto #matchResult indefinitely.
        // Revealing into a hidden #home would be harmless by itself, but the dismissed-key
        // write is PERMANENT and nothing ever clears it: firing here would burn the one-time
        // instruction for a user who never saw it. showScreen() fires this on the home branch.
        _revealIosInstallBanner = () => {
            _revealIosInstallBanner = null;             // one-shot
            reveal();
            // "Shown" has to mean SEEN, not "the homepage was routed". #homeInstall is the last
            // band in #home — below the hero, the showcase, What's-new and the FAQ, roughly four
            // viewport heights down on a phone. A first-time visitor who taps "Start scoring" in
            // the hero never scrolls to it, so writing the key on reveal would burn their
            // one-time instruction exactly as firing at init() time did, just one step later.
            // Gate the write on the banner actually intersecting the viewport.
            //
            // The reveal above must happen FIRST: while the banner carries `hidden` it is
            // `display: none !important`, so it has no layout box and IntersectionObserver
            // would never fire on it. An observer also fires for an already-intersecting
            // target, so a short page or a tall viewport is handled with no special case.
            //
            // Deliberately NOT gated on prefers-reduced-motion, unlike initHomeReveals() — this
            // observer records an impression, it does not animate anything.
            const markSeen = () => {
                // An already-installed iOS user browsing in a Safari tab reports display-mode
                // `browser` — `navigator.standalone` is true only inside the installed shell,
                // and no API exposes "is installed" — so the standalone guard at the top of
                // this function cannot catch them. Without this they are re-offered, on every
                // single visit, the share-sheet instruction they already followed. One-time
                // instruction, not a permanent nag (§11). Chromium's branch below is untouched:
                // there the deferred prompt is a real, repeatable offer, so it stays until the
                // user dismisses it.
                try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch (_) {}
                track('install_banner_shown', { kind: 'ios' });
            };
            if (!('IntersectionObserver' in window)) { markSeen(); return; }
            const io = new IntersectionObserver((entries, obs) => {
                if (!entries.some(e => e.isIntersecting)) return;
                obs.disconnect();                       // one-shot
                markSeen();
            }, { threshold: 0.2, rootMargin: '0px 0px -200px' }); // not while the question about statistics covers it
            io.observe(banner);
        };
        return;
    }

    window.addEventListener('beforeinstallprompt', e => {
        // Suppress the browser's own mini-infobar so this banner is the single offer.
        e.preventDefault();
        _deferredInstallPrompt = e;
        reveal();
        track('install_banner_shown', { kind: 'prompt' });
    });

    btn.addEventListener('click', async () => {
        if (!_deferredInstallPrompt) return;
        const prompt = _deferredInstallPrompt;
        // A deferred prompt is single-use: null it before awaiting so a double-tap cannot
        // call prompt() twice, which throws.
        _deferredInstallPrompt = null;
        // Retire the button HERE, before the await — not after it. The offer is spent the moment
        // the prompt is consumed, and `userChoice` is not guaranteed to settle promptly (it does
        // not in a headless browser at all), so anything downstream of the await may never run.
        // Deliberately never re-enabled: a deferred prompt is single-use and Chromium does not
        // re-fire `beforeinstallprompt` in the same page session, so re-enabling would leave a
        // button that looks live and silently does nothing on every subsequent click. The banner
        // stays up because the browser menu is still a route in.
        btn.disabled = true;
        btn.title = 'Use your browser\u2019s menu to install';
        try {
            prompt.prompt();
            const choice = await prompt.userChoice;
            track('install_prompt_result', { outcome: (choice && choice.outcome) || 'unknown' });
            if (choice && choice.outcome === 'accepted') banner.classList.add('hidden');
        } catch (_) {
            /* user gesture expired or the prompt was already consumed — nothing to recover */
        }
    });
}

// Reuses CHANGELOG_ENTRIES — the array the in-app "What's new" panel already renders, already
// written for referees rather than developers. Zero new infrastructure, and it cannot go stale
// independently of the panel. Shows the headline change per release, not the full list.
function renderHomeWhatsNew() {
    const el = document.getElementById('homeWhatsNew');
    if (!el || typeof CHANGELOG_ENTRIES === 'undefined') return;
    el.innerHTML = CHANGELOG_ENTRIES.slice(0, 3).map(entry => `
        <div class="home-news-item">
            <div class="home-news-head">
                <span class="home-news-ver">${escapeHtml(entry.version)}</span>
                <span class="home-news-date">${escapeHtml(entry.date)}</span>
            </div>
            <p>${escapeHtml((entry.changes && entry.changes[0]) || '')}</p>
        </div>`).join('');
}

// Scroll reveals. The hidden start state lives behind html[data-js] AND
// prefers-reduced-motion: no-preference in CSS, so if this never runs — no JS, an error, or a
// reduced-motion user — the content is simply visible. Nothing here is load-bearing for
// legibility, which is the point.
function initHomeReveals() {
    const items = document.querySelectorAll('#home .reveal');
    if (!items.length) return;
    if (!('IntersectionObserver' in window)
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        items.forEach(el => el.classList.add('is-in'));
        return;
    }
    // Arm the hidden start state HERE, not in the <head> script. That script runs
    // unconditionally, so the attribute could only ever distinguish "JS disabled" from "JS
    // enabled" — never "JS enabled but app.js threw", which left all six feature cards and all
    // three steps at opacity 0 with no observer alive to reveal them. Setting it at the moment
    // the observer is created makes the attribute mean exactly "reveals are being managed".
    document.documentElement.setAttribute('data-js', '1');
    // Reveal whatever is already on screen in this same frame, so arming the gate cannot
    // flash above-the-fold content out and back in.
    const vh = window.innerHeight || document.documentElement.clientHeight;
    items.forEach(el => { if (el.getBoundingClientRect().top < vh) el.classList.add('is-in'); });

    const io = new IntersectionObserver((entries, obs) => {
        entries.forEach(e => {
            if (!e.isIntersecting) return;
            e.target.classList.add('is-in');
            obs.unobserve(e.target);          // one-shot; never re-hide on scroll up
        });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(el => io.observe(el));
}

// ── The hero demo widget ──────────────────────────────────────────────────────────
// Inlined rather than a separate home-demo.js: this repo keeps all logic in app.js, and a
// second file would need an APP_SHELL entry in sw.js to survive offline.
//
// HARD ISOLATION — a reviewer greps for breaches, so keep them true:
//   * it never reads or writes `state`, never calls addPoint/updateDisplay/saveState/
//     trackScreen/track, and never touches localStorage;
//   * every class it creates or queries is `demo-` prefixed, so app restyles and demo
//     restyles cannot collide in either direction;
//   * it renders only inside the root element handed to init().
// Its lifecycle is owned by showScreen(): lazily init'd the first time #home is shown, and
// paused on the way to any other screen so its timers never run behind the scoreboard.
/*!
 * home-demo.js — SpikeSheet self-playing scoreboard demo (isolated widget)
 * Public API: window.homeDemo = { init(rootEl), start(), pause() }
 * Never touches the host app's shared game object, never calls any of its
 * render/persistence/analytics functions, never reads/writes browser storage.
 * Every class here is prefixed `demo-`; it renders only inside init()'s root.
 */
(function (global) {
  'use strict';
  if (global.homeDemo) { return; }

  /* SCRIPT — edit the replay here; nothing below needs to change when you do.
   * Each beat has exactly ONE of:
   *   point:1|2 (score++)  serve:1|2 (side-out move)  timeout:1|2 (chip)
   *   rotate:1|2 (chip)  label:string ('' hides the match-point banner)
   *   hold:ms (no visual change, just wait)
   * Optional `ms` on any beat overrides its default hold time (BEAT_MS).
   * The array replays from the top every loop, after a ~3s final hold. */
  var SCRIPT = [
    { hold: 900 },                    // opening frame: 12–12
    { point: 1 },                     // 13–12
    { hold: 650 },
    { point: 2 },                     // 13–13
    { serve: 2 },                     // side-out, Team B to serve
    { hold: 500 },
    { timeout: 1, ms: 1900 },         // Team A timeout
    { point: 1 },                     // 14–13
    { serve: 1 },                     // side-out, Team A to serve
    { rotate: 1, ms: 800 },           // Team A rotates
    { hold: 550 },
    { point: 2 },                     // 14–14
    { serve: 2 },
    { hold: 500 },
    { point: 1 },                     // 15–14
    { serve: 1 },
    { hold: 500 },
    { label: 'Match point' },
    { hold: 1300 },
    { point: 1 },                     // 16–14, match point converted
    { hold: 350 },
    { label: '' },                    // clear banner for the next loop
    { hold: 3000 }                    // hold on the finished score
  ];

  /* The new look's court: who stands in positions 1 to 6. A team walks one place on every side-out,
   * which is every `serve` beat; the `rotate` beat is only the chip that says so. */
  var LINEUPS = { 1: [13, 21, 10, 15, 1, 12], 2: [20, 11, 5, 16, 8, 7] };

  var BEAT_MS = { point: 950, serve: 550, timeout: 1500, rotate: 700, label: 950 };
  var INITIAL = { score1: 12, score2: 12, serve: 1 };

  /* One source of truth for the two clubs. The rename previously touched only TEMPLATE, so the
     event chip went on announcing "TEAM A · TIMEOUT" beside panels reading "MSBY Black Jackals"
     — in the hero, above the fold. Chips use the short name because the feed row is narrow. */
  var TEAMS = {
    1: { full: 'MSBY Black Jackals', short: 'MSBY' },
    2: { full: 'Schweiden Adlers',   short: 'Schweiden' }
  };

  var TEMPLATE =
    '<div class="demo-widget">' +
      '<div class="demo-visual" aria-hidden="true">' +
        '<span class="demo-setlabel">Set 5</span>' +
        '<div class="demo-servetrack"><div class="demo-servedot" data-side="1"></div></div>' +
        '<div class="demo-court">' +
          '<div class="demo-panel demo-panel--t1"><div class="demo-teamname">' + TEAMS[1].full + '</div>' +
            '<div class="demo-score" data-score="1">12</div></div>' +
          '<div class="demo-panel demo-panel--t2"><div class="demo-teamname">' + TEAMS[2].full + '</div>' +
            '<div class="demo-score" data-score="2">12</div></div>' +
        '</div>' +
        '<div class="demo-feed"><div class="demo-chip"></div></div>' +
        '<div class="demo-matchpoint">Match point</div>' +
      '</div>' +
      '<div class="demo-controls">' +
        '<button type="button" class="demo-toggle" aria-label="Pause scoreboard demo">' +
          '<span class="demo-toggle-icon" aria-hidden="true"></span>' +
          '<span class="demo-toggle-label">Pause</span>' +
        '</button>' +
      '</div>' +
    '</div>';

  function keyOf(beat) {
    if ('point' in beat) return 'point';
    if ('serve' in beat) return 'serve';
    if ('timeout' in beat) return 'timeout';
    if ('rotate' in beat) return 'rotate';
    if ('label' in beat) return 'label';
    return 'hold';
  }

  function delayOf(beat) {
    if (typeof beat.ms === 'number') return beat.ms;
    if ('hold' in beat) return beat.hold || 1000;
    return BEAT_MS[keyOf(beat)] || 800;
  }

  function homeDemo() {
    var root = null, els = {}, initialized = false;
    var timerId = null, beatIndex = 0, runtime = null;
    var rendered = { score1: null, score2: null, serve: null, chip: null, label: null };
    var intentPlaying = false, offscreen = true, tabHidden = false, reducedMotion = false;
    var mql = null, io = null;

    function isAutoSuspended() { return offscreen || tabHidden; }
    function effectivePlaying() { return intentPlaying && !isAutoSuspended() && !reducedMotion; }

    function resetRuntime() {
      runtime = { score1: INITIAL.score1, score2: INITIAL.score2, serve: INITIAL.serve, chip: null, label: '',
        lineups: { 1: LINEUPS[1].slice(), 2: LINEUPS[2].slice() }, walked: null };
    }

    function applyBeat(beat) {
      runtime.chip = runtime.walked = null;
      var k = keyOf(beat);
      if (k === 'point') runtime['score' + beat.point] += 1;
      else if (k === 'serve') {
        runtime.serve = runtime.walked = beat.serve;
        runtime.lineups[beat.serve].push(runtime.lineups[beat.serve].shift());
      }
      else if (k === 'timeout') runtime.chip = { team: beat.timeout, text: 'Timeout' };
      else if (k === 'rotate') runtime.chip = { team: beat.rotate, text: 'Rotation' };
      else if (k === 'label') runtime.label = beat.label || '';
    }

    function pulse(el) {
      el.classList.remove('demo-pulse');
      void el.offsetWidth; /* reflow so the animation retriggers */
      el.classList.add('demo-pulse');
    }

    function render() {
      if (runtime.score1 !== rendered.score1) {
        els.score1.textContent = String(runtime.score1);
        if (rendered.score1 !== null) pulse(els.score1);
        rendered.score1 = runtime.score1;
      }
      if (runtime.score2 !== rendered.score2) {
        els.score2.textContent = String(runtime.score2);
        if (rendered.score2 !== null) pulse(els.score2);
        rendered.score2 = runtime.score2;
      }
      [1, 2].forEach(function (t) {
        els.tiles[t].forEach(function (tile, i) {
          tile.textContent = runtime.lineups[t][i];
          tile.classList.toggle('demo-tile--server', i === 0 && runtime.serve === t);
        });
        if (runtime.walked === t) walkTiles(els.tiles[t], 1);
      });
      if (runtime.serve !== rendered.serve) {
        els.servedot.setAttribute('data-side', String(runtime.serve));
        rendered.serve = runtime.serve;
      }
      var chipKey = runtime.chip ? (runtime.chip.team + runtime.chip.text) : null;
      if (chipKey !== rendered.chip) {
        if (runtime.chip) {
          els.chip.textContent = TEAMS[runtime.chip.team].short + ' · ' + runtime.chip.text;
          els.chip.setAttribute('data-team', String(runtime.chip.team));
          els.feed.classList.add('demo-feed--visible');
        } else {
          els.feed.classList.remove('demo-feed--visible');
        }
        rendered.chip = chipKey;
      }
      if (runtime.label !== rendered.label) {
        els.matchpoint.classList.toggle('demo-matchpoint--visible', !!runtime.label);
        rendered.label = runtime.label;
      }
    }

    function clearTimer() {
      if (timerId !== null) { global.clearTimeout(timerId); timerId = null; }
    }

    function schedule(delay) {
      clearTimer();
      if (!effectivePlaying()) return;
      timerId = global.setTimeout(tick, delay);
    }

    function tick() {
      timerId = null;
      if (beatIndex === 0) resetRuntime();
      var beat = SCRIPT[beatIndex];
      applyBeat(beat);
      render();
      beatIndex = (beatIndex + 1) % SCRIPT.length;
      schedule(delayOf(beat));
    }

    function renderStaticFinalFrame() {
      resetRuntime();
      SCRIPT.forEach(applyBeat);
      beatIndex = 0;
      render();
    }

    function updateToggleUi() {
      // Under reduced motion there is no motion, so WCAG 2.2.2 asks for no control — and a
      // "Replay" button here was provably inert (renderStaticFinalFrame() re-derives the frame
      // already on screen, so every render branch skipped and nothing changed). Hide it rather
      // than ship a control that advertises an action it cannot perform. The media-query
      // listener re-renders, so flipping the OS setting brings it back.
      //
      // This line DEPENDS on the `[hidden] { display: none !important }` rule near the top of
      // styles.css. Without it the UA's own [hidden] rule loses to `.demo-toggle`'s
      // `display: inline-flex` and this assignment is a silent no-op — which is exactly how it
      // shipped once. Do not remove that rule.
      els.toggle.hidden = reducedMotion;
      // The label tracks the user's INTENT, not the effective state. While auto-suspended
      // (scrolled offscreen, tab hidden) the controls can still be on screen; showing "Play"
      // there advertises an action that looks broken, because start() sets intent but the
      // suspend gate legitimately withholds the timer until the widget is back in view.
      var shown = intentPlaying && !reducedMotion;
      els.toggle.classList.toggle('demo-toggle--playing', shown);
      els.toggleLabel.textContent = shown ? 'Pause' : 'Play';
      els.toggle.setAttribute('aria-label', shown
        ? 'Pause scoreboard demo'
        : 'Play scoreboard demo');
    }

    /* Under reduced motion the control is hidden (see updateToggleUi), so this branch is
     * only reachable via a programmatic .click() — the `hidden` attribute does not block one.
     * Kept as a guard so such a call can never start a timer for a user who asked for no
     * motion; it deliberately does nothing else. */
    function onToggleClick() {
      if (reducedMotion) { renderStaticFinalFrame(); return; }
      if (intentPlaying) pause(); else start();
    }

    function onSuspendChange() {
      if (isAutoSuspended()) clearTimer();
      else if (intentPlaying && !reducedMotion && timerId === null) schedule(0);
      updateToggleUi();
    }

    function onVisibility() {
      tabHidden = !!global.document.hidden;
      onSuspendChange();
    }

    function onReducedMotionChange() {
      reducedMotion = mql.matches;
      if (reducedMotion) { clearTimer(); renderStaticFinalFrame(); }
      else if (intentPlaying) { schedule(0); }
      updateToggleUi();
    }

    function buildDom(rootEl) {
      rootEl.innerHTML = TEMPLATE;
      var w = rootEl.firstElementChild;
      // Not in TEMPLATE: that runs while this file loads, before courtOnly() exists.
      w.querySelector('.demo-court').insertAdjacentHTML('beforeend', courtOnly([1, 2].map(function (t) {
        return '<div class="demo-half demo-half--t' + t + ' court-only">' + [1, 2, 3, 4, 5, 6].map(function (p) {
          return '<span class="demo-tile" data-pos="' + p + '"></span>';
        }).join('') + '</div>';
      }).join('')));
      els.tiles = { 1: [], 2: [] };
      [1, 2].forEach(function (t) { els.tiles[t] = Array.from(w.querySelectorAll('.demo-half--t' + t + ' .demo-tile')); });
      els.score1 = w.querySelector('[data-score="1"]');
      els.score2 = w.querySelector('[data-score="2"]');
      els.servedot = w.querySelector('.demo-servedot');
      els.feed = w.querySelector('.demo-feed');
      els.chip = w.querySelector('.demo-chip');
      els.matchpoint = w.querySelector('.demo-matchpoint');
      els.toggle = w.querySelector('.demo-toggle');
      els.toggleLabel = w.querySelector('.demo-toggle-label');
      els.toggle.addEventListener('click', onToggleClick);
    }

    function init(rootEl) {
      if (initialized || !rootEl || rootEl.nodeType !== 1) return;
      initialized = true;
      root = rootEl;
      buildDom(root);

      mql = (typeof global.matchMedia === 'function') ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
      reducedMotion = !!(mql && mql.matches);
      if (mql) {
        if (mql.addEventListener) mql.addEventListener('change', onReducedMotionChange);
        else if (mql.addListener) mql.addListener(onReducedMotionChange);
      }

      if (typeof global.IntersectionObserver === 'function') {
        io = new global.IntersectionObserver(function (entries) {
          offscreen = !entries[0].isIntersecting;
          onSuspendChange();
        }, { threshold: 0.15 });
        io.observe(root);
      } else {
        offscreen = false; /* no IO support: assume visible */
      }

      tabHidden = !!global.document.hidden;
      global.document.addEventListener('visibilitychange', onVisibility);

      if (reducedMotion) { renderStaticFinalFrame(); }
      else { resetRuntime(); render(); start(); }
      updateToggleUi();
    }

    function start() {
      if (!initialized) return;
      intentPlaying = true;
      if (!reducedMotion && !isAutoSuspended() && timerId === null) schedule(0);
      updateToggleUi();
    }

    function pause() {
      if (!initialized) return;
      intentPlaying = false;
      clearTimer();
      updateToggleUi();
    }

    return { init: init, start: start, pause: pause };
  }

  global.homeDemo = homeDemo();
})(window);


function toggleService() {
    if (state.currentSetPoints.length === 0) {
        // Free switch: no points played yet in this set, so there is nothing to confirm.
        performServiceSwitch();
    } else {
        openServeSwitchModal();
    }
}

// Only the referee knows who won the toss: before set 1 and again before the deciding set (FIVB 7.1).
// Whether it is still to be asked is read from the log, so undo and a reload are always right.
function askFirstServe() {
    const due = (state.currentSet === 1 || isDeciderSet()) && !state.currentSetPoints.length
        && !state.log.some(e => e.set === state.currentSet && e.k !== 'lineup');
    const modal = document.getElementById('firstServeModal');
    if (!due || !modal) return;
    document.getElementById('firstServeNote').textContent = isDeciderSet()
        ? 'Deciding set: hold a new coin toss. To change sides, use the swap button after this.'
        : 'As decided by the coin toss.';
    document.getElementById('firstServe1').textContent = state.team1Name;
    document.getElementById('firstServe2').textContent = state.team2Name;
    modal.classList.remove('hidden');
}

// No undo step, like a lineup: the serve button changes it with one tap until the first point.
function chooseFirstServe(team) {
    document.getElementById('firstServeModal').classList.add('hidden');
    state.serving = state.firstServer = team;
    logEvent('first', team);
    updateDisplay();
}

function performServiceSwitch() {
    pushSnapshot();
    state.serving = state.serving === 1 ? 2 : 1;
    logEvent('serve', state.serving);
    if (state.currentSetPoints.length === 0) {
        state.firstServer = state.serving;
    }
    // Libero cannot serve: if serve is manually switched onto a team that has its
    // libero at position 1 (legal while receiving), evict it so the original player
    // is the server — mirrors the automatic eviction that rotateTeam does on a side-out.
    checkLiberoAtServer(state.serving);
    updateDisplay();
}

function openServeSwitchModal() {
    document.getElementById('serveSwitchModal').classList.remove('hidden');
}

function closeServeSwitchModal() {
    document.getElementById('serveSwitchModal').classList.add('hidden');
}

function confirmServeSwitch() {
    performServiceSwitch();
    closeServeSwitchModal();
}

function rotateTeam(team) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;

    if (rotation.length === 6) {
        const first = rotation.shift();
        rotation.push(first);

        const newSubs = {};
        Object.entries(subs).forEach(([idx, sub]) => {
            const newIdx = (parseInt(idx) + 5) % 6;
            newSubs[newIdx] = sub;
        });

        if (team === 1) {
            state.team1Subs = newSubs;
            if (state.team1LiberoIn !== null) {
                state.team1LiberoIn = (state.team1LiberoIn + 5) % 6;
            }
        } else {
            state.team2Subs = newSubs;
            if (state.team2LiberoIn !== null) {
                state.team2LiberoIn = (state.team2LiberoIn + 5) % 6;
            }
        }

        checkLiberoFrontRow(team);
        checkLiberoAtServer(team);
    }
}

function useTimeout(team) {
    const key = team === 1 ? 'team1Timeouts' : 'team2Timeouts';
    if (state[key] <= 0) return;
    pushSnapshot();
    state[key]--;
    logEvent('to', team);
    track('timeout_used', { team, set: state.currentSet });
    showTimeoutModal({ title: `${team === 1 ? state.team1Name : state.team2Name} timeout`, durationSec: getRules().timeoutDuration });
    updateDisplay();
}

function showTimeoutModal({ title, durationSec }) {
    const modal = document.getElementById('timeoutModal');
    const timerText = document.getElementById('timerText');
    const timerProgress = document.getElementById('timerProgress');
    const teamNameDisplay = document.getElementById('timeoutTeamName');

    teamNameDisplay.textContent = title;
    modal.classList.remove('hidden');

    const timeoutDurationMs = durationSec * 1000;
    const startTime = performance.now();
    timerProgress.style.strokeDashoffset = 0;
    timeoutPrevSeconds = -1;

    const updateInterval = 10;

    timeoutInterval = setInterval(() => {
        const timeLeft = Math.max(0, timeoutDurationMs - (performance.now() - startTime));

        const seconds = Math.ceil(timeLeft / 1000);
        if (seconds !== timeoutPrevSeconds) {
            timerText.textContent = `${seconds}`;
            timeoutPrevSeconds = seconds;
        }

        modal.style.setProperty('--left', timeLeft / timeoutDurationMs); // the bar in court.css
        const offset = TIMER_CIRCLE_CIRCUMFERENCE * (1 - timeLeft / timeoutDurationMs);
        timerProgress.style.strokeDashoffset = offset;

        if (timeLeft <= 0) {
            timerText.textContent = '0';
            clearInterval(timeoutInterval);
            timeoutInterval = null;
            SoundFX.play('timeoutEnd');
            shakeModal(modal.querySelector('.modal-content'));
        }
    }, updateInterval);
}

function closeTimeoutModal() {
    stopRepeatingVibration();
    const modal = document.getElementById('timeoutModal');
    modal.classList.add('hidden');

    if (timeoutInterval) {
        clearInterval(timeoutInterval);
        timeoutInterval = null;
    }
}

function showSetBreakModal(setNumber) {
    const modal = document.getElementById('setBreakModal');
    const timerText = document.getElementById('setBreakText');
    const timerProgress = document.getElementById('setBreakProgress');
    const titleDisplay = document.getElementById('setBreakTitle');

    titleDisplay.textContent = `Set ${setNumber - 1} complete - break time`;
    document.getElementById('setBreakToss')?.classList.toggle('hidden', !isDeciderSet());
    
    // Hide the scoreboard behind the modal. DELIBERATE OMISSION from the showScreen() refactor
    // — do NOT "complete" it into a showScreen() call. There is no target screen: while
    // this modal is open ZERO screens are visible, by design. The partner show is
    // closeSetBreakModal(), which does route through showScreen('scoreboard').
    document.getElementById('scoreboard').classList.add('hidden');
    modal.classList.remove('hidden');

    const setBreakDurationMs = getRules().setBreakDuration * 1000;
    const startTime = performance.now();
    timerProgress.style.strokeDashoffset = 0;

    const updateInterval = 100; // Update every 100ms for second-level precision

    setBreakInterval = setInterval(() => {
        const timeLeft = Math.max(0, setBreakDurationMs - (performance.now() - startTime));

        // Format as mm:ss
        const totalSeconds = Math.floor(timeLeft / 1000);
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        timerText.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

        modal.style.setProperty('--left', timeLeft / setBreakDurationMs);
        const offset = TIMER_CIRCLE_CIRCUMFERENCE * (1 - timeLeft / setBreakDurationMs);
        timerProgress.style.strokeDashoffset = offset;

        if (timeLeft <= 0) {
            timerText.textContent = '0:00';
            clearInterval(setBreakInterval);
            setBreakInterval = null;
            SoundFX.play('timeoutEnd');
            shakeModal(modal.querySelector('.modal-content'));
        }
    }, updateInterval);
}

// A mis-tapped set point: back to the scoreboard without entering the next set's lineups first.
// Hides the modal directly, because closeSetBreakModal() would open the lineup screen.
function undoFromSetBreak() {
    stopRepeatingVibration();
    clearInterval(setBreakInterval);
    setBreakInterval = null;
    document.getElementById('setBreakModal').classList.add('hidden');
    undoLastAction();
}

function closeSetBreakModal() {
    stopRepeatingVibration();
    const modal = document.getElementById('setBreakModal');
    modal.classList.add('hidden');

    if (setBreakInterval) {
        clearInterval(setBreakInterval);
        setBreakInterval = null;
    }

    if (state.hasRotation) {
        showNewSetRotationSetup();
    } else {
        showScoreboard();
        updateDisplay();
    }
}

let currentSubTeam = null;
let currentSubPosition = null;

function handleGamePositionClick(e) {
    if (!state.hasRotation) return;

    const pos = e.currentTarget;
    showSubModal(parseInt(pos.dataset.team), parseInt(pos.dataset.pos));
}

// ── Substitution rules (FIVB 15.1 / 15.6.1 / 15.6.2) — v4.21 ────────────────────────
// 15.6.1  A starter may leave the game only once per set and re-enter only once per set,
//         and only into their previous position in the line-up.
// 15.6.2  A substitute may enter only once per set in place of a starter, and may only be
//         replaced by that same starter.
// Together these lock a starter and their substitute into a pair for the rest of the set,
// which is exactly what state.team{1,2}SubPairs records. Enforcement is by PAIR IDENTITY,
// not court position: rotateTeam() moves position indices under us every side-out.
//
// The libero is governed by FIVB 19, not 15.6 — a libero replacement is NOT a substitution.
// It never reaches any function below, never creates a pair, and never counts against the cap.

function subPairs(team) {
    const key = team === 1 ? 'team1SubPairs' : 'team2SubPairs';
    if (!Array.isArray(state[key])) state[key] = []; // self-heal legacy/partial restores
    return state[key];
}

// Court ENTRIES used this set — FIVB 15.1 limits entries onto the court, not pairs, so a
// starter going out and coming back consumes two of the allowance. Derived, never stored:
// one structure, two readers (the pair lock above and the cap below).
function subEntriesUsed(team) {
    const pairs = subPairs(team).filter(p => !p.ex); // FIVB 15.7: exceptional ones do not count
    return pairs.length + pairs.filter(p => p.returned).length;
}

// Why the cap forbids another entry, or null if it doesn't. `== null` (loose) so a legacy
// rules snapshot with the key absent reads as unlimited rather than throwing — failing open
// matches the pre-v4.21 behaviour, which is the safe direction.
function subCapBlockReason(team) {
    const cap = getRules().substitutionsPerSet;
    if (cap == null) return null;
    if (subEntriesUsed(team) < cap) return null;
    return cap === 0
        ? 'No substitutions are permitted under this match’s rules.'
        : `Substitution limit reached — ${cap} per team per set (FIVB 15.1).`;
}

// Why this player may not come on, or null. Read from the log, so undo needs nothing extra.
function outReason(team, player) {
    const id = team === 1 ? state.team1OriginalId : state.team2OriginalId;
    const gone = test => state.log.some(e => e.t === id && test(e));
    if (gone(e => e.k === 'card' && e.who === player && e.c === 'D')) return `#${player} is disqualified for the match (FIVB 21.3.3).`;
    if (gone(e => e.k === 'card' && e.who === player && e.c === 'E' && e.set === state.currentSet)) return `#${player} is expelled for this set (FIVB 21.3.2).`;
    if (gone(e => e.k === 'sub' && e.out === player && e.ex)) return `#${player} left by exceptional substitution and cannot play again in this match (FIVB 15.7).`;
    return null;
}

// Why this substitution is illegal, or null if it is legal. Player numbers are strings
// everywhere (setup parses them with .split(',').map(n => n.trim())) and dataset.player is a
// string too, but normalise anyway: a strict-equality mismatch here would fail OPEN silently.
function substitutionBlockReason(team, rotationIndex, newPlayer) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;
    const pairs = subPairs(team);
    const current = String(rotation[rotationIndex]);
    const incoming = String(newPlayer);

    if (incoming === current) return null; // no-op, nothing to police
    if (isLiberoReturn(team, rotationIndex, incoming)) return null; // the libero going off: not a substitution (FIVB 19)
    if (rotation.includes(incoming)) return `#${incoming} is already on court.`; // a starter can come on elsewhere under 15.7
    // Off court only because the libero covers them: brought on elsewhere, they would be on court
    // twice once the libero leaves.
    const liberoIn = team === 1 ? state.team1LiberoIn : state.team2LiberoIn;
    if (String(subs[liberoIn]?.original) === incoming) {
        return `#${incoming} is covered by the libero at position ${liberoIn + 1} and can only return there.`;
    }
    const out = outReason(team, incoming);
    if (out) return out;

    // The slot may be held by the LIBERO, who is not a party to any substitution pair. Treating
    // that as an ordinary substitution would file a pair naming the libero as the starter — see
    // liberoSlotBlockReason() for why that is not a bookkeeping detail.
    const liberoSlot = liberoSlotBlockReason(team, rotationIndex, newPlayer);
    if (liberoSlot) return liberoSlot;

    const openForCurrent = pairs.find(p => p.sub === current && !p.returned);
    if (openForCurrent) {
        // The player on court came on as a substitute (FIVB 15.6.2): only the starter they
        // replaced may replace them.
        if (incoming !== openForCurrent.starter) {
            return `#${current} came on for #${openForCurrent.starter} and can only be replaced by #${openForCurrent.starter} (FIVB 15.6.2).`;
        }
        return subCapBlockReason(team); // legal pairing — only the cap can still stop it
    }

    // From here, `incoming` would be entering as a substitute for `current`.
    if (pairs.some(p => p.sub === incoming)) {
        return `#${incoming} has already been substituted on in this set and cannot enter again (FIVB 15.6.2).`;
    }
    const openForIncoming = pairs.find(p => p.starter === incoming && !p.returned);
    if (openForIncoming) {
        return `#${incoming} started this set and can only return in place of #${openForIncoming.sub} (FIVB 15.6.1).`;
    }
    if (pairs.some(p => p.starter === incoming)) {
        // Left and returned already, so no entries remain. Not reachable while they are on
        // court (and they would be), but fail closed rather than trust the caller.
        return `#${incoming} has already used their re-entry in this set (FIVB 15.6.1).`;
    }
    if (pairs.some(p => p.starter === current)) {
        return `#${current} has already been substituted once in this set and cannot leave again (FIVB 15.6.1).`;
    }
    return subCapBlockReason(team);
}

// Who may come on here without the exception below. For the libero's slot: the player they cover.
function legalSubs(team, rotationIndex) {
    const [rotation, players, libero] = team === 1
        ? [state.team1Rotation, state.team1Players, state.team1Libero]
        : [state.team2Rotation, state.team2Players, state.team2Libero];
    return players.filter(p => p !== libero && !rotation.includes(p) && !substitutionBlockReason(team, rotationIndex, p));
}

// FIVB 15.7: who may come on for a player who cannot continue when no legal substitute is left.
// Anyone off court except the libero and the player the libero is covering. Also offered beside a
// single legal one: that is usually the starter a substitute replaced, who may have gone off injured.
function exceptionalSubs(team, rotationIndex) {
    const [rotation, players, subs, libero, liberoIn] = team === 1
        ? [state.team1Rotation, state.team1Players, state.team1Subs, state.team1Libero, state.team1LiberoIn]
        : [state.team2Rotation, state.team2Players, state.team2Subs, state.team2Libero, state.team2LiberoIn];
    if (rotation[rotationIndex] === libero) return [];
    const legal = legalSubs(team, rotationIndex);
    if (legal.length > 1) return [];
    return players.filter(p => p !== libero && !rotation.includes(p) && !outReason(team, p)
        && !legal.includes(p) && p !== subs[liberoIn]?.original);
}

// Writes the pair record for a substitution already cleared by substitutionBlockReason().
function recordSubstitution(team, rotationIndex, newPlayer, exceptional) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const pairs = subPairs(team);
    const current = String(rotation[rotationIndex]);
    const incoming = String(newPlayer);

    const openForCurrent = pairs.find(p => p.sub === current && !p.returned);
    if (exceptional) {
        pairs.push({ starter: current, sub: incoming, returned: false, ex: true });
    } else if (openForCurrent && incoming === openForCurrent.starter) {
        openForCurrent.returned = true; // starter re-enters: the pair's second entry
    } else {
        pairs.push({ starter: current, sub: incoming, returned: false });
    }
}

// True when selecting `newPlayer` at this slot is the LIBERO leaving the court (the original
// player returning), not a substitution. This flows through makeSubstitution() with
// isLibero === false — the "Return original player" chip carries no data-is-libero — so it
// must be recognised here or a libero replacement would be counted and rule-checked.
function isLiberoReturn(team, rotationIndex, newPlayer) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;
    const libero = team === 1 ? state.team1Libero : state.team2Libero;
    if (!libero || String(rotation[rotationIndex]) !== String(libero)) return false;
    return !!subs[rotationIndex] && String(subs[rotationIndex].original) === String(newPlayer);
}

// A slot the LIBERO is currently covering cannot be substituted into in one step. Under FIVB 19
// the libero replacement is undone first (the covered player returns), and only then is a
// substitution possible — so the app must not offer the shortcut.
//
// This is a rule gate, not bookkeeping. Allowing it filed a pair of {starter: <libero>, sub: B},
// because recordSubstitution() reads the slot's current occupant as the starter. That pair then
// matched FIVB 15.6.2 against the covered player forever after: they could never come back on,
// and the refusal quoted the LIBERO's number at the scorer. It also burned a cap entry.
function liberoSlotBlockReason(team, rotationIndex, newPlayer) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;
    const libero = team === 1 ? state.team1Libero : state.team2Libero;

    if (!libero || String(rotation[rotationIndex]) !== String(libero)) return null;

    const covered = subs[rotationIndex] && subs[rotationIndex].original;
    return covered
        ? `The libero is covering #${covered} here — bring #${covered} back on first, then substitute.`
        : 'The libero is on court here — take the libero off first, then substitute.';
}

function showSubModal(team, position, exceptional = false) {
    currentSubTeam = team;
    currentSubPosition = position;
    const modal = document.getElementById('subModal');
    const optionsContainer = document.getElementById('subOptions');
    const currentPlayerEl = document.getElementById('subCurrentPlayer');

    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const players = team === 1 ? state.team1Players : state.team2Players;
    const libero = team === 1 ? state.team1Libero : state.team2Libero;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;

    const rotationIndex = position - 1;
    const currentPlayer = rotation[rotationIndex];

    const isBackRow = [1, 5, 6].includes(position);
    const legal = legalSubs(team, rotationIndex);
    const spare = exceptionalSubs(team, rotationIndex);
    const currentOut = outReason(team, currentPlayer);
    if (currentOut && !legal.length && spare.length) exceptional = true;

    document.getElementById('subModalTitle').textContent = exceptional ? 'Exceptional substitution' : 'Substitute player';
    currentPlayerEl.textContent = `Current: #${currentPlayer} (Position ${position}${isBackRow ? ' - Back Row' : ' - Front Row'})`;

    const playersOnCourt = [...rotation];
    const availableSubs = players.filter(p => !playersOnCourt.includes(p));

    let html = '';

    // v4.21: the first pair-lock reason among the chips we grey out, surfaced on screen below.
    // `title=` tooltips never fire on touch and this app is used on a phone at the scorer's
    // table, so a tooltip alone IS a silent failure. Cap reasons are excluded — the allowance
    // line already states those.
    let lockReason = null;
    const capReasonText = subCapBlockReason(team);
    const noteLockReason = reason => {
        if (reason && !lockReason && reason !== capReasonText) lockReason = reason;
    };

    const makeSubEl = (player, classes, attrs = {}) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = ['sub-option', ...classes].join(' ');
        // Not `disabled`: the reason in `title` must stay reachable with the keyboard.
        if (classes.includes('disabled')) el.setAttribute('aria-disabled', 'true');
        el.dataset.player = player;
        el.textContent = player;
        Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
        return el;
    };

    const fragment = document.createDocumentFragment();

    if (exceptional) {
        spare.forEach(player => fragment.appendChild(makeSubEl(player, [], { 'data-exceptional': 'true' })));
    }

    if (!exceptional && subs[rotationIndex] && currentPlayer !== subs[rotationIndex].original) {
        const original = subs[rotationIndex].original;
        // A starter returning IS an entry (FIVB 15.1) and can be blocked by the cap.
        const reason = substitutionBlockReason(team, rotationIndex, original);
        if (reason) {
            noteLockReason(reason);
            fragment.appendChild(makeSubEl(original, ['return-player', 'disabled'], { title: reason }));
        } else {
            fragment.appendChild(makeSubEl(original, ['return-player'], { title: 'Return original player' }));
        }
    }

    if (!exceptional && libero && !playersOnCourt.includes(libero)) {
        const teamIsServing = state.serving === team;
        const barred = currentOut || outReason(team, libero);
        if (barred) {
            if (!currentOut) noteLockReason(barred);
            fragment.appendChild(makeSubEl(libero, ['libero', 'disabled'], { title: barred }));
        } else if (isBackRow && !(position === 1 && teamIsServing)) {
            // Back-row spot the libero may occupy. Position 1 is allowed while receiving;
            // only barred when this team is serving (the libero cannot serve, FIVB 19.3.1.3).
            fragment.appendChild(makeSubEl(libero, ['libero'], { 'data-is-libero': 'true', title: 'Libero' }));
        } else if (position === 1) {
            fragment.appendChild(makeSubEl(libero, ['libero', 'disabled'], { title: 'Libero cannot serve (FIVB rule 19.3.1.3)' }));
        } else {
            fragment.appendChild(makeSubEl(libero, ['libero', 'disabled'], { title: 'Libero can only sub in back row' }));
        }
    }

    // Every element below is a real substitution — the libero was already handled above and
    // is skipped on the first line, so none of the v4.21 rule/cap gating can touch it.
    availableSubs.forEach(player => {
        if (exceptional || player === libero) return;
        if (subs[rotationIndex] && player === subs[rotationIndex].original) return;

        // v4.21: FIVB 15.6.1 / 15.6.2 pair lock + the per-set substitution cap.
        const reason = substitutionBlockReason(team, rotationIndex, player);
        if (reason) {
            noteLockReason(reason);
            fragment.appendChild(makeSubEl(player, ['disabled'], { title: reason }));
            return;
        }
        fragment.appendChild(makeSubEl(player, []));
    });

    optionsContainer.innerHTML = '';
    if (fragment.childElementCount === 0) {
        optionsContainer.innerHTML = '<p>No substitutes available</p>';
    } else {
        optionsContainer.appendChild(fragment);
    }

    optionsContainer.querySelectorAll('.sub-option:not(.disabled)').forEach(opt => {
        opt.addEventListener('click', handleSubSelect);
    });

    // v4.21 Task 10: show the allowance so a referee sees the limit before tapping, rather
    // than meeting a silently disabled chip. Hidden entirely when no cap is configured.
    const noteEl = document.getElementById('subRuleNote');
    if (noteEl) {
        const cap = getRules().substitutionsPerSet;
        const atLimit = cap != null && subEntriesUsed(team) >= cap;
        const lines = [];
        if (cap != null) {
            lines.push(`Substitutions: ${subEntriesUsed(team)} of ${cap} used${atLimit ? ' — limit reached' : ''}`);
        }
        if (currentOut) lines.push(`${currentOut} They must be substituted now.`);
        else if (lockReason) lines.push(lockReason);
        if (exceptional) {
            lines.push(`FIVB 15.7: this does not count toward the limit, and #${currentPlayer} cannot play again in this match.`);
        } else if (spare.length) {
            lines.push(legal.length
                ? `If neither #${currentPlayer} nor #${legal[0]} can play, make an exceptional substitution (FIVB 15.7).`
                : `No legal substitute is left for #${currentPlayer}. If they are injured or ill, make an exceptional substitution (FIVB 15.7).`);
        } else if (currentOut && !legal.length) {
            lines.push('Nobody can come on: the team is incomplete (FIVB 6.4.3).');
        }
        // escapeHtml per line: reasons interpolate jersey numbers, which are user-entered.
        noteEl.innerHTML = lines.map(escapeHtml).join('<br>');
        noteEl.classList.toggle('at-limit', atLimit);
        noteEl.classList.toggle('hidden', lines.length === 0);
    }
    document.getElementById('subExceptional')?.classList.toggle('hidden', exceptional || !spare.length);
    document.getElementById('subFixLineup')?.classList.toggle('hidden', !setLineup());

    modal.classList.remove('hidden');
}

function handleSubSelect(e) {
    const player = e.target.dataset.player;
    const isLibero = e.target.dataset.isLibero === 'true';

    makeSubstitution(currentSubTeam, currentSubPosition, player, isLibero, e.target.dataset.exceptional === 'true');
    closeSubModal();
}

// A player who is out but back on court (the libero who covered them left) must be replaced.
// Quiet when nobody can come on, or every later point would open a dialog with nothing to choose.
function askForSubstitute() {
    if (state.matchOver || !document.getElementById('deciderSwitchModal').classList.contains('hidden')) return;
    for (const team of [1, 2]) {
        const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
        const index = rotation.findIndex((p, i) => outReason(team, p)
            && (legalSubs(team, i).length || exceptionalSubs(team, i).length));
        if (index !== -1) return showSubModal(team, index + 1);
    }
}

// A libero may cover a substitute: when they leave, the substitution underneath is still on.
function endReplacement(subs, index) {
    if (subs[index].under) subs[index] = subs[index].under;
    else delete subs[index];
}

function makeSubstitution(team, position, newPlayer, isLibero, exceptional) {
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;

    const rotationIndex = position - 1;
    const currentPlayer = rotation[rotationIndex];

    // The libero cannot serve (FIVB 19.3.1.3). Reject only when index 0 is the live server (this
    // team is serving). While receiving, position 1 is a legal back-row spot: the side-out
    // rotation carries the libero off it before this team ever serves. The UI gates it too.
    if (isLibero && rotationIndex === 0 && state.serving === team) return;
    if (isLibero && (outReason(team, newPlayer) || outReason(team, currentPlayer))) return;
    // Read before anything changes: afterwards the slot no longer holds the libero.
    const liberoMove = isLibero || isLiberoReturn(team, rotationIndex, newPlayer);

    // v4.21 Tasks 1 + 10 — defence in depth; showSubModal() already gates the UI.
    // Deliberately scoped to real substitutions: `isLibero` covers the libero coming ON, and
    // isLiberoReturn() covers the libero going back OFF (which arrives here with isLibero
    // false, via the "Return original player" chip). Neither is a substitution under FIVB 19,
    // so neither is rule-checked, recorded, or counted against the cap.
    if (!liberoMove) {
        if (String(newPlayer) === String(currentPlayer)) return; // no-op
        const allowed = exceptional
            ? exceptionalSubs(team, rotationIndex).includes(newPlayer)
            : !substitutionBlockReason(team, rotationIndex, newPlayer);
        if (!allowed) {
            track('substitution_blocked', { team, set: state.currentSet });
            return;
        }
    }

    // After every guard, before any change: a refused action must not leave an undo step.
    pushSnapshot();
    if (!liberoMove) recordSubstitution(team, rotationIndex, newPlayer, exceptional);

    let subType;
    if (isLibero) {
        if (team === 1) {
            state.team1LiberoIn = rotationIndex;
        } else {
            state.team2LiberoIn = rotationIndex;
        }
        subs[rotationIndex] = { original: currentPlayer, under: subs[rotationIndex] };
        subType = 'libero';
    } else if (exceptional) {
        delete subs[rotationIndex]; // the player leaving is out for the match: nobody returns here
        subType = 'exceptional';
    } else if (subs[rotationIndex] && subs[rotationIndex].original === newPlayer) {
        endReplacement(subs, rotationIndex);
        if (team === 1 && state.team1LiberoIn === rotationIndex) {
            state.team1LiberoIn = null;
        } else if (team === 2 && state.team2LiberoIn === rotationIndex) {
            state.team2LiberoIn = null;
        }
        subType = 'revert';
    } else {
        if (!subs[rotationIndex]) {
            subs[rotationIndex] = { original: currentPlayer };
        }
        subType = 'sub';
    }

    rotation[rotationIndex] = newPlayer;
    logEvent(liberoMove ? 'lib' : 'sub', team, { in: newPlayer, out: currentPlayer, ...(exceptional && { ex: 1 }) });
    track('substitution', { team, type: subType, set: state.currentSet });
    updateDisplay();
}

function showReturnToSetupModal() {
    const summary = document.getElementById('returnToSetupScoreSummary');
    const { team1Color, team2Color } = sideColors();

    let rows = '';
    state.setHistory.forEach((s, i) => {
        const t1Won = s.winner === 1;
        rows += `
            <div class="confirm-set-row">
                <span class="${t1Won ? 'confirm-score-winner' : 'confirm-score-loser'}">${s.team1Score}</span>
                <span class="confirm-set-label">Set ${i + 1}</span>
                <span class="${!t1Won ? 'confirm-score-winner' : 'confirm-score-loser'}">${s.team2Score}</span>
            </div>`;
    });
    rows += `
        <div class="confirm-set-row confirm-set-live">
            <span class="confirm-score-winner">${state.team1Score}</span>
            <span class="confirm-set-label confirm-set-label-live">Set ${state.currentSet} · live</span>
            <span class="confirm-score-winner">${state.team2Score}</span>
        </div>`;

    summary.innerHTML = `
        <div class="confirm-team-header">
            <span style="color:${team1Color}">${escapeHtml(state.team1Name)}</span>
            <span class="confirm-sets-label">Sets</span>
            <span style="color:${team2Color}">${escapeHtml(state.team2Name)}</span>
        </div>
        <div class="confirm-sets-tally">
            <span>${state.team1Sets}</span>
            <span class="confirm-tally-sep">–</span>
            <span>${state.team2Sets}</span>
        </div>
        ${rows}`;

    document.getElementById('returnToSetupModal').classList.remove('hidden');
}

function closeReturnToSetupModal() {
    document.getElementById('returnToSetupModal').classList.add('hidden');
}

function confirmReturnToSetup() {
    stopRepeatingVibration();
    closeReturnToSetupModal();
    closeTimeoutModal();
    if (setBreakInterval) { clearInterval(setBreakInterval); setBreakInterval = null; }
    document.getElementById('setBreakModal').classList.add('hidden');
    document.getElementById('deciderSwitchModal').classList.add('hidden');
    closeSubModal();
    closeServeSwitchModal();
    resetToSetup();
}

function closeSubModal() {
    document.getElementById('subModal').classList.add('hidden');
    currentSubTeam = null;
    currentSubPosition = null;
}

function showHistoryModal() {
    const history = loadMatchHistory();
    const listEl = document.getElementById('historyList');

    if (history.length === 0) {
        listEl.innerHTML = '<p class="history-empty">No completed matches yet.</p>';
    } else {
        const hasSheet = document.getElementById('sheetModal'); // not in a page older than this script
        listEl.innerHTML = history.map((entry, i) => {
            const date = new Date(entry.finishedAt);
            const dateStr = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            const timeStr = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            const setsHTML = (entry.setHistory || []).map(s => {
                if (!s.winner) return `<span class="history-set-score">${s.team1Score}–${s.team2Score}</span>`;
                const wc = s.winner === 1 ? (entry.team1Color || '#4a9eff') : (entry.team2Color || '#f5a623');
                const wr = s.winner === 1 ? (entry.team1Rgb || '74,158,255') : (entry.team2Rgb || '245,166,35');
                const ps = `background:rgba(${wr},0.18);color:${wc};border:1px solid rgba(${wr},0.3);`;
                return `<span class="history-set-score" style="${ps}">${s.team1Score}–${s.team2Score}</span>`;
            }).join('');
            return `
                <div class="history-entry">
                    <div class="history-entry-header">
                        <span class="history-winner">${escapeHtml(entry.winner ?? 'No winner')}${entry.early ? ` · ${entry.early === 'abandoned' ? 'abandoned' : 'by forfeit'}` : ''}</span>
                        <span class="history-date">${dateStr} · ${timeStr}</span>
                    </div>
                    <div class="history-teams">
                        <span class="history-team-name">${escapeHtml(entry.team1Name)}</span>
                        <span class="history-sets-tally">${entry.team1Sets} – ${entry.team2Sets}</span>
                        <span class="history-team-name">${escapeHtml(entry.team2Name)}</span>
                    </div>
                    <div class="history-set-scores">${setsHTML}</div>
                    ${entry.record && hasSheet ? `<button type="button" class="btn btn-secondary btn-sm" data-sheet="${i}" aria-label="Match sheet, ${escapeHtml(entry.team1Name)} against ${escapeHtml(entry.team2Name)}">Match sheet</button>` : ''}
                </div>`;
        }).join('');
    }

    document.getElementById('historyModal').classList.remove('hidden');
}

function closeHistoryModal() {
    document.getElementById('historyModal').classList.add('hidden');
}

function updateHistoryButton() {
    const btn = document.getElementById('historyBtn');
    if (!btn) return;
    btn.style.display = loadMatchHistory().length > 0 ? '' : 'none';
}

// ── Match sheet (v4.35) ──────────────────────────────────────────────────
// matchRecord() is a finished match in one plain object, teams as 'A' and 'B'. Match History keeps it,
// and it is all that buildSheet(), the CSV and the JSON read, so an old match prints like the current one.
function matchRecord() {
    const [a, b] = state.team1OriginalId === 'A' ? [1, 2] : [2, 1];
    const team = n => ({
        name: state[`team${n}Name`], players: state[`team${n}Players`],
        captain: state[`team${n}Captain`], libero: state[`team${n}Libero`]
    });
    return {
        format: 1, app: APP_VERSION, info: state.sheetInfo,
        matchType: state.matchType, rules: getRules(), partial: state.partial,
        startedAt: state.matchStartedAt,
        teams: { A: team(a), B: team(b) },
        sets: state.setHistory.map(s => ({ a: s[`team${a}Score`], b: s[`team${b}Score`], startedAt: s.startedAt, endedAt: s.endedAt })),
        log: state.log
    };
}

// The score with the acting team's points first, as a scorer writes it.
const ownScore = (e, team) => (team === 'A' ? `${e.a}:${e.b}` : `${e.b}:${e.a}`);
const pointsOf = (e, team) => (team === 'A' ? e.a : e.b);

// What a scorer would have on paper, from the record alone. The rules it follows are in the scorer's
// manual that FIVB and USA Volleyball publish for international matches.
function buildSheet(record) {
    const remarks = [], sanctions = [];
    const { regularSetPoints, finalSetPoints } = record.rules;
    if (regularSetPoints !== 25 || finalSetPoints !== 15) remarks.push(`Sets to ${regularSetPoints} points, deciding set to ${finalSetPoints}.`);
    if (record.partial) remarks.push('The app was updated during this match. Earlier actions are not on this sheet.');
    else if (record.log.some(e => e.k === 'pt') && !record.log.some(e => e.k === 'lineup')) remarks.push('Kept without player lists.');

    const sets = Array.from({ length: record.matchType }, (_, i) => buildSheetSet(record, i + 1, remarks, sanctions));
    const total = (team, key) => sets.reduce((n, s) => n + (s.played ? s[team][key] : 0), 0);
    const sum = Object.fromEntries(['A', 'B'].map(t => [t, Object.fromEntries(['T', 'S', 'W', 'P'].map(k => [k, total(t, k)]))]));
    const winner = ['A', 'B'].find(t => sum[t].W > record.matchType / 2) ?? null; // null: abandoned
    return { sets, sanctions, remarks, sum, winner };
}

function buildSheetSet(record, set, remarks, sanctions) {
    const events = record.log.filter(e => e.set === set);
    const points = events.filter(e => e.k === 'pt');
    const result = record.sets[set - 1];
    const other = team => (team === 'A' ? 'B' : 'A');
    const end = earlyEnd(record.log), endsHere = end?.set === set;
    // Play stopped here and nobody was given the rest.
    const open = endsHere && (end.how === 'abandoned' || (end.how === 'default' && points.length > 0));
    const forfeit = end?.how === 'default'; // the result is 0:25, but the grid shows what was played
    const shown = !!result || events.some(e => e.k !== 'end');
    // The deciding set writes the team on the left at the court change twice.
    const left = !shown ? null : (events.find(e => e.k === 'sides') ?? points[0] ?? events[0])?.l ?? 'A';
    const { a = 0, b = 0 } = (forfeit && points.at(-1)) || result || {};
    const total = { A: a, B: b };
    // Without every point of the set nobody knows who served when.
    const whole = points.length > 0 && points.length === points.at(-1).a + points.at(-1).b;

    const section = team => ({ team, touts: [], pens: [], cols: Array.from({ length: 6 }, () => ({ no: null, out: false, subs: [], rounds: [] })) });
    // The team that starts the deciding set on the left is written twice: before and after the court change.
    const sections = [section(left), section(left && other(left)), ...(set === record.matchType ? [section(left)] : [])];
    let change = null; // that team's points at the court change
    // Lineups, substitutions and timeouts before the change go into both of its sections.
    const sectionsOf = team => (team !== left ? [sections[1]] : sections.length < 3 ? [sections[0]] : change === null ? [sections[0], sections[2]] : [sections[2]]);

    const turn = { A: 0, B: 0 }; // rotations so far: column I to VI is turn % 6
    const box = team => (sectionsOf(team)[0].cols[turn[team] % 6].rounds[Math.floor(turn[team] / 6)] ??= {});
    const court = { A: [], B: [] }; // who holds each column; a libero only covers them
    let last = null;

    for (const e of events) {
        const { t } = e, at = `Set ${set}, ${t} ${t && ownScore(e, t)}`;
        const col = court[t]?.indexOf(e.out);
        if (e.k === 'lineup') {
            for (const team of ['A', 'B']) {
                court[team] = [...e[team]];
                sectionsOf(team).forEach(s => e[team].forEach((no, i) => { s.cols[i].no = no; }));
            }
        } else if (e.k === 'pt') {
            if (whole) {
                if (!last) box(other(e.sv)).x = true; // it rotates before its first serve
                else if (last.t !== e.sv) box(last.t).v = pointsOf(last, last.t); // the serve was corrected
                // Serving on through the court change: ticked before it already, so not again.
                const goesOn = e.sv === left && sections[0].cols[turn[left] % 6].rounds[Math.floor(turn[left] / 6)]?.tick;
                if (!goesOn) box(e.sv).tick = true;
                if (t !== e.sv) {
                    box(e.sv).v = pointsOf(e, e.sv);
                    turn[t]++;
                }
            }
            if (e.pen) sectionsOf(t)[0].pens.push(pointsOf(e, t));
            last = e;
        } else if (e.k === 'to') {
            sectionsOf(t).forEach(s => s.touts.push(ownScore(e, t)));
        } else if (e.k === 'sides') {
            change = pointsOf(e, left);
        } else if (e.k === 'end') {
            const team = t ?? 'A';
            remarks.push(`Set ${set}, ${team} ${ownScore(e, team)}: ${{
                incomplete: `declared incomplete, the points and sets needed to win go to ${other(team)} (FIVB 6.4.3)`,
                default: 'in default, every set lost to zero (FIVB 6.4)',
                abandoned: 'match abandoned, no winner'
            }[e.how]}.${e.why ? ` Reason: ${e.why}` : ''}`);
        } else if (e.k === 'serve' && e.a + e.b) {
            remarks.push(`${at}: serve given to ${t} by the referee.`);
        } else if (e.k === 'card' || e.k === 'delay') {
            // A jersey can be a letter: "#D" is a player, "D" a delay, "C" the coach.
            const who = e.who ? e.who.replace(/^(?=.*\D)/, '#') : e.staff ?? 'D';
            sanctions.push({ c: e.c, who, team: t, set, at: ownScore(e, t) });
        } else if (e.k === 'sub') {
            if (e.ex) remarks.push(`${at}: exceptional substitution, #${e.out} out, #${e.in} in.`);
            if (col < 0) continue;
            court[t][col] = e.in;
            for (const { cols: { [col]: c } } of sectionsOf(t)) {
                const sub = c.subs.find(s => s.no === e.out && !s.off);
                if (e.ex) { // someone who came on that way has no box: they are in the remarks only
                    if (sub) sub.out = true;
                    else if (c.no === e.out) c.out = true;
                }
                else if (sub && sub.for === e.in) sub.off = ownScore(e, t);
                else c.subs.push({ no: e.in, for: e.out, on: ownScore(e, t) });
            }
        }
    }

    // Points given without play are struck and circled.
    const given = end && set >= end.set;
    if (given) {
        for (const team of ['A', 'B']) {
            for (let n = (endsHere ? pointsOf(end, team) : 0) + 1; n <= total[team]; n++) sectionsOf(team)[0].pens.push(n);
        }
    }
    if (whole && endsHere && !open) { // the opponent wins as if by the next rally
        if (last.t !== end.sv) box(last.t).v = pointsOf(last, last.t); // the serve was corrected
        if (end.sv === end.t) turn[other(end.t)]++;
        if (total[end.t]) box(end.t).v = total[end.t];
    }
    if (whole && !open) {
        // Each team's last points are circled: the winner's in the box of its server, or of the player
        // who would serve next; the loser's where they already are.
        const winner = total.A > total.B ? 'A' : 'B';
        box(winner).v = total[winner];
        for (const team of ['A', 'B']) {
            const final = sections.filter(s => s.team === team)
                .map(s => s.cols[turn[team] % 6].rounds[Math.floor(turn[team] / 6)]).filter(b => b && 'v' in b).pop();
            if (final) final.last = true;
        }
    }
    sections.forEach((s, i) => {
        s.from = i === 2 ? (change ?? total[left] ?? 0) + 1 : 1;
        s.to = i === 0 && sections.length === 3 && change !== null ? change : total[s.team] ?? 0;
    });

    const count = (kind, team) => events.filter(e => e.k === kind && e.t === team && !e.ex).length;
    const scored = team => result?.[team.toLowerCase()] ?? 0;
    const stats = team => ({
        T: count('to', team), S: count('sub', team), P: scored(team),
        W: scored(team) > scored(other(team)) && !(endsHere && end.how === 'abandoned') ? 1 : 0
    });
    return {
        set, played: !!result, shown, open, unplayed: !!given && !points.length, decider: set === record.matchType, sections, change,
        serves: whole ? points[0].sv : null,
        startedAt: result?.startedAt ?? (whole ? points[0].at : null), endedAt: result?.endedAt ?? (whole ? points.at(-1).at : null),
        A: stats('A'), B: stats('B')
    };
}

// The sheet as HTML, laid out like the international one: a section for each team in each set, then
// sanctions, results and signatures. Every value a referee typed goes through esc().
function renderSheet(record) {
    const { sets, sanctions, remarks, sum, winner } = buildSheet(record);
    const esc = v => escapeHtml(v ?? '');
    const name = t => esc(record.teams[t]?.name);
    const ring = (v, on) => (on ? `<i class="ms-ring">${esc(v)}</i>` : esc(v));
    const clock = at => (at ? new Date(at).toLocaleTimeString('sv', { hour: '2-digit', minute: '2-digit' }) : '');
    const mins = (from, to) => (from && to ? Math.round((to - from) / 60000) : null);
    const row = (cells, tag = 'td') => `<tr>${cells.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`;

    // Scored points are struck, a penalty's is circled too, and what was never reached is crossed out.
    const pointsGrid = (s, set) => {
        const cols = set.decider ? 3 : 4;
        const rows = Math.max(set.decider ? 10 : 12, Math.ceil(s.to / cols));
        return Array.from({ length: cols }, (_, c) => {
            const cells = Array.from({ length: rows }, (_, r) => c * rows + r + 1);
            const mark = (list, cls) => list.map(n => `<i class="${cls}${s.pens.includes(n) ? ' ms-ring' : ''}">${n}</i>`).join('');
            if (!set.shown) return `<div>${mark(cells, '')}</div>`;
            const unused = list => (list.length
                ? `<div class="ms-unused" style="flex-grow:${list.length}"><svg viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0H10L0 10H10Z"/></svg>${mark(list, '')}</div>` : '');
            return `<div>${unused(cells.filter(n => n < s.from))}${mark(cells.filter(n => n >= s.from && n <= s.to), 'ms-cut')}${(set.open ? list => mark(list, '') : unused)(cells.filter(n => n > s.to))}</div>`;
        }).join('');
    };

    const teamSection = (s, set, i) => {
        const half = Math.ceil(Math.max(set.decider ? 6 : 8, ...s.cols.map(c => c.rounds.length)) / 2);
        const wide = (value, cls = '') => `<tr class="${cls}">${s.cols.map(c => `<td colspan="2">${value(c)}</td>`).join('')}</tr>`;
        const stack = value => c => c.subs.map(value).join('<br>');
        const service = (c, n) => {
            const r = c.rounds[n - 1];
            return `<td class="ms-serve"><small class="${r?.tick ? 'ms-cut' : ''}">${n}</small>${r?.x ? 'X' : ''}${r && 'v' in r ? ring(r.v, r.last) : ''}</td>`;
        };
        const serves = letter => (set.serves && (set.serves === s.team) === (letter === 'S') ? ring(letter, true) : letter);
        const touts = Array.from({ length: Math.max(2, s.touts.length) }, (_, n) => `<span>${s.touts[n] ?? ':'}</span>`).join('');
        const when = i === 0 ? `<span>Start ${clock(set.startedAt)}</span>` : i === 1 ? `<span>End ${clock(set.endedAt)}</span>` : '';
        return `<div class="ms-section">
            <div class="ms-head"><b>${name(s.team)}</b>${s.team ? ring(s.team, true) : ''}
                ${i === 2 ? `<span>Points at change ${set.change ?? ''}</span>` : `<span>${serves('S')} ${serves('R')}</span>`}${when}</div>
            <table><thead><tr>${['I', 'II', 'III', 'IV', 'V', 'VI'].map(n => `<th colspan="2" scope="col">${n}</th>`).join('')}</tr></thead><tbody>
                ${wide(c => ring(c.no, c.out), 'ms-starters')}
                ${wide(stack(x => ring(x.no, x.off || x.out)))}
                ${wide(c => stack(x => x.on)(c) || ':')}
                ${wide(c => stack(x => x.off ?? ':')(c) || ':')}
                ${Array.from({ length: half }, (_, r) => `<tr>${s.cols.map(c => service(c, r + 1) + service(c, r + 1 + half)).join('')}</tr>`).join('')}
            </tbody></table>
            <div class="ms-points"><div class="ms-grid">${pointsGrid(s, set)}</div><div class="ms-touts"><b>T</b>${touts}</div></div>
        </div>`;
    };

    const setHtml = set => `<section class="ms-set${set.decider ? ' ms-decider' : ''}">
        <h4>Set ${set.set}</h4>${set.sections.map((s, i) => (i === 2 ? '<h4>Change side</h4>' : '') + teamSection(s, set, i)).join('')}</section>`;

    const sanctionRows = Array.from({ length: Math.max(8, sanctions.length) }, (_, i) => {
        const s = sanctions[i];
        return row(s ? [...['W', 'P', 'E', 'D'].map(c => (s.c === c ? esc(s.who) : '')), s.team, s.set, s.at] : Array(7).fill(''));
    }).join('');

    const played = sets.filter(s => s.played);
    const durations = played.filter(s => !s.unplayed).map(s => mins(s.startedAt, s.endedAt));
    const setTime = durations.length && durations.every(m => m !== null) ? durations.reduce((n, m) => n + m, 0) : null;
    const start = played[0]?.startedAt ?? record.startedAt; // the first serve, not the line-ups before it
    const end = earlyEnd(record.log)?.at ?? played.at(-1)?.endedAt;
    const resultRow = (label, A, B) => row([A.T, A.S, A.W, A.P, label, B.P, B.W, B.S, B.T]);
    const results = `<table class="ms-results"><thead>
        <tr><th colspan="4">${name('A')} ${ring('A', true)}</th><th>Set</th><th colspan="4">${ring('B', true)} ${name('B')}</th></tr>
        ${row(['T', 'S', 'W', 'P', '(minutes)', 'P', 'W', 'S', 'T'], 'th')}</thead><tbody>
        ${sets.map(s => (s.played ? resultRow(`${s.set} (${mins(s.startedAt, s.endedAt) ?? ''})`, s.A, s.B) : resultRow(s.set, {}, {}).replace(/undefined/g, ''))).join('')}
        ${resultRow(`Total (${setTime ?? ''})`, sum.A, sum.B)}
        <tr><td colspan="9">Start ${clock(start)} · End ${clock(end)} · Match ${mins(start, end) ?? ''} min</td></tr>
        <tr><th colspan="9">${winner ? `Winner: ${name(winner)}` : 'No winner'} ${Math.max(sum.A.W, sum.B.W)}:${Math.min(sum.A.W, sum.B.W)}</th></tr></tbody></table>`;

    const roster = t => {
        const { players, captain, libero } = record.teams[t];
        const numbers = players.filter(p => p !== libero).map(p => ring(p, p === captain)).join(' ');
        return `<div><h4>${ring(t, true)} ${name(t)}</h4><p>${numbers || (captain ? ring(captain, true) : '')}</p>
            <p>Libero: ${libero ? ring(libero, libero === captain) : '–'}</p></div>`;
    };
    const line = label => `<div class="ms-line">${label}</div>`;

    // The page size is in here so that it applies only while a sheet is open: in styles.css it would turn
    // every printed page of the site sideways, the guides included.
    return `<style>@page { size: A4 landscape; margin: 6mm; }</style><div class="ms">
        <header><b>Match sheet</b><span>Competition: ${esc(record.info.competition)}</span><span>Place: ${esc(record.info.place)}</span>
            <span>Match no.: ${esc(record.info.number)}</span><span>Date: ${record.startedAt ? new Date(record.startedAt).toLocaleDateString('sv') : ''}</span></header>
        <div class="ms-sets">${sets.map(setHtml).join('')}</div>
        <div class="ms-bottom">
            <div><h4>Sanctions</h4><table><thead>${row(['W', 'P', 'E', 'D', 'Team', 'Set', 'Score'], 'th')}</thead><tbody>${sanctionRows}</tbody></table>
                <p>W warning, P penalty, E expulsion, D disqualification. A “D” in W or P is a delay.</p></div>
            <div><h4>Results</h4>${results}</div>
            <div class="ms-rosters">${roster('A')}${roster('B')}<p>The captain is circled.</p></div>
            <div><h4>Remarks</h4><p class="ms-remarks">${remarks.map(esc).join('<br>')}</p>
                ${['Captain A', 'Captain B', 'Scorer', '1st referee', '2nd referee'].map(line).join('')}</div>
        </div>
        <footer>Made with SpikeSheet. Not an official FIVB form.</footer>
    </div>`;
}

let _sheet = null; // the record in #sheetModal

function openSheet(record) {
    _sheet = record;
    document.querySelectorAll('[data-sheet-info]').forEach(input => { input.value = record.info[input.dataset.sheetInfo] || ''; });
    document.getElementById('sheetModal').classList.remove('hidden');
    drawSheet();
    track('sheet_open', { sets: record.sets.length });
}

function drawSheet() {
    const page = document.getElementById('sheetPage');
    page.innerHTML = renderSheet(_sheet);
    // Shrink to fit one A4 page. iPhones and iPads (the only ones with touch-callout) add their own margins
    // and footer: 680 px of height fits and 690 does not. They also ignore @page and start with the paper
    // upright, where only about 960 px fit across and the rest is cut off.
    const sheet = page.querySelector('.ms');
    const widest = CSS.supports('-webkit-touch-callout', 'none') ? 0.88 : 1;
    sheet.style.zoom = Math.min(widest, 670 / (sheet.offsetHeight - 16)); // less its padding on screen
}

// A field saves when it loses focus, which closing the dialog or Ctrl+P does not do by itself.
function saveOpenField() {
    if (document.activeElement?.dataset.sheetInfo) document.activeElement.blur();
}

function closeSheet() {
    saveOpenField();
    document.getElementById('sheetModal').classList.add('hidden');
    document.getElementById('sheetPage').innerHTML = '';
}

function saveSheetInfo(field, value) {
    _sheet.info[field] = value.trim();
    drawSheet();
    if (!_sheet.startedAt) return; // before v3.07: nothing tells this match from another
    // The match on screen and its history entry are two copies of one record.
    if (_sheet.startedAt === state.matchStartedAt) {
        state.sheetInfo = { ..._sheet.info };
        saveState();
    }
    const history = loadMatchHistory();
    const entry = history.find(e => e.record && e.record.startedAt === _sheet.startedAt);
    if (!entry) return;
    entry.record.info = _sheet.info;
    if (!writeHistory(history)) showNotice('These details can’t be saved: storage full or blocked. They are on this sheet until you close it.');
}

const sheetFileName = () => {
    const slug = text => [...text.toLowerCase()].slice(0, 30).join('').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    return ['spikesheet', new Date(_sheet.startedAt || Date.now()).toLocaleDateString('sv'), slug(_sheet.teams.A.name), slug(_sheet.teams.B.name)].filter(Boolean).join('-');
};

function printSheet() {
    track('sheet_export', { format: 'print' }); // before the title below, which holds the team names
    const title = document.title;
    document.title = sheetFileName(); // the name a browser gives the PDF
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
}

async function saveFile(name, type, text) {
    const file = new File([text], name, { type });
    // On a phone the share sheet can save, send or print it. A computer downloads it.
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { return await navigator.share({ files: [file] }); }
        catch (err) { if (err.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function exportSheet(format) {
    const [type, text] = format === 'csv' ? ['text/csv', matchCsv(_sheet)] : ['application/json', JSON.stringify(_sheet, null, 2)];
    track('sheet_export', { format });
    return saveFile(`${sheetFileName()}.${format}`, type, text);
}

function matchCsv(record) {
    const name = team => record.teams[team]?.name; // not every action belongs to a team
    // A typed name can start with = + - or @, which a spreadsheet would run as a formula.
    const cell = v => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const time = at => new Date(at).toLocaleString('sv'); // Swedish dates sort: 2026-12-26 19:30:00
    const rows = [['Set', 'Time', name('A'), name('B'), 'Event'],
        ...record.log.map(e => [e.set, time(e.at), e.a, e.b, eventText(e, name)])];
    return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n'); // the mark tells Excel it is UTF-8
}

// ── Changelog modal ──────────────────────────────────────────────────────
function renderChangelogModal() {
    const listEl = document.getElementById('changelogList');
    listEl.innerHTML = CHANGELOG_ENTRIES.map(entry => `
        <div class="changelog-entry">
            <div class="changelog-entry-header">
                <span class="changelog-version">${escapeHtml(entry.version)}</span>
                <span class="changelog-date">${escapeHtml(entry.date)}</span>
            </div>
            <ul class="changelog-changes">
                ${entry.changes.map(c => `<li>${escapeHtml(c)}</li>`).join('')}
            </ul>
        </div>`).join('');
}

function openChangelogModal() {
    renderChangelogModal();
    document.getElementById('changelogModal').classList.remove('hidden');
    track('changelog_open');
}

function closeChangelogModal() {
    document.getElementById('changelogModal').classList.add('hidden');
}

function checkLiberoFrontRow(team) {
    const libero = team === 1 ? state.team1Libero : state.team2Libero;
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;
    const liberoIn = team === 1 ? state.team1LiberoIn : state.team2LiberoIn;

    if (!libero || liberoIn === null) return;

    [1, 2, 3].forEach(idx => { // positions 2-4
        if (rotation[idx] === libero && subs[idx]) {
            rotation[idx] = subs[idx].original;
            logEvent('lib', team, { in: subs[idx].original, out: libero });
            endReplacement(subs, idx);
            if (team === 1) {
                state.team1LiberoIn = null;
            } else {
                state.team2LiberoIn = null;
            }
        }
    });
}

// FIVB rule 19.3.1.3: the libero cannot serve. Position 1 (array index 0) is the
// server, which is technically a back-row spot so checkLiberoFrontRow does not
// cover it. If a rotation brings the libero into index 0, force them out and
// restore the original player they replaced.
function checkLiberoAtServer(team) {
    const libero = team === 1 ? state.team1Libero : state.team2Libero;
    const rotation = team === 1 ? state.team1Rotation : state.team2Rotation;
    const subs = team === 1 ? state.team1Subs : state.team2Subs;
    const liberoIn = team === 1 ? state.team1LiberoIn : state.team2LiberoIn;

    if (!libero || liberoIn === null) return;

    if (rotation[0] === libero && subs[0]) {
        rotation[0] = subs[0].original;
        logEvent('lib', team, { in: subs[0].original, out: libero });
        endReplacement(subs, 0);
        if (team === 1) {
            state.team1LiberoIn = null;
        } else {
            state.team2LiberoIn = null;
        }
    }
}

function switchSides() {
    [state.team1Name, state.team2Name] = [state.team2Name, state.team1Name];
    [state.team1Sets, state.team2Sets] = [state.team2Sets, state.team1Sets];
    [state.team1Players, state.team2Players] = [state.team2Players, state.team1Players];
    [state.team1Captain, state.team2Captain] = [state.team2Captain, state.team1Captain];
    [state.team1Libero, state.team2Libero] = [state.team2Libero, state.team1Libero];
    [state.team1OriginalId, state.team2OriginalId] = [state.team2OriginalId, state.team1OriginalId];
    [state.lastStartingRotation1, state.lastStartingRotation2] = [state.lastStartingRotation2, state.lastStartingRotation1];

    state.setHistory = state.setHistory.map(set => ({
        ...set,
        winner: set.winner === 1 ? 2 : 1,
        team1Score: set.team2Score,
        team2Score: set.team1Score,
        points: (set.points || []).map(p => ({
            ...p,
            team: p.team === 1 ? 2 : 1,
            team1Score: p.team2Score,
            team2Score: p.team1Score
        }))
    }));
}

function swapTeams() {
    switchSides();
    [state.team1Score, state.team2Score] = [state.team2Score, state.team1Score];
    [state.team1Timeouts, state.team2Timeouts] = [state.team2Timeouts, state.team1Timeouts];
    [state.team1Rotation, state.team2Rotation] = [state.team2Rotation, state.team1Rotation];
    [state.team1Subs, state.team2Subs] = [state.team2Subs, state.team1Subs];
    // v4.21: the pair log is team-specific (unlike techTimeoutsFired), so it must swap.
    [state.team1SubPairs, state.team2SubPairs] = [subPairs(2), subPairs(1)];
    [state.team1LiberoIn, state.team2LiberoIn] = [state.team2LiberoIn, state.team1LiberoIn];

    state.serving = state.serving === 1 ? 2 : 1;
    state.firstServer = state.firstServer === 1 ? 2 : 1;

    state.currentSetPoints = state.currentSetPoints.map(point => ({
        ...point,
        team: point.team === 1 ? 2 : 1,
        team1Score: point.team2Score,
        team2Score: point.team1Score
    }));

    state.pointHistory = state.pointHistory.map(snap => ({
        ...snap,
        team1Score: snap.team2Score,
        team2Score: snap.team1Score,
        team1Sets: snap.team2Sets,
        team2Sets: snap.team1Sets,
        serving: snap.serving === 1 ? 2 : 1,
        team1Rotation: snap.team2Rotation,
        team2Rotation: snap.team1Rotation,
        team1Subs: snap.team2Subs,
        team2Subs: snap.team1Subs,
        // v4.21: team-specific, so it swaps with everything else. currentSetStartedAt is
        // deliberately absent — it is team-neutral and the `...snap` spread carries it over.
        team1SubPairs: snap.team2SubPairs,
        team2SubPairs: snap.team1SubPairs,
        team1LiberoIn: snap.team2LiberoIn,
        team2LiberoIn: snap.team1LiberoIn,
        // Team-specific, so they swap. techTimeoutsFired and the list lengths are team-neutral
        // and ride the `...snap` spread.
        team1Timeouts: snap.team2Timeouts,
        team2Timeouts: snap.team1Timeouts,
        firstServer: snap.firstServer === 1 ? 2 : 1
    }));

    updateDisplay();
}

function maybeTriggerDeciderSwitch() {
    if (state.deciderSideSwitched) return;
    if (state.matchOver) return;
    if (!isDeciderSet()) return;
    const sw = deciderSwitchPoint();
    if (state.team1Score < sw && state.team2Score < sw) return;
    showDeciderSwitchModal();
}

function showDeciderSwitchModal() {
    const scoreEl = document.getElementById('deciderSwitchScore');
    const { team1Color, team2Color } = sideColors();
    const colon = courtOnly('<span class="court-only">:</span>'); // "Under 18: 8"
    scoreEl.innerHTML =
        `<span style="color:${team1Color}">${escapeHtml(state.team1Name)}${colon} ${state.team1Score}</span>` +
        ` <span class="decider-switch-sep">·</span> ` +
        `<span style="color:${team2Color}">${escapeHtml(state.team2Name)}${colon} ${state.team2Score}</span>`;
    vibrateDevice([300, 100, 300, 100, 500]);
    document.getElementById('deciderSwitchModal').classList.remove('hidden');
}

function maybeTriggerTechnicalTimeout() {
    const rules = getRules();
    if (!rules.technicalTimeouts) return;
    if (state.matchOver || isDeciderSet()) return;
    const leadScore = Math.max(state.team1Score, state.team2Score);
    for (const threshold of TECH_TIMEOUT_THRESHOLDS) {
        if (threshold >= rules.regularSetPoints) continue;        // degenerate-config guard
        if (leadScore >= threshold && !state.techTimeoutsFired.includes(threshold)) {
            // No undo step of its own: it belongs to the point that caused it. With one, undoing
            // it would re-arm the threshold while the score stayed at 8.
            state.techTimeoutsFired.push(threshold);              // mark BEFORE showing
            logEvent('tto', null);
            track('technical_timeout', { set: state.currentSet, threshold,
                t1_score: state.team1Score, t2_score: state.team2Score });
            vibrateDevice([250]);
            SoundFX.play('techTimeout');
            updateDisplay();
            showTimeoutModal({ title: 'Technical timeout', durationSec: TECH_TIMEOUT_DURATION });
            return;
        }
    }
}

function closeDeciderSwitchModal() {
    const modal = document.getElementById('deciderSwitchModal');
    if (modal.classList.contains('hidden')) return;
    state.deciderSideSwitched = true;
    logEvent('sides', null);
    modal.classList.add('hidden');
    track('decider_side_switch', {
        t1_score: state.team1Score,
        t2_score: state.team2Score
    });
    swapTeams();
}

// ── Saved teams, rule presets, share links (v4.31) ──
// One sanitizer per type, shared by the loaders, the upserts and the share decoder: storage and
// links are both untrusted. Each builds its object literally in a fixed key order, because 'same'
// detection and share round-trips compare with JSON.stringify. They reject; they never repair.
function savedKey(name) { return String(name).trim().toLowerCase(); }

function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

function cleanItemName(v, max) {
    if (typeof v !== 'string') return null;
    const s = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
    const len = [...s].length;
    return len >= 1 && len <= max ? s : null;
}

// Accepts exactly what validateSetup() accepts for one team (a captain with no roster is legal),
// so a team that just started a match can always be saved.
function sanitizeTeam(raw) {
    if (!isPlainObject(raw) || !Array.isArray(raw.players)) return null;
    const name = cleanItemName(raw.name, TEAM_NAME_MAX);
    if (name === null || raw.players.length > TEAM_PLAYERS_MAX) return null;
    if (!raw.players.every(p => typeof p === 'string' || Number.isFinite(p))) return null;
    const players = raw.players.map(p => String(p).trim());
    const role = v => (v == null ? '' : String(v).trim()) || null;
    const captain = role(raw.captain), libero = role(raw.libero);
    if (validateSetup(name, '', players, [], captain, null, libero, null).length) return null;
    if (typeof raw.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.color)) return null;
    return { name, players, captain, libero, color: raw.color.toLowerCase() };
}

// Exactly RULE_KEYS, in order. Missing or invalid → the default; substitutionsPerSet null stays null.
function sanitizeRules(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const out = {};
    for (const key of RULE_KEYS) {
        const v = src[key] === undefined ? undefined : coerceSettingValue(key, src[key]);
        out[key] = v === undefined ? DEFAULT_SETTINGS[key] : v;
    }
    return out;
}

function sanitizePreset(raw) {
    if (!isPlainObject(raw) || !isPlainObject(raw.rules)) return null;
    const name = cleanItemName(raw.name, PRESET_NAME_MAX);
    const matchType = Number(raw.matchType);
    if (name === null || (matchType !== 3 && matchType !== 5)) return null;
    return { name, matchType, rules: sanitizeRules(raw.rules) };
}

// Never throws, never writes: bad entries and later duplicate keys are dropped, not repaired.
function readSavedList(storageKey, sanitize, max) {
    try {
        const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (!Array.isArray(parsed)) return [];
        const out = [], seen = new Set();
        for (const raw of parsed) {
            const item = sanitize(raw);
            if (!item || seen.has(savedKey(item.name))) continue;
            seen.add(savedKey(item.name));
            out.push(item);
            if (out.length >= max) break;
        }
        return out;
    } catch (_) { return []; }
}

function writeSavedList(storageKey, list) {
    try { localStorage.setItem(storageKey, JSON.stringify(list)); return true; } catch (_) { return false; }
}

function indexOfSaved(list, name) {
    const key = savedKey(name);
    return list.findIndex(x => savedKey(x.name) === key);
}

function loadSavedTeams() { return readSavedList(SAVED_TEAMS_KEY, sanitizeTeam, SAVED_TEAMS_MAX); }
function writeSavedTeams(list) { return writeSavedList(SAVED_TEAMS_KEY, list); }
function loadRulePresets() { return readSavedList(RULE_PRESETS_KEY, sanitizePreset, RULE_PRESETS_MAX); }
function writeRulePresets(list) { return writeSavedList(RULE_PRESETS_KEY, list); }

// Upserts return the previous version of THIS key only (prevItem), never a list snapshot: undo
// re-upserts or deletes one item, so a Start Match auto-save inside the undo window survives.
// A failed storage write is swallowed, as in saveSettings().
function upsertSavedTeam(raw) {
    const item = sanitizeTeam(raw);
    if (!item) return { status: 'invalid', item: null, prevItem: null };
    const list = loadSavedTeams(), i = indexOfSaved(list, item.name);
    const prevItem = i < 0 ? null : list[i];
    const same = !!prevItem && JSON.stringify(prevItem) === JSON.stringify(item);
    if (same && i === 0) return { status: 'same', item, prevItem };
    // An unchanged reuse still moves the team to the top: the list is most-recently-USED, so a
    // team used every week must never be the one the 30-team cap evicts.
    if (i >= 0) list.splice(i, 1);
    list.unshift(item); // most recently saved first; the slice evicts the oldest
    writeSavedTeams(list.slice(0, SAVED_TEAMS_MAX));
    return { status: same ? 'same' : prevItem ? 'updated' : 'added', item, prevItem };
}

function deleteSavedTeam(key) {
    const list = loadSavedTeams(), i = indexOfSaved(list, key);
    if (i < 0) return { removed: null };
    const removed = list.splice(i, 1)[0];
    writeSavedTeams(list);
    return { removed };
}

// Presets keep insertion order and refuse at the cap. The key check runs first, so updating an
// existing preset at the cap still succeeds (an undo of an update relies on this).
function upsertRulePreset(raw) {
    const item = sanitizePreset(raw);
    if (!item) return { status: 'invalid', item: null, prevItem: null };
    const list = loadRulePresets(), i = indexOfSaved(list, item.name);
    const prevItem = i < 0 ? null : list[i];
    if (prevItem && JSON.stringify(prevItem) === JSON.stringify(item)) return { status: 'same', item, prevItem };
    if (i >= 0) list[i] = item;
    else if (list.length >= RULE_PRESETS_MAX) return { status: 'full', item, prevItem: null };
    else list.push(item);
    writeRulePresets(list);
    return { status: prevItem ? 'updated' : 'added', item, prevItem };
}

function deleteRulePreset(key) {
    const list = loadRulePresets(), i = indexOfSaved(list, key);
    if (i < 0) return { removed: null };
    const removed = list.splice(i, 1)[0];
    writeRulePresets(list);
    return { removed };
}

// Share payload: {v:1, t:'team'|'rules', d:item} → UTF-8 → base64url. Links live on in chat
// histories, so a future shape change bumps v and keeps a v1 decode branch.
function b64urlEncode(str) {
    let bin = '';
    for (const b of new TextEncoder().encode(str)) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s) {
    try {
        const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
        const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
        if (bin.length > SHARE_BYTES_MAX) return null;
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
    } catch (_) { return null; }
}

function encodeShare(type, item) { return b64urlEncode(JSON.stringify({ v: 1, t: type, d: item })); }

// Never throws and never logs: the payload is attacker-controlled. Length and charset are checked
// before decoding; `t` is matched explicitly (an object lookup would reach the prototype).
function decodeShare(payload) {
    try {
        if (typeof payload !== 'string' || payload.length > SHARE_ENC_MAX || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
        const json = b64urlDecode(payload);
        if (json === null) return null;
        const o = JSON.parse(json);
        if (!isPlainObject(o) || o.v !== 1 || !isPlainObject(o.d)) return null;
        const item = o.t === 'team' ? sanitizeTeam(o.d) : o.t === 'rules' ? sanitizePreset(o.d) : null;
        return item ? { type: o.t, item } : null;
    } catch (_) { return null; }
}

// Accepts a full link or a bare payload (the paste box).
function extractSharePayload(text) {
    const s = String(text ?? '').trim();
    const m = s.match(/#share=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]+$/.test(s) ? s : null;
}

function buildShareUrl(type, item) {
    return location.origin + location.pathname + '#share=' + encodeShare(type, item);
}

// Decode + upsert. Touches no DOM and no match state; the caller owns messages and undo.
function importShare(payload) {
    const d = decodeShare(payload);
    if (!d) return { status: 'invalid', type: null, item: null, prevItem: null };
    const r = d.type === 'team' ? upsertSavedTeam(d.item) : upsertRulePreset(d.item);
    return { status: r.status, type: d.type, item: r.item, prevItem: r.prevItem };
}

// ── Saved teams wiring + toast (v4.31) ──
let _noticeTimer = null, _noticeUndo = null;
function announce(text) {
    const el = document.getElementById('appLive');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text || ''; }, 50); // re-announces identical consecutive messages
}
function focusFirst(...cands) {
    for (const el of cands) {
        if (el && el.offsetParent !== null) { el.focus(); return el; }
    }
    return null;
}
function focusInNotice() {
    const n = document.getElementById('appNotice');
    return !!(n && n.contains(document.activeElement));
}
let _noticeAfterUndo = null;
function hideNotice() {
    clearTimeout(_noticeTimer); _noticeUndo = null; _noticeAfterUndo = null;
    const n = document.getElementById('appNotice');
    if (n) n.classList.remove('is-on');
}
// One toast at a time; Undo is one-shot and only offered when the caller supplies a fn.
function showNotice(text, undoFn, afterUndo) {
    const n = document.getElementById('appNotice');
    if (!n) return;
    clearTimeout(_noticeTimer);
    document.getElementById('appNoticeText').textContent = text;
    _noticeUndo = undoFn || null;
    _noticeAfterUndo = afterUndo || null;
    announce(text);
    document.getElementById('appNoticeUndo').classList.toggle('hidden', !undoFn);
    n.classList.add('is-on');
    _noticeTimer = setTimeout(hideNotice, undoFn ? 10000 : 6000);
}

const SAVED_ICONS = {
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
    del: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14M10 11v6M14 11v6"/>'
};
function savedIconBtn(act, label, icon) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-secondary btn-icon'; b.dataset.act = act;
    b.setAttribute('aria-label', label);
    b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon + '</svg>';
    return b;
}

function renderSavedTeams() {
    const teams = loadSavedTeams();
    [1, 2].forEach(side => {
        const toggle = document.getElementById('savedTeamsToggle' + side);
        const list = document.getElementById('savedTeamsList' + side);
        if (!toggle || !list) return;
        toggle.textContent = `Saved teams (${teams.length})`;
        toggle.classList.toggle('hidden', !teams.length);
        if (!teams.length) { list.classList.add('hidden'); toggle.setAttribute('aria-expanded', 'false'); }
        list.textContent = '';
        teams.forEach(t => {
            const li = document.createElement('li'); li.className = 'saved-row';
            const load = document.createElement('button');
            load.type = 'button'; load.className = 'saved-load'; load.dataset.act = 'load';
            li.dataset.key = savedKey(t.name);
            const dot = document.createElement('span'); dot.className = 'saved-dot'; dot.style.background = t.color;
            const nm = document.createElement('span'); nm.className = 'saved-name'; nm.textContent = t.name;
            const meta = document.createElement('span'); meta.className = 'saved-meta';
            meta.textContent = t.players.length || t.captain || t.libero
                ? `${t.players.length} players` + (t.captain ? ` · C ${t.captain}` : '') + (t.libero ? ` · L ${t.libero}` : '')
                : 'No roster';
            load.append(dot, nm, meta);
            li.append(load, savedIconBtn('share', `Share ${t.name}`, SAVED_ICONS.share), savedIconBtn('delete', `Delete ${t.name}`, SAVED_ICONS.del));
            list.appendChild(li);
        });
    });
}

function loadTeamIntoCard(side, t) {
    document.getElementById(`team${side}Name`).value = t.name;
    document.getElementById(`team${side}Players`).value = t.players.join(', ');
    document.getElementById(`team${side}Captain`).value = t.captain || '';
    document.getElementById(`team${side}Libero`).value = t.libero || '';
    const cs = getComputedStyle(document.documentElement);
    const c1 = side === 1 ? t.color : cs.getPropertyValue('--team1-color').trim();
    const c2 = side === 2 ? t.color : cs.getPropertyValue('--team2-color').trim();
    applyTeamColors(c1, c2);
    document.getElementById('setupError').classList.add('hidden');
}

function onSavedListClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const list = e.currentTarget, side = parseInt(list.dataset.side);
    const row = btn.closest('.saved-row');
    const key = row && row.dataset.key;
    const team = loadSavedTeams().find(t => savedKey(t.name) === key);
    if (!team) { renderSavedTeams(); return; }
    if (btn.dataset.act === 'load') {
        loadTeamIntoCard(side, team);
        list.classList.add('hidden');
        const tg = document.getElementById('savedTeamsToggle' + side);
        tg.setAttribute('aria-expanded', 'false'); tg.focus();
        track('saved_team_loaded', { side });
    } else if (btn.dataset.act === 'delete') {
        const idx = [...list.children].indexOf(row);
        const { removed } = deleteSavedTeam(team.name);
        renderSavedTeams();
        const rows = [...list.querySelectorAll('.saved-load')];
        focusFirst(rows[idx], rows[idx - 1], document.getElementById('savedTeamsToggle' + side), document.getElementById(`team${side}Name`));
        // Per-item undo: a whole-list rewind would erase auto-saves made during the toast.
        if (removed) showNotice(`Deleted ${removed.name}`, () => { upsertSavedTeam(removed); renderSavedTeams(); }, () => {
            const k = savedKey(removed.name);
            const r = [...list.children].find(li => li.dataset.key === k);
            return !!focusFirst(r && r.querySelector('.saved-load'), document.getElementById('savedTeamsToggle' + side));
        });
    } else if (btn.dataset.act === 'share') {
        shareSavedItem('team', team);
    }
}

function splitJerseys(id) { return document.getElementById(id).value.split(',').map(n => n.trim()).filter(n => n); }

function autoSaveTeams() {
    const isDef = n => ['team a', 'team b'].includes(savedKey(n));
    const val = id => document.getElementById(id).value;
    const sides = [
        { name: val('team1Name'), players: splitJerseys('team1Players'), captain: val('team1Captain') || null, libero: val('team1Libero') || null, colorInputId: 'team1Color' },
        { name: val('team2Name'), players: splitJerseys('team2Players'), captain: val('team2Captain') || null, libero: val('team2Libero') || null, colorInputId: 'team2Color' }
    ];
    sides.forEach(s => {
        const blank = !s.players.length && !s.captain && !s.libero;
        // A score-only match leaves the player list empty. That must not erase a saved one.
        const saved = loadSavedTeams().find(t => savedKey(t.name) === savedKey(s.name));
        if (!savedKey(s.name) || (isDef(s.name) && blank) || (!s.players.length && saved?.players.length)) return;
        upsertSavedTeam({ name: s.name, players: s.players, captain: s.captain, libero: s.libero, color: val(s.colorInputId) });
    });
    renderSavedTeams();
}

// ── Rule presets wiring (v4.31) ──
// Applying a preset writes ONLY settings (never state): state.rules stays frozen mid-match.
function currentMatchType() {
    const r = document.querySelector('input[name="matchType"]:checked');
    return r && r.value === '5' ? 5 : 3;
}
function rulesSummaryText(r) {
    const subs = r.substitutionsPerSet === null ? 'subs unlimited'
        : r.substitutionsPerSet === 0 ? 'no subs' : `${r.substitutionsPerSet} subs`;
    const b = r.setBreakDuration, brk = `${Math.floor(b / 60)}:${String(b % 60).padStart(2, '0')}`;
    return `Sets to ${r.regularSetPoints} · decider to ${r.finalSetPoints} · ${r.timeoutsPerSet} timeouts (${r.timeoutDuration}s) · ${subs} · break ${brk}`
        + (r.technicalTimeouts ? ' · tech timeouts' : '');
}
function presetMatches(p) {
    return p.matchType === currentMatchType() && RULE_KEYS.every(k => p.rules[k] === settings[k]);
}
let _presetHint = null; // name of the preset last applied/saved, so identical twins pick the right one
function activePreset(list) {
    const hit = list.find(p => savedKey(p.name) === savedKey(_presetHint || '') && presetMatches(p));
    return hit || list.find(presetMatches) || null;
}
function setPresetStatus(msg, isErr) {
    const el = document.getElementById('presetStatus');
    el.textContent = msg || ''; el.classList.toggle('hidden', !msg); el.classList.toggle('is-error', !!isErr);
    if (msg) announce(msg);
}
function refreshPresetUI() {
    const sel = document.getElementById('presetSelect');
    if (!sel) return;
    const list = loadRulePresets(), act = activePreset(list);
    sel.textContent = '';
    const custom = document.createElement('option');
    custom.value = ''; custom.textContent = 'Custom rules'; custom.disabled = true;
    sel.appendChild(custom);
    list.forEach(p => {
        const o = document.createElement('option');
        o.value = p.name; o.textContent = p.name; sel.appendChild(o);
    });
    sel.value = act ? act.name : '';
    sel.classList.toggle('hidden', !list.length);
    document.getElementById('rulesSummary').textContent = rulesSummaryText(snapshotRules());
    document.getElementById('presetShareBtn').classList.toggle('hidden', !act);
    document.getElementById('presetDeleteBtn').classList.toggle('hidden', !act);
}
function setMatchTypeRadio(n) {
    const r = document.querySelector(`input[name="matchType"][value="${n}"]`);
    if (r) r.checked = true;
}
function applyPreset(p) {
    RULE_KEYS.forEach(k => { settings[k] = p.rules[k]; });
    settings.matchType = p.matchType;
    setMatchTypeRadio(p.matchType);
    saveSettings(); syncSettingsInputs();
    _presetHint = p.name;
    refreshPresetUI();
    track('preset_applied');
}
function hidePresetSaveRow() {
    document.getElementById('presetSaveRow').classList.add('hidden');
    document.getElementById('presetSaveBtn').focus();
}
function confirmPresetSave() {
    const name = document.getElementById('presetName').value;
    const r = upsertRulePreset({ name, matchType: currentMatchType(), rules: snapshotRules() });
    if (r.status === 'invalid') return setPresetStatus('Give the preset a name.', true);
    if (r.status === 'full') return setPresetStatus(`You already have ${RULE_PRESETS_MAX} presets — delete one first.`, true);
    setPresetStatus('');
    document.getElementById('presetSaveRow').classList.add('hidden');
    _presetHint = r.item.name;
    refreshPresetUI();
    document.getElementById('presetSaveBtn').focus();
    // Per-item undo (never a list rewind) so toast-window auto-saves survive.
    if (r.status === 'added') showNotice(`Saved preset ${r.item.name}`, () => { deleteRulePreset(r.item.name); refreshPresetUI(); }, presetFocus);
    else if (r.status === 'updated') showNotice(`Updated preset ${r.item.name}`, () => { upsertRulePreset(r.prevItem); refreshPresetUI(); }, presetFocus);
    else showNotice(`Preset ${r.item.name} is already saved`);
}

// ── Share links and import (v4.31) ──
// Never routes, never touches `state`, never saves state: a link opened mid-match must leave the
// restored match byte-identical. An imported preset is saved, never auto-applied.
function setImportStatus(msg, isErr) {
    const el = document.getElementById('importStatus');
    el.textContent = msg || ''; el.classList.toggle('hidden', !msg); el.classList.toggle('is-error', !!isErr);
    if (msg) announce(msg);
}
function handleIncomingShare(payload, source) {
    if (source === 'link') payload = extractSharePayload('#share=' + payload) ?? '';
    const r = importShare(payload);
    track('share_import', { type: r.type || 'unknown', source, result: r.status }); // never names or payloads
    let msg, undo = null;
    if (r.status === 'invalid') msg = "That isn't a valid SpikeSheet team or rules link.";
    else if (r.status === 'full') msg = `You already have ${RULE_PRESETS_MAX} rule presets — delete one, then import again.`;
    else {
        const q = `${r.type === 'team' ? 'Team' : 'Preset'} "${r.item.name}"`;
        msg = r.status === 'same' ? `${q} is already saved.` : r.status === 'added' ? `${q} saved.` : `${q} updated from the link.`;
        if (r.status === 'updated') {
            const prev = r.prevItem; // A6: restore this one item, never rewind the list
            undo = () => { r.type === 'team' ? upsertSavedTeam(prev) : upsertRulePreset(prev); renderSavedTeams(); refreshPresetUI(); };
        }
        if (_currentScreen !== 'setup') msg += " It'll be ready at your next match setup.";
    }
    renderSavedTeams(); refreshPresetUI();
    if (source === 'paste') {
        if (r.status === 'invalid' || r.status === 'full') { setImportStatus(msg, true); return r.status; }
        document.getElementById('importInput').value = '';
        setImportStatus('');
    }
    showNotice(msg, undo, () => {
        if (_currentScreen !== 'setup') return false;
        return !!focusFirst(document.getElementById('savedTeamsToggle1'), document.getElementById('presetSaveBtn'));
    });
    return r.status;
}
function runPasteImport() {
    handleIncomingShare(extractSharePayload(document.getElementById('importInput').value) ?? '', 'paste');
}

// For browsers without navigator.clipboard (any plain http address) and in-app ones that refuse it.
async function copyText(text) {
    try { return await navigator.clipboard.writeText(text); } catch (_) { /* the old way, below */ }
    const box = document.createElement('textarea'), before = document.activeElement;
    box.value = text;
    box.readOnly = true; // no phone keyboard
    box.style.cssText = 'position: fixed; top: 0; opacity: 0;';
    document.body.appendChild(box);
    box.select();
    box.setSelectionRange(0, text.length); // iPhones
    const copied = document.execCommand('copy');
    box.remove();
    before?.focus({ preventScroll: true });
    if (!copied) throw new Error('copy refused');
}

// 'share' or 'clipboard' for what worked, null if the user closed the share sheet. Throws if nothing worked.
// Called straight from a click, so navigator.share keeps its user activation.
async function shareOrCopy(data, text) {
    if (navigator.share) {
        try {
            await navigator.share(data);
            return 'share';
        } catch (err) {
            if (['AbortError', 'InvalidStateError'].includes(err?.name)) return null; // closed, or still open from the tap before
        }
    }
    await copyText(text);
    return 'clipboard';
}

async function shareSavedItem(type, item) {
    const url = buildShareUrl(type, item);
    try {
        const method = await shareOrCopy({ title: 'SpikeSheet', text: `SpikeSheet ${type === 'team' ? 'team' : 'rules'}: ${item.name}`, url }, url);
        if (!method) return;
        if (method === 'clipboard') showNotice('Link copied.');
        track('share_link', { type, method });
    } catch (_) { showNotice("Couldn't copy the link."); }
}

function initImport() {
    const $ = id => document.getElementById(id);
    $('importToggle').addEventListener('click', e => {
        const open = $('importPanel').classList.toggle('hidden') === false;
        e.currentTarget.setAttribute('aria-expanded', String(open));
        if (open) $('importInput').focus();
    });
    $('importGo').addEventListener('click', runPasteImport);
    $('importInput').addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); runPasteImport(); }
    });
}

// Focus leaving the hidden toast: an open modal's dialog first (the toast floats above modals, and
// focus outside the dialog escapes its trap), else Start on setup, else nowhere.
function noticeFocusFallback() {
    const open = MODAL_IDS.map(id => document.getElementById(id)).find(m => m && !m.classList.contains('hidden'));
    const dialog = open && open.querySelector('.modal-content');
    if (dialog) { dialog.focus(); return; }
    if (!(_currentScreen === 'setup' && focusFirst(document.getElementById('startMatch')))) document.activeElement.blur();
}

function initSavedItems() {
    document.getElementById('appNoticeClose').addEventListener('click', () => {
        const was = focusInNotice();
        hideNotice();
        if (was) noticeFocusFallback();
    });
    document.getElementById('appNoticeUndo').addEventListener('click', () => {
        const fn = _noticeUndo, after = _noticeAfterUndo, was = focusInNotice();
        hideNotice(); if (fn) fn();
        if (was && !(after && after())) noticeFocusFallback();
    });
    [1, 2].forEach(side => {
        const list = document.getElementById('savedTeamsList' + side);
        list.addEventListener('click', onSavedListClick);
        document.getElementById('savedTeamsToggle' + side).addEventListener('click', e => {
            const open = list.classList.toggle('hidden') === false;
            e.currentTarget.setAttribute('aria-expanded', String(open));
        });
    });
    renderSavedTeams();
    initPresets();
    initImport();
}

function presetFocus() { return !!focusFirst(document.getElementById('presetSelect'), document.getElementById('presetSaveBtn')); }
function initPresets() {
    const $ = id => document.getElementById(id);
    setMatchTypeRadio(settings.matchType); // A3: before the first refresh
    document.querySelectorAll('input[name="matchType"]').forEach(r => r.addEventListener('change', () => {
        settings.matchType = currentMatchType(); saveSettings(); refreshPresetUI();
    }));
    $('presetSelect').addEventListener('change', e => {
        const p = loadRulePresets().find(x => x.name === e.target.value);
        if (p) applyPreset(p); else refreshPresetUI();
    });
    $('presetSaveBtn').addEventListener('click', () => {
        setPresetStatus('');
        $('presetName').value = _presetHint || '';
        $('presetSaveRow').classList.remove('hidden');
        $('presetName').focus();
    });
    $('presetSaveConfirm').addEventListener('click', confirmPresetSave);
    $('presetSaveCancel').addEventListener('click', () => { setPresetStatus(''); hidePresetSaveRow(); });
    $('presetName').addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); confirmPresetSave(); }
        else if (e.key === 'Escape') { setPresetStatus(''); hidePresetSaveRow(); }
    });
    $('presetDeleteBtn').addEventListener('click', () => {
        const act = activePreset(loadRulePresets());
        if (!act) return;
        const { removed } = deleteRulePreset(act.name);
        refreshPresetUI();
        focusFirst($('presetSaveBtn'));
        if (removed) showNotice(`Deleted preset ${removed.name}`, () => { upsertRulePreset(removed); refreshPresetUI(); }, presetFocus);
    });
    $('presetShareBtn').addEventListener('click', () => {
        const act = activePreset(loadRulePresets());
        if (act) shareSavedItem('rules', act);
    });
    refreshPresetUI();
}

// On a phone the button stays in reach while the message is further down the page. Focus takes the person
// to it, and a screen reader reads it out.
function showErrors(box, errors) {
    box.innerHTML = '<strong>Please fix the following:</strong><ul>' + errors.map(e => `<li>${escapeHtml(e)}</li>`).join('') + '</ul>';
    box.classList.remove('hidden');
    box.tabIndex = -1;
    box.focus();
}

function startMatch() {
    const team1Name = document.getElementById('team1Name').value || 'Team A';
    const team2Name = document.getElementById('team2Name').value || 'Team B';

    const team1PlayersInput = document.getElementById('team1Players').value;
    const team2PlayersInput = document.getElementById('team2Players').value;
    const team1Players = team1PlayersInput ? team1PlayersInput.split(',').map(n => n.trim()).filter(n => n) : [];
    const team2Players = team2PlayersInput ? team2PlayersInput.split(',').map(n => n.trim()).filter(n => n) : [];

    const team1Captain = document.getElementById('team1Captain').value || null;
    const team2Captain = document.getElementById('team2Captain').value || null;
    const team1Libero = document.getElementById('team1Libero').value || null;
    const team2Libero = document.getElementById('team2Libero').value || null;

    const errors = validateSetup(team1Name, team2Name, team1Players, team2Players, team1Captain, team2Captain, team1Libero, team2Libero);

    const errorDiv = document.getElementById('setupError');
    if (errors.length > 0) return showErrors(errorDiv, errors);

    errorDiv.classList.add('hidden');
    hideNotice();
    try { autoSaveTeams(); } catch (_) {} // never blocks the match

    state.team1Name = team1Name;
    state.team2Name = team2Name;
    state.team1Players = team1Players;
    state.team2Players = team2Players;
    state.team1Captain = team1Captain;
    state.team2Captain = team2Captain;
    state.team1Libero = team1Libero;
    state.team2Libero = team2Libero;

    state.matchType = parseInt(document.querySelector('input[name="matchType"]:checked').value);
    state.setsToWin = Math.ceil(state.matchType / 2);

    if (team1Players.length >= 6 && team2Players.length >= 6) {
        state.hasRotation = true;
        saveState();
        showRotationSetup();
    } else {
        state.hasRotation = false;
        state.team1Rotation = [];
        state.team2Rotation = [];
        beginMatch();
    }
}

function validateSetup(team1Name, team2Name, team1Players, team2Players, team1Captain, team2Captain, team1Libero, team2Libero) {
    const errors = [];

    const validateTeam = (teamName, players, captain, libero) => {
        const invalidNumbers = players.filter(n => !isValidJersey(n));
        if (invalidNumbers.length > 0) {
            errors.push(`${teamName}: Invalid jersey identifier(s): ${invalidNumbers.join(', ')} (max 3 chars, no HTML special chars)`);
        }

        const validPlayers = players.filter(n => isValidJersey(n));

        const duplicates = validPlayers.filter((item, index) => validPlayers.indexOf(item) !== index);
        if (duplicates.length > 0) {
            const uniqueDuplicates = [...new Set(duplicates)];
            errors.push(`${teamName}: Duplicate jersey number(s): ${uniqueDuplicates.join(', ')}`);
        }

        if (players.length > 0) {
            const requiredPlayers = libero ? 7 : 6;
            if (validPlayers.length < requiredPlayers) {
                const reason = libero ? ' (6 starters + 1 Libero)' : '';
                errors.push(`${teamName}: At least ${requiredPlayers} valid jersey numbers are required${reason} (found ${validPlayers.length})`);
            }
        }

        if (captain) {
            if (!isValidJersey(captain)) {
                errors.push(`${teamName}: Captain jersey must be 1–3 characters`);
            } else if (validPlayers.length > 0 && !validPlayers.includes(captain)) {
                errors.push(`${teamName}: Captain #${captain} is not in the jersey numbers list`);
            }
        }

        if (libero) {
            if (!isValidJersey(libero)) {
                errors.push(`${teamName}: Libero jersey must be 1–3 characters`);
            } else if (validPlayers.length > 0 && !validPlayers.includes(libero)) {
                errors.push(`${teamName}: Libero #${libero} is not in the jersey numbers list`);
            }
        }
    };

    if (team1Players.length > 0 || team1Captain || team1Libero) {
        validateTeam(team1Name, team1Players, team1Captain, team1Libero);
    }

    if (team2Players.length > 0 || team2Captain || team2Libero) {
        validateTeam(team2Name, team2Players, team2Captain, team2Libero);
    }

    return errors;
}

function isValidJersey(value) {
    const v = String(value).trim();
    if (v.length === 0) return false;
    if ([...v].length > 3) return false;
    return !/[<>&"']/.test(v);
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function vibrateDevice(pattern) {
    if (!settings.vibration) return;
    try {
        if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (_) {}
}

function stopRepeatingVibration() {
    if (vibrateInterval) {
        clearInterval(vibrateInterval);
        vibrateInterval = null;
    }
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (_) {}
    if (_alertContentEl) {
        _alertContentEl.classList.remove('modal-shake');
        _alertContentEl = null;
    }
}

function shakeModal(contentEl) {
    stopRepeatingVibration();
    _alertContentEl = contentEl;

    function pulse() {
        vibrateDevice([200, 100, 200]);
        contentEl.classList.remove('modal-shake');
        void contentEl.offsetWidth;
        contentEl.classList.add('modal-shake');
    }

    pulse();
    vibrateInterval = setInterval(pulse, 1500);
}

// ── Modal accessibility: focus trap, Escape, invoker-restore (Batch E / Task 4) ────────────
// One shared utility for every modal rather than a copy each. Built on a MutationObserver
// watching each modal's `class` attribute, NOT on edits inside the ten open/close functions —
// confirmReturnToSetup() hides #setBreakModal and #deciderSwitchModal by calling
// classList.add('hidden') DIRECTLY, bypassing their close functions on purpose (calling
// closeDeciderSwitchModal() there would trigger swapTeams()). A trap torn down inside close
// functions would leak on exactly that path; an observer on the class attribute catches every
// hide path for free and keeps this change additive rather than a refactor of match-flow code.

const MODAL_IDS = ['firstServeModal', 'subModal', 'cardModal', 'timeoutModal', 'setBreakModal', 'deciderSwitchModal',
    'returnToSetupModal', 'endModal', 'serveSwitchModal', 'historyModal', 'sheetModal', 'changelogModal',
    'settingsModal', 'feedbackModal'];

// Escape policy. Invokes the existing close FUNCTION, never the `hidden` class directly —
// #timeoutModal and #setBreakModal own live intervals and a repeating vibration, and bypassing
// their close functions would leave the device vibrating and the interval running silently.
//
// Three modals are deliberately absent below. Do not "complete" this table:
//   - #setBreakModal: closeSetBreakModal() branches into showNewSetRotationSetup(), a full
//     screen transition. Escape triggering screen navigation is a behaviour change, not an a11y
//     fix, and this modal opens with no user gesture (an automatic timer). #continueSetBreak
//     stays the only way through.
//   - #deciderSwitchModal: its only close function (closeDeciderSwitchModal) sets
//     state.deciderSideSwitched = true and calls swapTeams(). Wiring Escape to it would let a
//     stray keypress silently perform the court switch. It is confirm-only, with no cancel path.
//   - #firstServeModal: closing it without an answer would record a guess as the first serve.
// Escape must never reach a confirm action — #returnToSetupModal and #serveSwitchModal map to
// their CANCEL functions only, never confirmReturnToSetup() / confirmServeSwitch().
const MODAL_ESCAPE_CLOSERS = {
    subModal: closeSubModal,
    cardModal: closeCardModal,
    timeoutModal: closeTimeoutModal,
    returnToSetupModal: closeReturnToSetupModal,
    endModal: closeEndModal,
    serveSwitchModal: closeServeSwitchModal,
    historyModal: closeHistoryModal,
    sheetModal: closeSheet,
    changelogModal: closeChangelogModal,
    settingsModal: closeSettingsModal,
    feedbackModal: closeFeedbackModal
};

// Elements a Tab press should be able to reach inside the currently-open modal.
// The `[tabindex]:not([tabindex="-1"])` clause below is NOT sufficient on its own to exclude
// negative-tabindex elements: the earlier type clauses match independently, so an <input> or
// <button> carrying tabindex="-1" is still selected by them. #feedbackBotcheck is exactly that —
// a spam honeypot (<input type="checkbox" tabindex="-1">) parked off-screen at left:-9999px with
// real 13x13 layout, so neither the selector nor the getClientRects() filter drops it. The
// explicit el.tabIndex < 0 filter in getModalFocusables() is what actually removes it, and the
// .modal-content container along with it. Do not drop that filter on the belief that this
// selector already covers it — verified in-browser 10-Aug-2026.
const MODAL_FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(', ');

// Recomputed on every Tab press (see trapModalTab) rather than cached at open time — #setKeepAwake
// (disabled when 'wakeLock' in navigator is false) and #submitFeedback (disabled while offline or
// mid-submit) toggle `disabled` while their modal is open, and a cached list would land focus on a
// now-disabled control.
function getModalFocusables(modalEl) {
    const nodes = Array.from(modalEl.querySelectorAll(MODAL_FOCUSABLE_SELECTOR))
        .filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0);

    // Collapse each radio group (#feedbackModal's feedbackCategory) to ONE tab stop — the checked
    // radio, or the first in DOM order if none is checked — matching native browser behaviour.
    // Getting this wrong breaks Shift+Tab wrap-around (the group would occupy N stops, not 1).
    const seenGroups = new Set();
    const stops = [];
    for (const el of nodes) {
        if (el.tagName === 'INPUT' && el.type === 'radio' && el.name) {
            if (seenGroups.has(el.name)) continue;
            seenGroups.add(el.name);
            const group = nodes.filter(o => o.tagName === 'INPUT' && o.type === 'radio' && o.name === el.name);
            stops.push(group.find(o => o.checked) || group[0]);
        } else {
            stops.push(el);
        }
    }
    return stops;
}

// Guards for focus restore on modal close. A stashed/observer-time invoker can be stale in ways
// that would otherwise strand focus on <body>: the element can vanish (#subModal rebuilds
// #subOptions on every open), sit under a `.hidden` ancestor (#changelogBtn/#historyBtn/
// #returnToSetup are hidden on other screens, or after confirmReturnToSetup() tears down the
// scoreboard), or be hidden via inline style.display rather than the `.hidden` class — which is
// exactly how #changelogBtn/#historyBtn hide themselves, so getClientRects() is load-bearing
// here and not merely a belt-and-suspenders check.
function isRestorableFocusTarget(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.disabled) return false;
    if (!document.contains(el)) return false;
    if (el.closest('.hidden')) return false;
    return el.getClientRects().length > 0;
}

// Invoker capture. Reading document.activeElement AT OBSERVER TIME is unreliable — Safari does
// not focus a clicked <button>, and by the time the class mutation is observed several other
// things may have happened. Instead, remember the last plausible invoker AS IT HAPPENS via
// pointerdown/keydown, and let the "open" transition consume it. `_lastModalInvoker` is a single slot,
// not per-modal: it always holds the most recent candidate, which is what the very next
// modal-open transition should attribute itself to.
const MODAL_INVOKER_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]';
let _lastModalInvoker = null;

function stashModalInvoker(e) {
    if (!e.target || !e.target.closest) return;
    const el = e.target.closest(MODAL_INVOKER_SELECTOR);
    // The toast (v4.31) floats above modals: a tap on Undo/Close is never what opened the next one.
    if (el && !el.closest('.modal, .app-notice')) _lastModalInvoker = el;
}

const _modalInvokerFor = new Map(); // modalId -> element to refocus when that modal closes
const _modalWatchers = new Map(); // modalId -> CloseWatcher, so Android Back closes the dialog

// Watches ONE modal's `class` attribute. attributeOldValue lets the callback compare the NET
// transition across the whole batch (mutations[0].oldValue, the true "before") against the live
// class (the true "after") rather than trusting any single record — classList.add('hidden') on an
// already-hidden element still queues a real mutation record, so a [close, redundant re-hide]
// batch on one modal would otherwise read as "no change" off the last record alone and silently
// swallow the close (no focus restore, a leaked _modalInvokerFor entry). Comparing the batch's
// net effect instead means only a genuine hidden<->visible transition ever fires open/close.
function observeModalVisibility(modalEl) {
    // Guard a missing element rather than throwing: this runs in init() BEFORE restoreSavedMatch()
    // and trackVisibleScreen(), so a TypeError here (e.g. after a future modal id rename) would
    // take out in-flight match restore and every pageview, leaving the user on a blank-ish #setup.
    if (!modalEl) return;

    const observer = new MutationObserver(mutations => {
        const wasHidden = (mutations[0].oldValue || '').split(/\s+/).includes('hidden');
        const isHidden = modalEl.classList.contains('hidden');
        if (wasHidden === isHidden) return;
        if (wasHidden) onModalOpen(modalEl);
        else onModalClose(modalEl);
    });
    observer.observe(modalEl, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
}

function onModalOpen(modalEl) {
    if (!_modalInvokerFor.has(modalEl.id)) _modalInvokerFor.set(modalEl.id, _lastModalInvoker || document.activeElement);
    _lastModalInvoker = null;

    // Escape never reaches the watcher: handleModalKeydown cancels it, so one press closes one dialog.
    const closeFn = MODAL_ESCAPE_CLOSERS[modalEl.id];
    if (closeFn && window.CloseWatcher) {
        const watcher = new window.CloseWatcher();
        watcher.onclose = closeFn;
        _modalWatchers.set(modalEl.id, watcher);
    }

    // Focus the container, not the first control — lets a screen reader announce the dialog's
    // aria-labelledby title, rather than the jarring result of pre-focusing a "Close"/"Cancel"
    // button. Tab then moves to the first real control (see trapModalTab).
    const contentEl = modalEl.querySelector('.modal-content');
    if (contentEl) contentEl.focus();
}

function onModalClose(modalEl) {
    const invoker = _modalInvokerFor.get(modalEl.id) || null;
    _modalInvokerFor.delete(modalEl.id);
    _modalWatchers.get(modalEl.id)?.destroy();
    _modalWatchers.delete(modalEl.id);
    // Another dialog is still open: focus stays in it. If this one opened it (a card, then the
    // substitution it calls for), focus later goes back to where this one was opened from.
    const next = document.querySelector('.modal:not(.hidden)');
    if (next) {
        const target = _modalInvokerFor.get(next.id);
        if (!target || modalEl.contains(target)) _modalInvokerFor.set(next.id, invoker);
        next.querySelector('.modal-content')?.focus();
        return;
    }
    if (isRestorableFocusTarget(invoker)) invoker.focus();
    // else: leave focus wherever the browser already put it. Never force it onto <body> — several
    // invokers legitimately have nowhere valid to return to (see isRestorableFocusTarget above),
    // e.g. #timeoutModal fired by a technical timeout, #setBreakModal (always automatic), and
    // #deciderSwitchModal (can open at page load from restoreSavedMatch(), with no user gesture).
}

// Cycles Tab/Shift+Tab within the currently-open modal. Only the boundary transitions need
// explicit handling — modal children are DOM-contiguous, so an un-intercepted Tab from the
// middle of the list already lands correctly on the next/previous stop without help.
function trapModalTab(e, modalEl) {
    const contentEl = modalEl.querySelector('.modal-content');
    const stops = getModalFocusables(modalEl);

    if (stops.length === 0) {
        e.preventDefault();
        if (contentEl) contentEl.focus();
        return;
    }

    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    const onContainer = active === contentEl;
    const index = stops.indexOf(active);

    if (e.shiftKey) {
        if (onContainer || index <= 0) {
            e.preventDefault();
            last.focus();
        }
    } else if (onContainer || index === -1 || index === stops.length - 1) {
        e.preventDefault();
        first.focus();
    }
}

// Single document-level keydown listener (capture phase) covering Escape + Tab for whichever
// modal is currently visible. No collision with the app's other two keydown listeners: the
// role="button" handler ignores everything but Enter/Space, and the SoundFX unlock
// listener is `{ once: true, passive: true }` and self-removes after the first keypress.
function handleModalKeydown(e) {
    // An IME composition swallows its own Escape (used to cancel the candidate list). Without this
    // guard, cancelling a composition in #feedbackMessage would close the modal instead.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== 'Escape' && e.key !== 'Tab') return;
    const modals = document.querySelectorAll('.modal:not(.hidden)');
    if (modals.length === 0) return;
    const modalEl = modals[modals.length - 1]; // last in DOM order, if more than one is ever visible

    if (e.key === 'Escape') {
        const closeFn = MODAL_ESCAPE_CLOSERS[modalEl.id];
        if (closeFn) {
            e.preventDefault();
            closeFn();
        }
        return;
    }

    trapModalTab(e, modalEl);
}

function showRotationSetup() {
    showScreen('rotationSetup');

    document.getElementById('rotationTeam1Name').textContent = state.team1Name;
    document.getElementById('rotationTeam2Name').textContent = state.team2Name;

    rotationSetupState.team1Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
    rotationSetupState.team2Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
    rotationSetupState.selectedPosition = null;
    rotationSetupState.selectedTeam = null;
    rotationSetupState.isNewSet = false;

    if (_restoredRotationSetup && !_restoredRotationSetup.isNewSet) {
        Object.assign(rotationSetupState, _restoredRotationSetup);
        rotationSetupState.selectedPosition = null;
        rotationSetupState.selectedTeam = null;
        _restoredRotationSetup = null;
    }
    saveState();

    updateAvailablePlayers(1);
    updateAvailablePlayers(2);
    updateRotationSetupDisplay();
    updateRotationSetupColors();

    const header = document.querySelector('#rotationSetup h2');
    header.textContent = 'Set starting rotations';

    document.getElementById('rotationSetupSetScore').classList.add('hidden');
    updatePrevRotationButtons();
    initDragAndDrop();
}

function showNewSetRotationSetup() {
    state.team1Rotation = [];
    state.team2Rotation = [];
    saveState();
    // Reloading straight into this screen used to render the whole setup form above it, pushing
    // the rotation screen ~1400px below the fold; v4.21 fixed it by hiding #setup here, and
    // showScreen() now makes it structural rather than a hide this function has to remember.
    showScreen('rotationSetup');

    document.getElementById('rotationTeam1Name').textContent = state.team1Name;
    document.getElementById('rotationTeam2Name').textContent = state.team2Name;

    rotationSetupState.team1Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
    rotationSetupState.team2Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
    rotationSetupState.selectedPosition = null;
    rotationSetupState.selectedTeam = null;
    rotationSetupState.isNewSet = true;

    if (_restoredRotationSetup && _restoredRotationSetup.isNewSet) {
        Object.assign(rotationSetupState, _restoredRotationSetup);
        rotationSetupState.selectedPosition = null;
        rotationSetupState.selectedTeam = null;
        _restoredRotationSetup = null;
    }
    saveState();

    updateAvailablePlayers(1);
    updateAvailablePlayers(2);
    updateRotationSetupDisplay();
    updateRotationSetupColors();

    const header = document.querySelector('#rotationSetup h2');
    header.textContent = `Set ${state.currentSet} - starting rotations`;

    const scoreDisplay = document.getElementById('rotationSetupSetScore');
    scoreDisplay.classList.remove('hidden');
    scoreDisplay.innerHTML = `Match Score: <strong>${escapeHtml(state.team1Name)}</strong> ${state.team1Sets} - ${state.team2Sets} <strong>${escapeHtml(state.team2Name)}</strong>`;
    updatePrevRotationButtons();
    initDragAndDrop();
}

function updatePrevRotationButtons() {
    const btn1 = document.querySelector('.use-prev-rotation[data-team="1"]');
    const btn2 = document.querySelector('.use-prev-rotation[data-team="2"]');
    if (btn1) btn1.style.display = state.lastStartingRotation1 ? '' : 'none';
    if (btn2) btn2.style.display = state.lastStartingRotation2 ? '' : 'none';
}

// Why a player may not start this set, or null. With fewer than six left the team is incomplete
// (FIVB 6.4.3): then nobody is blocked, so the match can still be recorded to its end.
function lineupBlockReason(team, player) {
    if (_fixingLineup) return null; // who did start, whatever happened to them since
    const [players, libero] = team === 1 ? [state.team1Players, state.team1Libero] : [state.team2Players, state.team2Libero];
    if (players.filter(p => p !== libero && !outReason(team, p)).length < 6) return null;
    return outReason(team, player);
}

function updateAvailablePlayers(team) {
    const container = document.getElementById(`availablePlayers${team}`);
    const players = team === 1 ? state.team1Players : state.team2Players;
    const libero = team === 1 ? state.team1Libero : state.team2Libero;
    const captain = team === 1 ? state.team1Captain : state.team2Captain;
    const rotation = team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;

    const usedPlayers = Object.values(rotation).filter(p => p !== null);

    container.innerHTML = '';
    const reasons = [];
    players.forEach(player => {
        if (player === libero) return;

        const blocked = lineupBlockReason(team, player);
        const isUsed = usedPlayers.includes(player) || !!blocked;
        const isCaptain = player === captain;
        const classes = ['available-player'];
        if (isUsed) classes.push('used');
        if (isCaptain) classes.push('captain');

        const el = document.createElement('button');
        el.type = 'button';
        el.disabled = isUsed;
        el.className = classes.join(' ');
        el.dataset.team = team;
        el.dataset.player = player;
        el.textContent = player;
        if (!isUsed) el.addEventListener('click', handlePlayerSelect);
        container.appendChild(el);
        if (blocked) reasons.push(blocked);
    });
    if (reasons.length) {
        const note = document.createElement('p');
        note.className = 'available-note';
        note.textContent = reasons.join(' ');
        container.appendChild(note);
    }
}

function handlePositionClick(e) {
    const team = parseInt(e.target.dataset.team);
    const pos = parseInt(e.target.dataset.pos);

    const rotation = team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;
    rotation[pos] = null;
    rotationSetupState.selectedPosition = pos;
    rotationSetupState.selectedTeam = team;
    updateAvailablePlayers(team);
    updateRotationSetupDisplay();
    saveState();
}

function handlePlayerSelect(e) {
    const team = parseInt(e.target.dataset.team);
    const player = e.target.dataset.player;

    if (rotationSetupState.selectedPosition === null || rotationSetupState.selectedTeam !== team) {
        return;
    }

    const pos = rotationSetupState.selectedPosition;
    const rotation = team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;
    rotation[pos] = player;

    rotationSetupState.selectedPosition = null;
    rotationSetupState.selectedTeam = null;

    updateAvailablePlayers(team); // rebuilds the buttons, so the pressed one and its focus are gone
    updateRotationSetupDisplay();
    if (e.detail === 0) document.querySelector(`.rotation-setup-pos[data-team="${team}"][data-pos="${pos}"]`).focus();
    saveState();
}

function updateRotationSetupDisplay() {
    document.getElementById('rotationSetupError').classList.add('hidden'); // it was about the lineup before this change
    [1, 2].forEach(team => {
        const rotation = team === 1 ? rotationSetupState.team1Rotation : rotationSetupState.team2Rotation;
        const grid = document.getElementById(`rotationSetup${team}`);

        grid.querySelectorAll('.rotation-setup-pos').forEach(pos => {
            const position = parseInt(pos.dataset.pos);
            const player = rotation[position];

            const selected = rotationSetupState.selectedTeam === team && rotationSetupState.selectedPosition === position;

            pos.textContent = player || position;
            pos.classList.toggle('filled', !!player);
            pos.classList.toggle('selected', selected);
            pos.setAttribute('aria-pressed', selected);
            pos.setAttribute('aria-label', `Position ${position}: ${player ? `player ${player}` : 'empty'}`);
        });
    });
}

function confirmRotationSetup() {
    const errors = [];

    const team1Filled = Object.values(rotationSetupState.team1Rotation).filter(p => p !== null).length;
    const team2Filled = Object.values(rotationSetupState.team2Rotation).filter(p => p !== null).length;

    if (team1Filled < 6) {
        errors.push(`${state.team1Name}: Please assign all 6 positions (${team1Filled}/6 filled)`);
    }
    if (team2Filled < 6) {
        errors.push(`${state.team2Name}: Please assign all 6 positions (${team2Filled}/6 filled)`);
    }
    if (_fixingLineup && !errors.length) errors.push(...[1, 2].map(lineupFixProblem).filter(Boolean));

    const errorDiv = document.getElementById('rotationSetupError');
    if (errors.length > 0) return showErrors(errorDiv, errors);

    errorDiv.classList.add('hidden');
    if (_fixingLineup) return saveLineupFix();

    state.team1Rotation = [
        rotationSetupState.team1Rotation[1],
        rotationSetupState.team1Rotation[2],
        rotationSetupState.team1Rotation[3],
        rotationSetupState.team1Rotation[4],
        rotationSetupState.team1Rotation[5],
        rotationSetupState.team1Rotation[6]
    ];
    state.team2Rotation = [
        rotationSetupState.team2Rotation[1],
        rotationSetupState.team2Rotation[2],
        rotationSetupState.team2Rotation[3],
        rotationSetupState.team2Rotation[4],
        rotationSetupState.team2Rotation[5],
        rotationSetupState.team2Rotation[6]
    ];

    state.lastStartingRotation1 = [...state.team1Rotation];
    state.lastStartingRotation2 = [...state.team2Rotation];

    rotationSetupState.team1Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
    rotationSetupState.team2Rotation = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };

    // beginMatch() resets the match state, so it is for set 1 only.
    if (rotationSetupState.isNewSet) showScoreboard();
    else beginMatch();
    const [A, B] = state.team1OriginalId === 'A'
        ? [state.team1Rotation, state.team2Rotation] : [state.team2Rotation, state.team1Rotation];
    logEvent('lineup', null, { A: [...A], B: [...B] });
    updateDisplay();
}

// ── Correcting a lineup (v4.36) ──────────────────────────────────────────────────────────
// A wrong number in a starting lineup is a mistake in the record, not a substitution. The lineup screen
// opens on this set's lineups, and saving puts the right player in the wrong one's place everywhere in
// the set: log, court, substitutions and every undo step. No undo step of its own: correct it again.
let _fixingLineup = false;

const setLineup = () => state.log.find(e => e.k === 'lineup' && e.set === state.currentSet);
const lineupStart = team => setLineup()[state[`team${team}OriginalId`]];
const lineupEntered = team => Object.values(rotationSetupState[`team${team}Rotation`]);

function openLineupFix() {
    closeSubModal();
    showRotationSetup();
    _fixingLineup = true;
    for (const team of [1, 2]) {
        lineupStart(team).forEach((p, i) => { rotationSetupState[`team${team}Rotation`][i + 1] = p; });
        updateAvailablePlayers(team);
    }
    updateRotationSetupDisplay();
    document.querySelectorAll('.use-prev-rotation').forEach(btn => { btn.style.display = 'none'; });
    document.querySelector('#rotationSetup h2').textContent = 'Fix starting lineups';
    const note = document.getElementById('rotationSetupSetScore');
    note.textContent = `Who started set ${state.currentSet}? The score and everything recorded since stay.`;
    note.classList.remove('hidden');
    document.getElementById('confirmRotation').textContent = 'Save lineups';
    document.getElementById('returnToSetupFromRotation').textContent = 'Cancel';
    document.getElementById('endEarlyFromRotation')?.classList.add('hidden');
}

function closeLineupFix() {
    _fixingLineup = false;
    document.getElementById('confirmRotation').textContent = 'Start match';
    document.getElementById('returnToSetupFromRotation').textContent = 'Return to setup';
    document.getElementById('endEarlyFromRotation')?.classList.remove('hidden');
    showScoreboard();
    updateDisplay();
}

// Why this correction cannot be saved, or null. Someone who has already come on or gone off this set is
// tied to a place by that record. Which of the two is wrong would be a guess, so it is refused.
function lineupFixProblem(team) {
    const id = state[`team${team}OriginalId`], start = lineupStart(team);
    const used = state.log.filter(e => e.set === state.currentSet && e.t === id && e.in).flatMap(e => [e.in, e.out]);
    const player = lineupEntered(team).find((p, i) => p !== start[i] && used.includes(p));
    return player ? `${state[`team${team}Name`]}: #${player} has already come on or gone off in this set. Undo back to before that, then fix the lineup.` : null;
}

function saveLineupFix() {
    let changed = false;
    for (const team of [1, 2]) {
        const id = state[`team${team}OriginalId`], start = lineupStart(team), entered = lineupEntered(team);
        if (entered.every((p, i) => p === start[i])) continue;
        changed = true;
        const right = p => entered[start.indexOf(p)] ?? p;
        for (const e of state.log) {
            if (e.set !== state.currentSet) continue;
            if (e.k === 'lineup') e[id] = [...entered];
            else if (e.t === id && e.in) Object.assign(e, { in: right(e.in), out: right(e.out) }); // cards stay with their number
        }
        for (const step of [state, ...state.pointHistory.filter(s => s.currentSet === state.currentSet)]) {
            step[`team${team}Rotation`] = step[`team${team}Rotation`].map(right);
            for (let sub of Object.values(step[`team${team}Subs`])) for (; sub; sub = sub.under) sub.original = right(sub.original);
            for (const pair of step[`team${team}SubPairs`]) Object.assign(pair, { starter: right(pair.starter), sub: right(pair.sub) });
        }
        state[`lastStartingRotation${team}`] = [...entered];
    }
    _drawnLineup = {}; // a correction is not a rotation
    closeLineupFix();
    if (changed) showNotice('Lineup corrected.');
    askForSubstitute(); // the right player may have been sent off already
}

function returnToSetupFromRotation() {
    if (_fixingLineup) return closeLineupFix();
    if (matchIsLive()) {
        // Mid-match (set 2+): abandoning here forfeits an in-progress match, so confirm first.
        showReturnToSetupModal();
    } else {
        // Set-1 / pre-match: this is just a "back" button, no confirmation needed.
        resetToSetup();
    }
}

function beginMatch() {
    const savedR1 = state.team1Rotation.slice();
    const savedR2 = state.team2Rotation.slice();
    const savedHasRotation = state.hasRotation;
    const savedLast1 = state.lastStartingRotation1;
    const savedLast2 = state.lastStartingRotation2;
    resetMatchState();
    state.courtUi = true; // not in the state literal: a save without it is a match from before v5.0
    state.matchStarted = true;
    state.matchStartedAt = Date.now();
    state.team1Rotation = savedR1;
    state.team2Rotation = savedR2;
    state.hasRotation = savedHasRotation;
    state.lastStartingRotation1 = savedLast1;
    state.lastStartingRotation2 = savedLast2;

    state.rules = snapshotRules();
    state.techTimeoutsFired = [];
    state.team1Timeouts = state.rules.timeoutsPerSet;
    state.team2Timeouts = state.rules.timeoutsPerSet;

    showScoreboard();

    track('match_start', {
        match_type: state.matchType,
        sets_to_win: state.setsToWin,
        has_rotation: state.hasRotation,
        t1_players: state.team1Players.length,
        t2_players: state.team2Players.length,
        timeouts_per_set: state.rules.timeoutsPerSet,
        regular_set_points: state.rules.regularSetPoints,
        final_set_points: state.rules.finalSetPoints,
        technical_timeouts: state.rules.technicalTimeouts
    });

    acquireWakeLock();
    updateDisplay();
}

function resetMatchState() {
    clearState();
    state.currentSet = 1;
    state.team1Score = 0;
    state.team2Score = 0;
    state.team1Sets = 0;
    state.team2Sets = 0;
    state.team1Timeouts = settings.timeoutsPerSet;
    state.team2Timeouts = settings.timeoutsPerSet;
    state.rules = null;
    state.techTimeoutsFired = [];
    state.setHistory = [];
    state.pointHistory = [];
    state.currentSetPoints = [];
    state.serving = 1;
    state.firstServer = 1;
    state.matchOver = false;
    state.team1OriginalId = 'A';
    state.team2OriginalId = 'B';
    state.team1Rotation = [];
    state.team2Rotation = [];
    state.team1Subs = {};
    state.team2Subs = {};
    state.team1SubPairs = [];
    state.team2SubPairs = [];
    state.team1LiberoIn = null;
    state.team2LiberoIn = null;
    state.hasRotation = false;
    state.lastStartingRotation1 = null;
    state.lastStartingRotation2 = null;
    state.matchStarted = false;
    state.deciderSideSwitched = false;
    state.matchStartedAt = null;
    state.currentSetStartedAt = null;
    state.matchDurationSec = null;
    state.log = [];
    state.partial = false;
    state.sheetInfo = { competition: '', place: '', number: '' };
    _restoredRotationSetup = null;
    _drawnLineup = {};
}

function resetToSetup() {
    releaseWakeLock();
    resetMatchState(); // first, so showScreen() no longer sees a live match when it picks the look
    showScreen('setup');
}

function isDeciderSet() {
    return state.currentSet === state.matchType;
}

function deciderSwitchPoint() {
    return Math.ceil(getRules().finalSetPoints / 2);
}

function getPointsToWin() {
    const r = getRules();
    return isDeciderSet() ? r.finalSetPoints : r.regularSetPoints;
}

// One undo step. Call it after an action's guards and before its first change.
// setHistory, currentSetPoints and log only ever grow between undos, so their lengths are enough
// to rewind them; copying them made a long match's save 1.8M characters. Every other field is
// restored as it is (undoLastAction), and per-team fields must also be remapped in swapTeams().
function pushSnapshot() {
    state.pointHistory.push({
        nSets: state.setHistory.length,
        nPts: state.currentSetPoints.length,
        nLog: state.log.length,
        team1Score: state.team1Score,
        team2Score: state.team2Score,
        team1Sets: state.team1Sets,
        team2Sets: state.team2Sets,
        currentSet: state.currentSet,
        serving: state.serving,
        firstServer: state.firstServer,
        team1Rotation: [...state.team1Rotation],
        team2Rotation: [...state.team2Rotation],
        team1Subs: JSON.parse(JSON.stringify(state.team1Subs)),
        team2Subs: JSON.parse(JSON.stringify(state.team2Subs)),
        // Deep copy, not a spread: recordSubstitution() flips `returned` in place on an
        // existing pair object, so a shallow copy would let that flip rewrite history.
        team1SubPairs: JSON.parse(JSON.stringify(subPairs(1))),
        team2SubPairs: JSON.parse(JSON.stringify(subPairs(2))),
        team1LiberoIn: state.team1LiberoIn,
        team2LiberoIn: state.team2LiberoIn,
        team1Timeouts: state.team1Timeouts,
        team2Timeouts: state.team2Timeouts,
        techTimeoutsFired: [...state.techTimeoutsFired],
        currentSetStartedAt: state.currentSetStartedAt
    });
}

const STAFF = { C: 'coach', AC1: 'assistant coach 1', AC2: 'assistant coach 2', T: 'therapist', M: 'doctor' };
const CARD_NAMES = { W: 'Yellow card (warning)', P: 'Red card (penalty)', E: 'Expulsion', D: 'Disqualification' };

// One log entry as a sentence. `name` gives a team's name: a match from the history has its own.
function eventText(e, name = id => (id === state.team1OriginalId ? state.team1Name : state.team2Name)) {
    const team = name(e.t);
    switch (e.k) {
        case 'pt': return `Point ${team}${e.pen ? ' (penalty)' : ''}`;
        case 'sub': return `${team} ${e.ex ? 'exceptional ' : ''}substitution: #${e.in} in, #${e.out} out`;
        case 'lib': return `${team} libero replacement: #${e.in} in, #${e.out} out`;
        case 'to': return `Timeout ${team}`;
        case 'tto': return 'Technical timeout';
        case 'first': return `First serve: ${team}`;
        case 'serve': return `Serve changed to ${team}`;
        case 'sides': return 'Teams changed sides';
        case 'lineup': return `Starting lineups: ${name('A')} ${e.A.join(', ')}. ${name('B')} ${e.B.join(', ')}`;
        case 'card': return `${CARD_NAMES[e.c]}: ${team} ${e.staff ? STAFF[e.staff] : `#${e.who}`}`;
        case 'delay': return `Delay ${e.c === 'W' ? 'warning' : 'penalty'}: ${team}`;
        case 'end': return (e.how === 'abandoned' ? 'Match abandoned' : `${team} ${e.how === 'default' ? 'forfeits' : 'can’t continue'}`)
            + (e.why ? `: ${e.why}` : '');
    }
}

// Built only while it is open. Scores are in the order of the teams on screen.
function renderEventLog() {
    if (!document.getElementById('eventLog')?.open) return;
    document.getElementById('eventLogNote').textContent = `Newest first. Scores: ${state.team1Name} – ${state.team2Name}.`
        + (state.partial ? ' Actions before the app was updated are not listed.' : '');
    const flip = state.team1OriginalId === 'B';
    document.getElementById('eventList').innerHTML = [...state.log].reverse()
        .map(e => `<li><b>S${e.set} · ${flip ? e.b : e.a}–${flip ? e.a : e.b}</b> ${escapeHtml(eventText(e))}</li>`).join('');
}

// The match record. Teams are 'A'/'B' (their permanent OriginalId), never a side, so side swaps
// need no remap. `l` is the team on the left court; `a`/`b` are the scores of teams A and B.
// Kinds: first (who serves first), pt (sv = who served, pen = from a penalty), sub (ex = exceptional), lib, to, tto, serve,
// lineup, sides (deciding-set switch), card, delay (see giveSanction), end (see endEarly).
function logEvent(k, side, extra) {
    const aIsLeft = state.team1OriginalId === 'A';
    state.log.push({
        k,
        set: state.currentSet,
        t: side === 1 ? state.team1OriginalId : side === 2 ? state.team2OriginalId : null,
        l: state.team1OriginalId,
        a: aIsLeft ? state.team1Score : state.team2Score,
        b: aIsLeft ? state.team2Score : state.team1Score,
        at: Date.now(),
        ...extra
    });
}

// `sanction`: the [kind, entry] of a penalty against the other team, logged in the same undo step.
function addPoint(team, sanction) {
    if (state.matchOver) return;
    pushSnapshot();
    if (sanction) logEvent(sanction[0], team === 1 ? 2 : 1, sanction[1]);

    // v4.21 Task 9: stamp the set's first rally. Set AFTER the snapshot above, so undoing
    // the first point of a set correctly clears the stamp again.
    if (state.currentSetStartedAt == null) state.currentSetStartedAt = Date.now();

    _scorePulseTeam = team;
    if (team === 1) {
        state.team1Score++;
    } else {
        state.team2Score++;
    }

    const pointNumber = state.team1Score + state.team2Score;
    state.currentSetPoints.push({
        pointNumber: pointNumber,
        team: team,
        team1Score: state.team1Score,
        team2Score: state.team2Score
    });

    const previousServer = state.serving;
    // Before rotateTeam() and checkSetWin(): they can log a libero exit, change the set and swap sides.
    logEvent('pt', team, { sv: previousServer === 1 ? state.team1OriginalId : state.team2OriginalId, ...(sanction && { pen: 1 }) });
    state.serving = team;

    if (previousServer !== team) {
        if (team === 1) {
            rotateTeam(1);
        } else {
            rotateTeam(2);
        }
    }

    checkSetWin();
    updateDisplay();
    maybeTriggerDeciderSwitch();
    maybeTriggerTechnicalTimeout();
    askForSubstitute();
}

// ── Cards and delays (FIVB 16.2, 21) — v4.34 ─────────────────────────────────────────
// Log kinds: card { who: jersey } or { staff: code }, and delay (a team sanction, no person).
// c: W warning, P penalty (point and serve to the opponent), E expulsion (set), D disqualification (match).
const CARD_TYPES = ['W', 'P', 'E', 'D'];

function giveSanction(team, kind, entry) {
    if (state.matchOver) return;
    track('sanction', { kind, type: entry.c, set: state.currentSet });
    if (entry.c === 'P') return addPoint(team === 1 ? 2 : 1, [kind, entry]);
    pushSnapshot();
    logEvent(kind, team, entry);
    updateDisplay();
}

function giveCard(team, person, c) {
    giveSanction(team, 'card', { ...person, c });
    const index = (team === 1 ? state.team1Rotation : state.team2Rotation).indexOf(person.who);
    if ((c === 'E' || c === 'D') && index !== -1) showSubModal(team, index + 1);
}

function sanctionsOf(team, kind) {
    const id = team === 1 ? state.team1OriginalId : state.team2OriginalId;
    return state.log.filter(e => e.k === kind && e.t === id);
}

// Delay sanctions last the whole match: the first is a warning, every later one a penalty.
const nextDelay = team => (sanctionsOf(team, 'delay').length ? 'P' : 'W');
const giveDelay = team => giveSanction(team, 'delay', { c: nextDelay(team) });

// The dialog: team, then person, then card. The picks live only while it is open.
let _cardTeam = null;
let _cardPerson = null;

function openCardModal() {
    _cardTeam = _cardPerson = null;
    document.querySelectorAll('[data-card-team]').forEach(btn => {
        btn.textContent = btn.dataset.cardTeam === '1' ? state.team1Name : state.team2Name;
    });
    renderCardModal();
    document.getElementById('cardModal').classList.remove('hidden');
}

function closeCardModal() {
    document.getElementById('cardModal').classList.add('hidden');
}

function pickCardTeam(team) {
    _cardTeam = team;
    _cardPerson = null;
    const players = team === 1 ? state.team1Players : state.team2Players;
    const number = document.getElementById('cardNumber'); // a match without player lists
    number.value = '';
    number.classList.toggle('hidden', players.length > 0);
    document.getElementById('cardDelay').textContent = nextDelay(team) === 'W'
        ? 'Delay warning' : `Delay penalty: point to ${team === 1 ? state.team2Name : state.team1Name}`;

    const list = document.getElementById('cardPeople');
    list.innerHTML = '';
    const add = (person, text, label) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sub-option';
        btn.textContent = text;
        if (label) btn.setAttribute('aria-label', label);
        btn.disabled = !nextCard(team, person); // already disqualified
        btn.addEventListener('click', () => { _cardPerson = person; number.value = ''; renderCardModal(btn); });
        list.appendChild(btn);
    };
    players.forEach(p => add({ who: p }, p, `Player ${p}`));
    Object.entries(STAFF).forEach(([code, title]) => add({ staff: code }, code, title));
    renderCardModal();
}

function renderCardModal(pressed) {
    document.querySelectorAll('[data-card-team]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.cardTeam === String(_cardTeam)));
    document.querySelectorAll('#cardPeople .sub-option').forEach(btn => btn.setAttribute('aria-pressed', btn === pressed));
    document.getElementById('cardWho').classList.toggle('hidden', !_cardTeam);
    document.getElementById('cardWhat').classList.toggle('hidden', !_cardPerson);
    if (!_cardPerson) {
        document.getElementById('cardNote').textContent = '';
        return;
    }
    const next = nextCard(_cardTeam, _cardPerson);
    const earlier = cardsOf(_cardTeam, _cardPerson).map(e => `${CARD_NAMES[e.c]} in set ${e.set}`);
    document.getElementById('cardNote').textContent = (earlier.length ? `Before: ${earlier.join(', ')}. ` : '')
        + (next ? `Usual next step: ${CARD_NAMES[next].toLowerCase()}.` : '');
    document.querySelectorAll('[data-card]').forEach(btn => btn.classList.toggle('suggested', btn.dataset.card === next));
    if (pressed) document.getElementById('cardWhat').scrollIntoView({ block: 'nearest' });
}

// Every sanction ends here: say what was recorded, because a warning changes nothing else on screen.
function confirmSanction(give) {
    closeCardModal();
    const from = state.log.length;
    give();
    const entry = state.log[from];
    if (entry) showNotice(eventText(entry));
}

const cardsOf = (team, person) => sanctionsOf(team, 'card').filter(e => e.who === person.who && e.staff === person.staff);

// The step rule 21 points to; the referee decides. One card warns the whole team, so nobody in it
// is warned again. null: this person is already disqualified.
function nextCard(team, person) {
    const highest = Math.max(-1, ...cardsOf(team, person).map(e => CARD_TYPES.indexOf(e.c)));
    const step = Math.max(highest + 1, sanctionsOf(team, 'card').length ? 1 : 0);
    return CARD_TYPES[step] ?? null;
}

function checkSetWin() {
    const pointsToWin = getPointsToWin();
    const score1 = state.team1Score;
    const score2 = state.team2Score;

    let setWinner = null;

    // The lead has a side: at 25:27 both teams have 25 points, but only one is two ahead.
    if (score1 >= pointsToWin && score1 - score2 >= MIN_LEAD) {
        setWinner = 1;
    } else if (score2 >= pointsToWin && score2 - score1 >= MIN_LEAD) {
        setWinner = 2;
    }

    if (setWinner) {
        const winnerOriginalId = setWinner === 1 ? state.team1OriginalId : state.team2OriginalId;
        state.setHistory.push({
            set: state.currentSet,
            team1Score: state.team1Score,
            team2Score: state.team2Score,
            winner: setWinner,
            winnerOriginalId: winnerOriginalId,
            // v4.21 Task 9. Null on a set that began before the timestamps existed (a
            // migrated schema-3 save) — the duration is simply hidden for that set.
            startedAt: state.currentSetStartedAt,
            endedAt: Date.now(),
            points: [...state.currentSetPoints]
        });
        // Cleared here rather than in the set-transition branch below so it is also cleared
        // on the match-ending branch, which does not fall through to those resets.
        state.currentSetStartedAt = null;

        if (setWinner === 1) {
            state.team1Sets++;
        } else {
            state.team2Sets++;
        }

        track('set_complete', {
            set_number: state.currentSet,
            winner: setWinner,
            t1_score: state.team1Score,
            t2_score: state.team2Score,
            point_diff: Math.abs(state.team1Score - state.team2Score),
            is_decider: state.currentSet === (state.matchType === 3 ? 3 : 5)
        });

        if (matchWinner()) {
            finishMatch();
        } else {
            state.currentSet++;
            state.team1Score = 0;
            state.team2Score = 0;
            state.team1Timeouts = getRules().timeoutsPerSet;
            state.team2Timeouts = getRules().timeoutsPerSet;
            state.team1Subs = {};
            state.team2Subs = {};
            // v4.21: substitution allowances and the FIVB 15.6 pair locks are per-set. Reset
            // before switchSides() — which deliberately does not swap the substitution state,
            // exactly because it is already cleared by this point.
            state.team1SubPairs = [];
            state.team2SubPairs = [];
            state.team1LiberoIn = null;
            state.team2LiberoIn = null;
            state.currentSetPoints = [];
            // FIVB 12.1.2: the team that did not serve first now does. Same side NUMBER, because
            // switchSides() below puts the other team there. (A deciding set is a new toss: this
            // is only its default.)
            state.serving = state.firstServer;
            // Without this a reload during the break shows these players under the other team.
            state.team1Rotation = [];
            state.team2Rotation = [];
            state.deciderSideSwitched = false;
            state.techTimeoutsFired = [];

            switchSides();

            SoundFX.play('setEnd');
            vibrateDevice([200, 100, 200]);
            showSetBreakModal(state.currentSet);
        }
    }
}

// The side that has won the match, or 0: still being played, or abandoned.
const matchWinner = () => [1, 2].find(side => state[`team${side}Sets`] >= state.setsToWin) ?? 0;

function finishMatch() {
    saveMatchToHistory({
        startedAt: state.matchStartedAt, // lets undo find this entry again
        finishedAt: Date.now(),
        team1Name: state.team1Name,
        team2Name: state.team2Name,
        team1Sets: state.team1Sets,
        team2Sets: state.team2Sets,
        winner: state[`team${matchWinner()}Name`] ?? null,
        early: earlyEnd()?.how,
        ...sideColors(),
        setHistory: state.setHistory.map(s => ({ team1Score: s.team1Score, team2Score: s.team2Score, winner: s.winner })),
        record: matchRecord()
    });
    updateHistoryButton();
    endMatch();
}

// ── Ending a match early (FIVB 6.4) — v4.37 ──────────────────────────────────────────────
// Log kind: end { how, sv, why }, t = the team that cannot or will not play (null: abandoned).
const earlyEnd = (log = state.log) => log.find(e => e.k === 'end');

// The sets as they stand after ending now. `side`: the team at fault.
// incomplete (6.4.3): it keeps its points and sets, the opponent gets what it still needs.
// default (6.4.1, 6.4.2): it refuses to play or never came, and loses every set to zero.
// abandoned: nobody wins. A set with points in it is listed with its score.
function earlySets(how, side) {
    const sets = how === 'default' ? [] : [...state.setHistory];
    const live = { points: [...state.currentSetPoints], startedAt: state.currentSetStartedAt, endedAt: state.currentSetStartedAt && Date.now() };
    if (how === 'abandoned') {
        const { team1Score, team2Score } = state;
        return live.points.length ? [...sets, { set: state.currentSet, team1Score, team2Score, winner: null, ...live }] : sets;
    }
    const winner = 3 - side, { regularSetPoints, finalSetPoints } = getRules();
    while (sets.filter(s => s.winner === winner).length < state.setsToWin) {
        const set = sets.length + 1, playing = how === 'incomplete' && set === state.currentSet;
        const lost = playing ? state[`team${side}Score`] : 0;
        sets.push({
            set, winner, winnerOriginalId: state[`team${winner}OriginalId`],
            [`team${side}Score`]: lost,
            [`team${winner}Score`]: Math.max(set === state.matchType ? finalSetPoints : regularSetPoints, lost + MIN_LEAD),
            ...(playing ? live : { points: [], startedAt: null, endedAt: null })
        });
    }
    return sets;
}

function endEarly(how, side, why) {
    if (state.matchOver) return;
    if (!state.matchStarted) { // on the first lineup screen: a team that never came
        beginMatch();
        document.getElementById('firstServeModal')?.classList.add('hidden');
    }
    const sets = earlySets(how, side);
    pushSnapshot();
    // A default replaces the sets that were played, so this step keeps them whole.
    Object.assign(state.pointHistory.at(-1), { setHistory: state.setHistory, currentSetPoints: state.currentSetPoints });
    logEvent('end', side, { how, sv: state[`team${state.serving}OriginalId`], ...(why && { why }) });
    state.setHistory = sets;
    for (const team of [1, 2]) state[`team${team}Sets`] = sets.filter(s => s.winner === team).length;
    finishMatch();
    updateDisplay();
}

// The dialog: what happened, then which team. The picks live only while it is open.
let _end = {};

function openEndModal() {
    _end = {};
    document.getElementById('endWhy').value = '';
    document.querySelectorAll('[data-end-team]').forEach(btn => { btn.textContent = state[`team${btn.dataset.endTeam}Name`]; });
    renderEndModal();
    document.getElementById('endModal').classList.remove('hidden');
}

function closeEndModal() {
    document.getElementById('endModal').classList.add('hidden');
}

function renderEndModal() {
    const { how, team } = _end, ready = how === 'abandoned' || !!(how && team);
    document.querySelectorAll('[data-end]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.end === how));
    document.querySelectorAll('[data-end-team]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.endTeam === String(team)));
    document.getElementById('endWho').classList.toggle('hidden', !how || how === 'abandoned');
    document.getElementById('confirmEnd').disabled = !ready;
    let note = '';
    if (ready && how === 'abandoned') note = 'No winner. The score stays as it is.';
    else if (ready) {
        const sets = earlySets(how, team), won = sets.filter(s => s.winner !== team).length;
        note = `${state[`team${3 - team}Name`]} wins ${won}–${sets.length - won} (${sets.map(s => `${s[`team${3 - team}Score`]}–${s[`team${team}Score`]}`).join(', ')}).`;
    }
    document.getElementById('endNote').textContent = note;
}

function confirmEnd() {
    const { how, team } = _end;
    closeEndModal();
    endEarly(how, how === 'abandoned' ? null : team, document.getElementById('endWhy').value.trim());
}

// Resolves the identity-mapped --team1-color/--team2-color (+ rgb) custom props into
// side-mapped colors (team1 = current left/side1, team2 = current right/side2). Every colour
// lookup by side goes through here.
function sideColors() {
    const cssStyle = getComputedStyle(document.documentElement);
    const colorA = cssStyle.getPropertyValue('--team1-color').trim();
    const colorB = cssStyle.getPropertyValue('--team2-color').trim();
    const rgbA   = cssStyle.getPropertyValue('--team1-rgb').trim();
    const rgbB   = cssStyle.getPropertyValue('--team2-rgb').trim();
    return {
        team1Color: state.team1OriginalId === 'A' ? colorA : colorB,
        team2Color: state.team2OriginalId === 'A' ? colorA : colorB,
        team1Rgb:   state.team1OriginalId === 'A' ? rgbA   : rgbB,
        team2Rgb:   state.team2OriginalId === 'A' ? rgbA   : rgbB
    };
}

// Markup for the new look alone. A page from before v5 (see undoMatchPoint) has no rule that hides it.
const courtOnly = html => (document.getElementById('courtCss') ? html : '');

// The new look's chart: who was ahead after every rally, and by how much. The left team is above the line, the
// right team below, so it reads with any two team colours. All sets share one scale. A lead changes by one a
// rally, so it always meets the line on a whole rally.
function renderLeadChart(set) {
    const leadsOf = s => [0, ...(s.points || []).map(p => p.team1Score - p.team2Score)];
    const all = state.setHistory.flatMap(leadsOf);
    const top = Math.max(3, ...all), height = top + Math.max(3, ...all.map(d => -d));
    const leads = leadsOf(set), n = leads.length - 1;
    const most = Math.max(...leads.map(Math.abs)), at = leads.findIndex(d => Math.abs(d) === most), side = leads[at] > 0 ? 1 : 2;
    const path = keep => leads.map((d, i) => `${i} ${-keep(d)}`).join(' ');
    return courtOnly(`
            <div class="lead-chart court-only" role="img" aria-label="Largest lead: ${escapeHtml(sideName(side))} by ${most}">
                <svg viewBox="0 ${-top} ${n} ${height}" preserveAspectRatio="none">
                    <path class="lead-1" d="M0 0L${path(d => Math.max(d, 0))} ${n} 0Z"/>
                    <path class="lead-2" d="M0 0L${path(d => Math.min(d, 0))} ${n} 0Z"/>
                    <path class="lead-line" d="M0 0H${n}"/>
                    <path class="lead-edge" d="M${path(d => d)}"/>
                </svg>
                <span class="lead-most lead-most-${side}" style="--x:${(at / n * 100).toFixed(1)}%;--y:${((top - leads[at]) / height * 100).toFixed(1)}%">by ${most}</span>
            </div>`);
}

function renderSetChart(set) {
    const pts = set.points;
    if (!pts || pts.length < 2) return '';

    const w = 280, dataH = 78, padX = 4, padY = 6, tickZone = 18;
    const svgH = dataH + tickZone;
    const allPts = [{ team1Score: 0, team2Score: 0 }, ...pts];
    const n = allPts.length - 1;
    const last = pts.at(-1);
    const given = last.team1Score !== set.team1Score || last.team2Score !== set.team2Score; // the rest was awarded (see earlySets)
    const maxScore = Math.max(last.team1Score, last.team2Score, 1);

    const { team1Color, team2Color, team1Rgb, team2Rgb } = sideColors();

    const toX = i => (padX + (n > 0 ? (i / n) * (w - 2 * padX) : 0)).toFixed(1);
    const toY = s => ((dataH - padY) - (s / maxScore) * (dataH - 2 * padY)).toFixed(1);

    // Per-segment lines — trailing team rendered at low opacity each interval. `.sc-seg` +
    // `--i` (rally index) drive the CSS draw-in stagger (v4.20 T4) — opacity only, so it
    // composes with (never overrides) the stroke-opacity leader/trailer encoding above.
    let lines1 = '', lines2 = '';
    for (let i = 1; i <= n; i++) {
        const prev = allPts[i - 1], cur = allPts[i];
        const x1 = toX(i - 1), x2 = toX(i);
        const op1 = prev.team1Score < prev.team2Score ? '0.28' : '1';
        const op2 = prev.team2Score < prev.team1Score ? '0.28' : '1';
        lines1 += `<line class="sc-seg" style="--i:${i}" x1="${x1}" y1="${toY(prev.team1Score)}" x2="${x2}" y2="${toY(cur.team1Score)}" stroke="${team1Color}" stroke-width="2.5" stroke-opacity="${op1}" stroke-linecap="round"/>`;
        lines2 += `<line class="sc-seg" style="--i:${i}" x1="${x1}" y1="${toY(prev.team2Score)}" x2="${x2}" y2="${toY(cur.team2Score)}" stroke="${team2Color}" stroke-width="2.5" stroke-opacity="${op2}" stroke-linecap="round"/>`;
    }

    // Score markers — tick at each 5-point score milestone (labels show score, not rally count)
    let ticks = '';
    for (let score = 5; score <= maxScore; score += 5) {
        const idx = allPts.findIndex(p => Math.max(p.team1Score, p.team2Score) >= score);
        if (idx > 0) {
            const x = toX(idx);
            ticks += `<line x1="${x}" y1="${dataH - 1}" x2="${x}" y2="${dataH + 4}" stroke="rgba(255,255,255,0.2)" stroke-width="1"/>`;
            ticks += `<text x="${x}" y="${svgH - 2}" text-anchor="middle" font-size="8" fill="rgba(255,255,255,0.38)" font-family="Saira Semi Condensed,sans-serif">${score}</text>`;
        }
    }

    const winnerOriginalId = set.winnerOriginalId || (set.winner === 1 ? 'A' : 'B');
    const winLabel = !set.winner ? 'Not finished' : winnerOriginalId === state.team1OriginalId ? state.team1Name : state.team2Name;
    const winColor = !set.winner ? 'rgba(255,255,255,0.65)' : winnerOriginalId === state.team1OriginalId ? team1Color : team2Color;

    // v4.20 T4: two annotations only, sharing longestRunInSet() with the Match Story "Longest
    // Run" card so the chart and the card never disagree about what counts as a run. Y
    // coordinates are clamped to stay inside the SVG's own coordinate space (not relying on
    // `.set-chart { overflow: visible }`) since the ≤600px carousel below makes `.set-charts`
    // a scroll container that clips overflow on both axes.
    let annotations = '';
    const run = longestRunInSet(pts);
    if (run.len >= 3) { // same threshold buildMatchStoryCards() uses for the card
        const vertexIdx = run.startIdx + 1; // allPts index of the run's first scored point
        const runScore = run.team === 1 ? allPts[vertexIdx].team1Score : allPts[vertexIdx].team2Score;
        const rx = toX(vertexIdx);
        // A run that STARTS in the final stretch is the closing surge, so its marker lands on
        // the final-score label — and both otherwise clamp into the same top band, so they
        // overlap. Flip the marker below its vertex in that case rather than dropping it, so
        // no information is lost and the chart still agrees with the "Longest Run" card.
        const nearEnd = n > 0 && vertexIdx / n > 0.82;
        const ry = nearEnd
            ? Math.min(dataH - 2, Number(toY(runScore)) + 12)
            : Math.max(padY + 8, Number(toY(runScore)) - 6);
        annotations += `<text class="sc-run-marker" x="${rx}" y="${ry}">&#9656;</text>`;
    }

    const winnerIsTeam1 = winnerOriginalId === state.team1OriginalId;
    const finalScore = winnerIsTeam1 ? last.team1Score : last.team2Score;
    const finalX = toX(n);
    const finalY = Math.max(padY + 8, Number(toY(finalScore)) - 8);
    annotations += `<circle class="sc-final-marker" cx="${toX(n)}" cy="${toY(finalScore)}" r="4.5" fill="${winColor}"/>`;
    annotations += `<text class="sc-final-label" x="${finalX - 8}" y="${finalY}" fill="${winColor}">${last.team1Score}&ndash;${last.team2Score}</text>`;

    return `
        <div class="set-chart-wrap" style="--panel-i:${set.set - 1};--rallies:${n}">
            <div class="set-chart-header">
                <span class="set-chart-label">Set ${set.set}</span>
                <span class="set-chart-score">${set.team1Score} – ${set.team2Score}</span>${given ? courtOnly(`
                <span class="set-chart-played court-only">${last.team1Score}–${last.team2Score} played</span>`) : ''}
                <span class="set-chart-winner" style="color:${winColor}">${escapeHtml(winLabel)}</span>
            </div>${renderLeadChart(set)}
            <svg viewBox="0 0 ${w} ${svgH}" class="set-chart" preserveAspectRatio="none">
                ${lines1}${lines2}${ticks}${annotations}
            </svg>
            <div class="set-chart-axis">
                <span style="color:${team1Color}">${escapeHtml(state.team1Name)}</span>
                <span style="color:${team2Color}">${escapeHtml(state.team2Name)}</span>
            </div>
        </div>
    `;
}

function endMatch({ fromRestore = false } = {}) {
    state.matchOver = true;
    state.courtUi = true; // undoing the last point must not bring the original look back
    const winner = matchWinner();
    const early = earlyEnd();
    const totalT1Pts = state.setHistory.reduce((a, s) => a + s.team1Score, 0);
    const totalT2Pts = state.setHistory.reduce((a, s) => a + s.team2Score, 0);

    if (!fromRestore) {
        if (state.matchStartedAt && state.matchDurationSec == null) {
            state.matchDurationSec = Math.round((Date.now() - state.matchStartedAt) / 1000);
        }
        track('match_complete', {
            match_type: state.matchType,
            sets_played: state.setHistory.length,
            t1_sets: state.team1Sets,
            t2_sets: state.team2Sets,
            winner_side: winner,
            early_end: early?.how ?? 'no',
            total_points: totalT1Pts + totalT2Pts,
            went_to_decider: state.setHistory.length === (state.matchType === 3 ? 3 : 5),
            duration_sec: state.matchDurationSec != null ? state.matchDurationSec : null
        });
        SoundFX.play('matchEnd');
        vibrateDevice([300, 120, 300, 120, 600]);
        releaseWakeLock();
    }

    // Fires the page_view on the restore path too, and should: reloading onto the result screen
    // IS a view of it.
    showScreen('matchResult');

    document.getElementById('winner').textContent = winner ? `${state[`team${winner}Name`]} wins!` : 'No winner';
    document.getElementById('matchResult').dataset.winner = winner; // whose colour the new look fills the top with
    document.querySelector('#matchResult h2').textContent = winner ? 'Match complete' : 'Match abandoned';
    const undoBtn = document.getElementById('undoMatchPoint');
    if (undoBtn) undoBtn.textContent = early ? 'Resume match' : 'Undo last point';

    renderFinalScore(fromRestore);
}

// v4.20 T1: semantic box-score table (replaces the .set-results-row pill row).
// Dots reuse sideColors() — the same identity->side resolution renderSetChart uses.
function buildBoxScoreTable(team1Color, team2Color) {
    const sets = state.setHistory;
    const winner = matchWinner();

    const headerCells = sets.map(s => `<th>S${s.set}</th>`).join('');
    const team1Cells = sets.map(s =>
        `<td class="${s.winner === 1 ? 'box-score-win' : 'box-score-lose'}">${s.team1Score}</td>`).join('');
    const team2Cells = sets.map(s =>
        `<td class="${s.winner === 2 ? 'box-score-win' : 'box-score-lose'}">${s.team2Score}</td>`).join('');

    // v4.21 Task 9: per-set durations as a footer row, aligned to the set columns. The whole
    // row is omitted when no set carries timestamps (legacy saves); an individual set missing
    // them renders an em dash. The Sets column has no meaningful total here — match duration
    // already has its own Match Story card — so it stays a dash.
    const durations = sets.map(s => formatSetDuration(s.startedAt, s.endedAt));
    const durationFoot = durations.some(d => d != null) ? `
                <tfoot>
                    <tr>
                        <td class="box-score-name">Duration</td>
                        ${durations.map(d => `<td>${d != null ? escapeHtml(d) : '&mdash;'}</td>`).join('')}
                        <td class="box-score-sets-col">&mdash;</td>
                    </tr>
                </tfoot>` : '';

    return `
        <div class="box-score-wrap">
            <table class="box-score">
                <thead>
                    <tr>
                        <th class="box-score-name"></th>
                        ${headerCells}
                        <th class="box-score-sets-col">Sets</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td class="box-score-name"><span class="box-score-dot" style="background:${team1Color}"></span>${escapeHtml(state.team1Name)}</td>
                        ${team1Cells}
                        <td class="box-score-sets-col ${winner === 1 ? 'box-score-win' : 'box-score-lose'}">${state.team1Sets}</td>
                    </tr>
                    <tr>
                        <td class="box-score-name"><span class="box-score-dot" style="background:${team2Color}"></span>${escapeHtml(state.team2Name)}</td>
                        ${team2Cells}
                        <td class="box-score-sets-col ${winner === 2 ? 'box-score-win' : 'box-score-lose'}">${state.team2Sets}</td>
                    </tr>
                </tbody>${durationFoot}
            </table>
        </div>
    `;
}

// v4.20 T2: rAF count-up for the full-time hero digits, 0 -> final over ~600ms.
// Skipped entirely (caller renders final values instantly) on restore or reduced-motion.
function runSetsCountUp(el1, el2, final1, final2) {
    const duration = 600;
    const start = performance.now();
    function step(now) {
        const t = Math.min(1, (now - start) / duration);
        el1.textContent = Math.round(final1 * t);
        el2.textContent = Math.round(final2 * t);
        if (t < 1) {
            requestAnimationFrame(step);
        }
    }
    requestAnimationFrame(step);
}

// v4.20 T3: pure stat-derivation functions for the "Match Story" card strip. Each takes only
// the `sets` array (state.setHistory) — no state access, no DOM reads — so re-running the same
// derivation on reload (endMatch({fromRestore:true})) reproduces identical cards. Every one
// tolerates legacy saves via `(s.points || [])`: setHistory entries predate per-rally point
// logging in some old saves and simply yield a zero/degenerate result, never a crash.

// v4.20 T4: single-set run scanner. Extracted out of longestRun() so the chart marker (which
// needs a start index into ONE set's points) and the Match Story "Longest Run" card (which
// needs the best run across the WHOLE match) share one source of truth — two independent
// scanners would risk disagreeing about what counts as the longest run on the same screen.
function longestRunInSet(points) {
    let best = { len: 0, team: 0, startIdx: -1 };
    let len = 0, team = 0, startIdx = -1;
    (points || []).forEach((p, i) => {
        if (p.team === team) {
            len += 1;
        } else {
            len = 1;
            team = p.team;
            startIdx = i;
        }
        if (len > best.len) best = { len, team, startIdx };
    });
    return best; // best.len === 0 → no data
}

function longestRun(sets) {
    let best = { len: 0, team: 0, set: 0 };
    sets.forEach(s => {
        const r = longestRunInSet(s.points || []);
        // Strict `>` (not `>=`) preserves the original point-by-point scan's tie behaviour:
        // when two sets share the same max run length, the earlier set in `sets` order wins.
        if (r.len > best.len) best = { len: r.len, team: r.team, set: s.set };
    });
    return best; // best.len === 0 → no data
}

function biggestComeback(sets) {
    let best = { deficit: 0, set: 0, winner: 0 };
    sets.forEach(s => {
        // Not a comeback: a set nobody won, or one whose last points were given (see earlySets).
        const last = s.points?.at(-1);
        if (!s.winner || last?.team1Score !== s.team1Score || last.team2Score !== s.team2Score) return;
        let maxDeficit = 0;
        (s.points || []).forEach(p => {
            const winnerScore = s.winner === 1 ? p.team1Score : p.team2Score;
            const loserScore  = s.winner === 1 ? p.team2Score : p.team1Score;
            maxDeficit = Math.max(maxDeficit, loserScore - winnerScore);
        });
        if (maxDeficit > best.deficit) best = { deficit: maxDeficit, set: s.set, winner: s.winner };
    });
    return best;
}

// A lead change is when the team that is AHEAD changes hands. A tie is NOT a lead change,
// and it does not clear the incumbent leader — so lead → tie → same team ahead counts as
// ZERO (the lead never changed hands), while lead → tie → other team ahead counts as ONE.
// This is the only stat where a naive "count sign flips" reading double-counts every deuce.
function leadChanges(sets) {
    let total = 0, worst = { count: 0, set: 0 };
    sets.forEach(s => {
        let count = 0, leader = 0; // 0 = nobody has led yet
        (s.points || []).forEach(p => {
            const sign = Math.sign(p.team1Score - p.team2Score); // 1 | -1 | 0
            if (sign === 0) return;                  // tie: retain incumbent leader
            if (leader !== 0 && sign !== leader) count++;
            leader = sign;
        });
        total += count;
        if (count > worst.count) worst = { count, set: s.set };
    });
    return { total, worst }; // total === 0 → hide the card; worst.set names the wildest set
}

// No reference impl given in the plan doc (§3.3) — written in the same style as the three
// above. Spec: max abs(team1Score - team2Score) reached at any rally across the whole match,
// plus which side held it and in which set.
function largestLead(sets) {
    let best = { lead: 0, team: 0, set: 0 };
    sets.forEach(s => {
        (s.points || []).forEach(p => {
            const lead = Math.abs(p.team1Score - p.team2Score);
            if (lead > best.lead) best = { lead, team: p.team1Score > p.team2Score ? 1 : 2, set: s.set };
        });
    });
    return best; // best.lead === 0 → no data
}

function formatMatchDuration(sec) {
    if (sec == null) return null;
    const h = Math.floor(sec / 3600);
    // floor, not round: rounding carries 3590s to "60m" and 7175s to "1h 60m".
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// v4.21 Task 9: a single set's duration from its setHistory timestamps. Returns null when
// either stamp is missing (any set played before v4.21, i.e. a migrated schema-3 save), which
// is the signal the box score uses to hide the cell — and the whole row when no set has one.
// Sub-minute sets read in seconds; formatMatchDuration would render a 40-second test set "0m".
function formatSetDuration(startedAt, endedAt) {
    if (startedAt == null || endedAt == null) return null;
    const ms = endedAt - startedAt;
    if (!(ms >= 0)) return null;  // negative (clock moved) or NaN — not >0, so a 0ms set reads "0s"
    const sec = Math.round(ms / 1000);
    return sec < 60 ? `${sec}s` : formatMatchDuration(sec);
}

// Side name (1/2) for card details — indexes the CURRENT team1Name/team2Name, which is
// correct post-swap because setHistory[].points is remapped by swapTeams() (see CLAUDE.md,
// "Side-swap vs. team-swap"). team === 0 (no data) falls back to team1Name; the caller never
// renders that case since the owning card is hidden when its stat is degenerate.
function sideName(team) {
    return team === 2 ? state.team2Name : state.team1Name;
}

// v4.20 T3: assembles the Match Story card strip — at most 5 cards, in the table-priority
// order from plan doc §3.3 (Duration, Total Rallies, Longest Run, Lead Changes, Biggest
// Comeback, Largest Lead, Points). Degenerate cards are omitted outright, never rendered as
// "0" — an empty-ish strip with 2 strong cards beats 7 weak ones.
function buildMatchStoryCards() {
    const sets = state.setHistory;
    const played = sets.filter(s => s.points?.length !== 0); // empty: a set given without play. Old saves have none at all.
    if (!played.length) return [];
    const candidates = [];

    const durationLabel = formatMatchDuration(state.matchDurationSec);
    if (durationLabel != null) {
        candidates.push({ eyebrow: 'Duration', value: escapeHtml(durationLabel), detail: '' });
    }

    const totalRallies = sets.reduce((a, s) => a + (s.points || []).length, 0);
    candidates.push({
        eyebrow: 'Total rallies',
        value: String(totalRallies),
        detail: `${played.length} set${played.length === 1 ? '' : 's'} played`
    });

    const run = longestRun(sets);
    if (run.len >= 3) {
        candidates.push({
            eyebrow: 'Longest run',
            value: `${run.len}-0 run`,
            detail: `${escapeHtml(sideName(run.team))} &middot; Set ${run.set}`
        });
    }

    const changes = leadChanges(sets);
    if (changes.total > 0) {
        candidates.push({
            eyebrow: 'Lead changes',
            value: String(changes.total),
            detail: `Wildest in Set ${changes.worst.set}`
        });
    }

    const comeback = biggestComeback(sets);
    if (comeback.deficit >= 3) {
        candidates.push({
            eyebrow: 'Biggest comeback',
            value: `from ${comeback.deficit} down`,
            detail: `${escapeHtml(sideName(comeback.winner))} &middot; Set ${comeback.set}`
        });
    }

    const lead = largestLead(sets);
    if (lead.lead >= 4) {
        candidates.push({
            eyebrow: 'Largest lead',
            value: `${lead.lead}-point lead`,
            detail: `${escapeHtml(sideName(lead.team))} &middot; Set ${lead.set}`
        });
    }

    const totalT1 = sets.reduce((a, s) => a + s.team1Score, 0);
    const totalT2 = sets.reduce((a, s) => a + s.team2Score, 0);
    candidates.push({
        eyebrow: 'Points',
        value: String(totalT1 + totalT2),
        detail: `${escapeHtml(state.team1Name)} ${totalT1} &middot; ${escapeHtml(state.team2Name)} ${totalT2}`
    });

    // Cap the strip so a rich match doesn't render a wall of cards. A plain slice(0, 5) in
    // table order would drop Points from a match that triggered every situational card —
    // contradicting its own "never hide" rule, since its value is always meaningful. So the
    // two never-hide cards get guaranteed slots, and the rest are selected story-first: a
    // run / comeback / lead-change is the whole point of a "Match Story" strip, whereas
    // Duration is context and is the first thing worth losing.
    const MAX_CARDS = 5;
    const SELECTION_PRIORITY = [
        'Total rallies', 'Points',                                   // never-hide: guaranteed
        'Longest run', 'Biggest comeback', 'Lead changes',            // the story
        'Largest lead', 'Duration'                                   // context
    ];
    const kept = new Set(
        candidates
            .slice()
            .sort((a, b) => SELECTION_PRIORITY.indexOf(a.eyebrow) - SELECTION_PRIORITY.indexOf(b.eyebrow))
            .slice(0, MAX_CARDS)
            .map(c => c.eyebrow)
    );
    // filter preserves the §3.3 table order the candidates were pushed in, so selection
    // priority changes only WHICH cards survive, never the left-to-right reading order.
    return candidates.filter(c => kept.has(c.eyebrow));
}

// Renders buildMatchStoryCards() into the `.story-strip` wrap-row of `.story-card`s. The
// empty-cards guard below is defensive only and is currently unreachable: Total Rallies and
// Points are pushed unconditionally, so the card list is never shorter than 2. Keep the guard
// so the function stays safe if either of those ever gains a hide-rule.
function renderMatchStoryStrip() {
    const cards = buildMatchStoryCards();
    if (cards.length === 0) return '';
    const cardsHTML = cards.map(c => `
        <div class="story-card">
            <div class="story-card-eyebrow">${c.eyebrow}</div>
            <div class="story-card-value">${c.value}</div>
            ${c.detail ? `<div class="story-card-detail">${c.detail}</div>` : ''}
        </div>
    `).join('');
    return `<div class="story-strip">${cardsHTML}</div>`;
}

// v4.20 T0: extracted from endMatch() — builds the #finalScore innerHTML. Must receive
// fromRestore explicitly (not read from a global) since count-up animation (T2) is gated on it.
function renderFinalScore(fromRestore) {
    const { team1Color, team2Color } = sideColors();
    const winner = matchWinner();
    const early = earlyEnd();
    // Count-up only on a live match end; restore and reduced-motion render final values instantly.
    const skipCountUp = fromRestore || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let scoreHTML = '';
    if (early) {
        const [left, right] = state.team1OriginalId === 'A' ? [early.a, early.b] : [early.b, early.a];
        scoreHTML += `<p class="end-note">Set ${early.set}, ${left}–${right} · ${escapeHtml(eventText(early))}</p>`;
    }
    scoreHTML += `
        <div class="ft-scoreline">
            <div class="ft-team">
                <span class="ft-dot" style="background:${team1Color}"></span>
                <span class="ft-name">${escapeHtml(state.team1Name)}</span>
            </div>
            <div class="ft-sets">
                <span id="ftDigit1" class="ft-digit ${winner === 1 ? 'ft-digit-win' : ''}">${skipCountUp ? state.team1Sets : 0}</span>
                <span class="ft-sep">&mdash;</span>
                <span id="ftDigit2" class="ft-digit ${winner === 2 ? 'ft-digit-win' : ''}">${skipCountUp ? state.team2Sets : 0}</span>
            </div>
            <div class="ft-team">
                <span class="ft-dot" style="background:${team2Color}"></span>
                <span class="ft-name">${escapeHtml(state.team2Name)}</span>
            </div>
        </div>`;

    // v4.20 T3: Match Story card strip (replaces the Batch A placeholder). The old
    // total-points line now lives inside the "Points" card — see buildMatchStoryCards().
    scoreHTML += renderMatchStoryStrip();

    scoreHTML += buildBoxScoreTable(team1Color, team2Color);

    scoreHTML += courtOnly(`
        <div class="lead-key court-only">
            <h3>Who was ahead</h3>
            <span><i style="background:${team1Color}"></i>${escapeHtml(state.team1Name)}, above the line</span>
            <span><i style="background:${team2Color}"></i>${escapeHtml(state.team2Name)}, below the line</span>
        </div>`);
    scoreHTML += `<div class="set-charts" style="--most:${Math.max(1, ...state.setHistory.map(s => s.points?.length || 0))}">`;
    state.setHistory.forEach(set => {
        scoreHTML += renderSetChart(set);
    });
    scoreHTML += '</div>';

    document.getElementById('finalScore').innerHTML = scoreHTML;

    if (!skipCountUp) {
        runSetsCountUp(
            document.getElementById('ftDigit1'),
            document.getElementById('ftDigit2'),
            state.team1Sets,
            state.team2Sets
        );
    }
}

function buildResultSummary() {
    const early = earlyEnd()?.how;
    const t1Won = state.team1Sets >= state.team2Sets;
    const winner = t1Won ? state.team1Name : state.team2Name;
    const loser  = t1Won ? state.team2Name : state.team1Name;
    const setsW  = Math.max(state.team1Sets, state.team2Sets);
    const setsL  = Math.min(state.team1Sets, state.team2Sets);
    const sets = state.setHistory.map(s =>
        t1Won ? `${s.team1Score}-${s.team2Score}` : `${s.team2Score}-${s.team1Score}`).join(', ');
    const url = location.origin + location.pathname;
    const result = early === 'abandoned' ? `${winner} ${setsW}-${setsL} ${loser}, abandoned`
        : `${winner} def. ${loser} ${setsW}-${setsL}${early ? ' by forfeit' : ''}`;
    return `🏐 ${result}${sets && ` (${sets})`}\nScored with SpikeSheet — ${url}`;
}

async function shareResult() {
    const text = buildResultSummary();
    try {
        const method = await shareOrCopy({ text }, text);
        if (!method) return;
        if (method === 'clipboard') flashButtonLabel('shareResult', 'Copied!');
        track('result_shared', { method });
    } catch (_) {
        track('share_error', { reason: 'clipboard_failed' });
        flashButtonLabel('shareResult', 'Copy failed');
    }
}

const originalButtonLabels = {};

function flashButtonLabel(id, label) {
    const button = document.getElementById(id);
    if (!button) return;

    if (!originalButtonLabels[id]) {
        originalButtonLabels[id] = button.textContent;
    }

    const originalLabel = originalButtonLabels[id];

    if (button.dataset.flashTimer) {
        clearTimeout(button.dataset.flashTimer);
    }

    button.textContent = label;

    button.dataset.flashTimer = setTimeout(() => {
        button.textContent = originalLabel;
        delete button.dataset.flashTimer;
    }, 1500);
}

const UNDO_LABELS = { pt: 'point', to: 'timeout', sub: 'substitution', lib: 'libero replacement', serve: 'serve change', card: 'card', delay: 'delay sanction' };

function undoLastAction() {
    if (state.pointHistory.length === 0) return;
    const { nSets, nPts, nLog, ...fields } = state.pointHistory.pop();
    const undone = state.log[nLog] ?? { k: 'pt' }; // steps taken before v4.33 are not in the log: all points
    const wasOver = state.matchOver;
    track('undo_point', { set: state.currentSet, action: undone.k });

    // checkSetWin() ran exactly one switchSides() after this step was pushed, and switchSides()
    // never remaps pointHistory, so the names are one switch ahead of the step's per-side fields.
    // Reverse it first. (swapTeams() does remap, so manual and decider swaps are already in step.)
    // A match-ending point does not advance currentSet or switch sides, so it is not a crossing.
    if (fields.currentSet !== state.currentSet) switchSides();
    if (state.setHistory.length > nSets) state.currentSetPoints = state.setHistory.pop().points || [];
    state.currentSetPoints = state.currentSetPoints.slice(0, nPts);
    state.log = state.log.slice(0, nLog);
    Object.assign(state, fields);
    state.matchOver = false;

    // The undone point is the one that sent the teams across the net: bring them back, so the
    // switch is offered again when the point is really reached.
    if (state.deciderSideSwitched
            && !(isDeciderSet() && Math.max(state.team1Score, state.team2Score) >= deciderSwitchPoint())) {
        state.deciderSideSwitched = false;
        swapTeams();
    }

    if (wasOver) {
        // The match is live again: take back what its end recorded.
        state.matchDurationSec = null;
        const history = loadMatchHistory();
        // An entry written before v4.33 has no startedAt.
        if (history[0] && history[0].startedAt === (undone.at ? state.matchStartedAt : undefined)) {
            writeHistory(history.slice(1));
            updateHistoryButton();
        }
        acquireWakeLock();
    }

    if (state.hasRotation && !state.team1Rotation.length) { // it was ended on the lineup screen
        _restoredRotationSetup = { ...rotationSetupState, isNewSet: true };
        showNewSetRotationSetup();
    } else showScoreboard();
    // Always said: side swaps and lineups have no step, so the step undone may not be the last thing done.
    const team = undone.t === state.team1OriginalId ? state.team1Name : state.team2Name;
    showNotice(undone.k === 'end' ? 'Match resumed.' : `Undone: ${undone.t && undone.k !== 'serve' ? team + ' ' : ''}${UNDO_LABELS[undone.k]}`);
    _saveWarned = false; // the notice above may have replaced the warning: if this save fails too, say it again
    updateDisplay();
}

function updateTimeoutDots(team, timeoutsLeft) {
    const container = document.getElementById(`timeoutDots${team}`);
    const total = getRules().timeoutsPerSet;
    let html = '';
    for (let i = 0; i < total; i++) {
        html += `<span class="timeout-dot${i < timeoutsLeft ? ' active' : ''}"></span>`;
    }
    container.innerHTML = html;
}

// Which way the six walked between two lineups: 1 for a rotation, -1 for undoing one, else 0.
// Five of six is enough, because the libero often comes off on the same side-out.
function walkStep(before, after) {
    if (before?.length !== 6 || after.length !== 6) return 0;
    const walked = k => after.filter((p, i) => p === before[(i + k + 6) % 6]).length >= 5;
    return walked(1) ? 1 : walked(-1) ? -1 : 0;
}

// Slides six tiles, given in rotation order, in from the places their players just left.
function walkTiles(tiles, step) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    tiles.forEach((tile, i) => {
        const from = tiles[(i + step + 6) % 6];
        tile.animate?.([{ transform: `translate(${from.offsetLeft - tile.offsetLeft}px, ${from.offsetTop - tile.offsetTop}px)` }, { transform: 'none' }],
            { duration: 450, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    });
}

let _drawnLineup = {}; // per side: the team and lineup last drawn there

function updateRotationDisplay(team, rotation, captain, libero, isServing) {
    const grid = document.getElementById(`rotation${team}`);
    const id = state[`team${team}OriginalId`], last = _drawnLineup[team];
    _drawnLineup[team] = { id, rotation: [...rotation] };
    const step = last?.id === id && !classicOn() ? walkStep(last.rotation, rotation) : 0;
    if (step) walkTiles([1, 2, 3, 4, 5, 6].map(pos => grid.querySelector(`[data-pos="${pos}"]`)), step);
    const positions = grid.querySelectorAll('.rotation-pos');
    const subs = team === 1 ? state.team1Subs : state.team2Subs;

    const positionMap = [3, 2, 1, 4, 5, 0];

    positions.forEach((pos, index) => {
        const rotationIndex = positionMap[index];
        const playerNum = rotation[rotationIndex] || '-';

        const playerNumEl = pos.querySelector('.player-num');
        const subIndicator = pos.querySelector('.sub-indicator');

        playerNumEl.textContent = playerNum;
        playerNumEl.classList.remove('captain');
        const out = outReason(team, playerNum);
        pos.classList.toggle('out', !!out);
        pos.classList.remove('server', 'libero-in');
        subIndicator.classList.remove('visible');

        if (playerNum === captain) {
            playerNumEl.classList.add('captain');
        }
        if (playerNum === libero) {
            pos.classList.add('libero-in');
        }
        if (isServing && rotationIndex === 0) {
            pos.classList.add('server');
        }

        const replaced = subs[rotationIndex]?.original;
        if (replaced) {
            subIndicator.textContent = replaced;
            subIndicator.classList.add('visible');
        }
        pos.setAttribute('aria-label', `Position ${rotationIndex + 1}: player ${playerNum}${replaced ? `, in for ${replaced}` : ''}${out ? ', must be replaced' : ''}`);
    });
}

function updateRotationSetupColors() {
    [state.team1OriginalId, state.team2OriginalId].forEach((id, i) => {
        for (const part of ['rgb', 'ink']) {
            document.querySelectorAll('.rotation-setup-team')[i]
                ?.style.setProperty(`--this-team-${part}`, `var(--team${id === 'A' ? 1 : 2}-${part})`);
        }
    });
}

// Text on a team colour. The new look keeps white while it reaches 3:1, enough for its bold 19px and up.
function inkFor(rgb) {
    const [r, g, b] = rgb.split(',').map(Number);
    if (classicOn()) return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#0a1437' : '#ffffff';
    const [R, G, B] = [r, g, b].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * R + 0.7152 * G + 0.0722 * B > 0.3 ? '#0a1c1f' : '#ffffff';
}

function updateTeamColors() {
    const team1Container = document.querySelector('.current-set .team1');
    const team2Container = document.querySelector('.current-set .team2');
    const team1ScoreEl = document.getElementById('team1Score');
    const team2ScoreEl = document.getElementById('team2Score');
    const timeline1 = document.querySelector('.timeline-team:first-child');
    const timeline2 = document.querySelector('.timeline-team:last-child');
    
    const { team1Color, team2Color, team1Rgb, team2Rgb } = sideColors();
    const [team1Label, team2Label] = state.team1OriginalId === 'A' ? ['team1', 'team2'] : ['team2', 'team1'];

    const applyTeamStyle = (container, scoreEl, color, rgbVal, timelineEl, timelineClass) => {
        container.style.borderColor = color;
        container.style.boxShadow = `inset 0 0 30px rgba(${rgbVal}, 0.06), 0 0 0 1px rgba(${rgbVal}, 0.08)`;
        container.style.setProperty('--this-team-rgb', rgbVal);
        scoreEl.style.color = color;
        scoreEl.style.textShadow = `0 0 32px rgba(${rgbVal}, 0.4)`;
        if (timelineEl) timelineEl.setAttribute('data-team-color', timelineClass);
    };

    applyTeamStyle(team1Container, team1ScoreEl, team1Color, team1Rgb, timeline1, team1Label);
    applyTeamStyle(team2Container, team2ScoreEl, team2Color, team2Rgb, timeline2, team2Label);

    // v4.10: expose side-mapped color + readable ink for CSS (score buttons, plates)
    document.documentElement.style.setProperty('--side1-rgb', team1Rgb);
    document.documentElement.style.setProperty('--side2-rgb', team2Rgb);
    document.documentElement.style.setProperty('--side1-ink', inkFor(team1Rgb));
    document.documentElement.style.setProperty('--side2-ink', inkFor(team2Rgb));
    document.documentElement.style.setProperty(`--${team1Label}-ink`, inkFor(team1Rgb));
    document.documentElement.style.setProperty(`--${team2Label}-ink`, inkFor(team2Rgb));
}

function pulseScore(el) {
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    el.addEventListener('animationend', () => el.classList.remove('pulse'), { once: true });
}

function updateDisplay() {
    updateTeamColors();

    for (const team of [1, 2]) {
        const el = document.getElementById(`team${team}Display`), name = state[`team${team}Name`];
        el.textContent = name;
        el.classList.toggle('long-name', name.length > 40);
    }

    const t1El = document.getElementById('team1Score');
    const t2El = document.getElementById('team2Score');
    t1El.textContent = state.team1Score;
    t2El.textContent = state.team2Score;
    if (_scorePulseTeam === 1) pulseScore(t1El);
    else if (_scorePulseTeam === 2) pulseScore(t2El);
    _scorePulseTeam = null;
    let setsHTML = '';
    if (state.setHistory.length === 0) {
        setsHTML = '<span class="no-sets">No sets completed</span>';
    } else {
        state.setHistory.forEach((set, index) => {
            // Use winnerOriginalId if available (new format), fallback to winner (old format)
            const winnerTeamId = set.winnerOriginalId || (set.winner === 1 ? 'A' : 'B');
            const winnerClass = winnerTeamId === 'A' ? 'teamA-set-win' : 'teamB-set-win';
            setsHTML += `<div class="set-score-item ${winnerClass}">${set.team1Score}-${set.team2Score}</div>`;
        });
    }
    // Two places, one for each look
    for (const id of ['setsScoreCenter', 'setsPlayed']) {
        const el = document.getElementById(id);
        if (el) el.innerHTML = setsHTML;
    }
    const tally = document.getElementById('setsTally');
    if (tally) tally.textContent = `Sets ${state.team1Sets}–${state.team2Sets}`;

    const serveBall = document.getElementById('serveBall');
    serveBall.classList.toggle('right', state.serving === 2);

    // The serve ball takes the serving side's colour, set just above by updateTeamColors().
    document.getElementById('serveIndicator').style.setProperty('--serve-rgb', `var(--side${state.serving}-rgb)`);

    updateTimeoutDots(1, state.team1Timeouts);
    updateTimeoutDots(2, state.team2Timeouts);

    const timeoutsEnabled = getRules().timeoutsPerSet > 0;
    document.querySelectorAll('.timeout-container').forEach(el => {
        el.classList.toggle('hidden', !timeoutsEnabled);
    });

    document.getElementById('timeout1').disabled = state.team1Timeouts === 0;
    document.getElementById('timeout2').disabled = state.team2Timeouts === 0;

    updateRotationDisplay(1, state.team1Rotation, state.team1Captain, state.team1Libero, state.serving === 1);
    updateRotationDisplay(2, state.team2Rotation, state.team2Captain, state.team2Libero, state.serving === 2);

    document.getElementById('matchTypeDisplay').textContent = `Best of ${state.matchType}`;

    const isFinalSet = state.currentSet === state.matchType;
    const pointsToWin = getPointsToWin();
    document.getElementById('currentSetDisplay').textContent =
        `Set ${state.currentSet} (to ${pointsToWin} pts${isFinalSet ? ' - Final Set' : ''})`;

    document.getElementById('timelineSetNumber').textContent = state.currentSet;

    const serveIcon = '<svg class="first-serve-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" role="img" aria-label="First serve"><circle cx="12" cy="12" r="10"/><path d="M12 2c3 4.5 3 15.5 0 20M2.5 9c5 2.5 14 2.5 19 0M3.5 17c4.5-3.5 12.5-3.5 17 0"/></svg>';
    document.getElementById('timelineTeam1Label').innerHTML = state.firstServer === 1 ? serveIcon : '';
    document.getElementById('timelineTeam2Label').innerHTML = state.firstServer === 2 ? serveIcon : '';

    let team1HTML = '';
    let team2HTML = '';

    if (state.currentSetPoints.length === 0) {
        team1HTML = '<span class="timeline-empty">No points yet</span>';
        team2HTML = '';
    } else {
        state.currentSetPoints.forEach(point => {
            if (point.team === 1) {
                team1HTML += `<div class="timeline-cell scored">${point.team1Score}</div>`;
                team2HTML += `<div class="timeline-cell empty">&nbsp;</div>`;
            } else {
                team1HTML += `<div class="timeline-cell empty">&nbsp;</div>`;
                team2HTML += `<div class="timeline-cell scored">${point.team2Score}</div>`;
            }
        });
    }

    const team1TimelineEl = document.getElementById('team1Timeline');
    const team2TimelineEl = document.getElementById('team2Timeline');
    team1TimelineEl.innerHTML = team1HTML;
    team2TimelineEl.innerHTML = team2HTML;

    team1TimelineEl.scrollLeft = team1TimelineEl.scrollWidth;
    team2TimelineEl.scrollLeft = team2TimelineEl.scrollWidth;
    renderEventLog();
    saveState();
}

document.addEventListener('DOMContentLoaded', init);
