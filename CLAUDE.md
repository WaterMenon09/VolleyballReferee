# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development

No build system or dependencies **for development**. `open index.html` is a quick look only;
**verify over HTTP** (`python3 -m http.server 8000`) — `file://` cannot follow `guides/` or `../`
links and never registers the SW. On `localhost`/`127.0.0.1`/`[::1]`, `index.html` deliberately
unregisters the SW and clears its caches (stale cache-first assets masked edits): test offline at
`http://app.localhost:8000` (sends real analytics, if you say yes there). `http.server` sends
no `Cache-Control`, so a browser reused across sessions can run a **stale `app.js` even with the SW
off** — check `APP_VERSION` in the page before trusting a test run.

Any push to `main` deploys to GitHub Pages (`.github/workflows/deploy.yml`). `main` requires that
workflow's `check` job to pass, admins included, so a release goes through a pull request: a direct
push of an untested commit is refused. **Renaming the job blocks every PR** until the branch
protection rule names the new one.

- **Tests (v4.33): `node --test tests/*.test.mjs`** — no install; pass the glob, a bare folder fails
  on Node 24. They load the real `app.js` in `node:vm` with a stub DOM, so they cover match logic only,
  never layout or events. CI runs them and `node --check` on `app.js`/`sw.js` for every pull request
  and push to `main`; the minify gate runs only in the deploy job, so **not on pull requests**;
  inline `<script>`s and JSON-LD blocks are unchecked — parse JSON-LD after editing it.
- **`tests/rules.mjs` is the scoring rules written a second time, from the FIVB rulebook:** points, sets, serve,
  rotation, court sides, substitutions, libero, timeouts and penalty points. A test plays random matches through it
  and `app.js` and compares them after every action. **Never copy code from `app.js` into it or change it just to
  make the test pass:** when the two differ, the rulebook decides. It leaves out sendings-off, exceptional
  substitutions and early endings, which have tests of their own.
- **`docs/` is gitignored:** plans (`docs/todo/` active, `docs/done/` finished) are local-only,
  absent from worktrees and clones.
- **Name root-level scratch pages/captures `_*.html` / `_*.png`** (gitignored), or a reflexive
  `git add .` commits them and the next deploy publishes them.

### The deploy minifies; the repo does not (v4.27)

**`app.js`, `usage.js`, `styles.css` and `court.css` are minified in CI, in the runner's checkout only** — nothing is
committed and no dependency enters local dev (figures: `CHANGELOG.md` v4.27/v4.29). **Do not
"simplify" this into a committed build output or a repo-level toolchain** — that is the maintenance
cost the vanilla-JS, no-build-step decision exists to avoid.

**Maintenance traps:**

- **esbuild stays PINNED** (`0.28.2`, never `@latest`) and runs via `npx --yes`, which caches in
  `~/.npm` — **never `npm install` in the repo root**: the deploy ships `path: '.'`, so
  `node_modules/` would be published. Rationale: the comment above `Minify deployed assets`.
- **`Verify minified output` is a release gate** (size, globals, rule order; rationale in the
  comment above that step). Minified `app.js` must stay < 160,000 B, `styles.css` < 95,000 B and `court.css` < 65,000 B;
  guide CSS lives in both stylesheets and spends that budget, so on "looks unminified" after real
  growth, raise the ceiling deliberately. `index.html`'s stale-cache net probes
  `window.showScreen`/`window.startMatch` by name, and a line after `app.js` probes `applyUi` — never
  rename them.
- **The minify step is a hardcoded filename list** and the gate checks only three of the outputs, so
  **neither detects a new asset left unminified.** A new deployed `.js`/`.css` file goes in **both**
  that step and `APP_SHELL`. The `guides/*.html` pages deliberately add none.
- **`index.html` and `sw.js` are deliberately NOT minified** — inline-script risk outweighs the
  bytes; `sw.js` is tiny and cache-busts everything else.
- **Measure Core Web Vitals with `--throttling-method=devtools`, never Lighthouse's default
  `simulate`:** it is a model, invented an LCP problem, varies between identical builds, and is
  near-blind to CLS (figures: `CHANGELOG.md` v4.27/v4.28).
- **A change to what the deploy emits still needs the `sw.js` VERSION bump**, even with no source
  change — `app.js` and the stylesheets are cache-first, so returning clients would keep the old bytes.

### Release checklist

Every `vX.YZ:` release commit bumps all five together (`docs:`/`ci:` commits bump nothing):

1. `CHANGELOG.md` — `## vX.YZ — YYYY-MM-DD` on top; Keep a Changelog groups; blank lines around
   headings and lists (markdownlint).
2. `index.html` footer — `vX.YZ | Created by Menon Pranto`.
3. `app.js` `APP_VERSION` — sent to GA as `app_version`.
4. `app.js` `CHANGELOG_ENTRIES` — a user-facing entry written for a referee; its `changes[0]` is
   also the homepage What's-new headline (`renderHomeWhatsNew()` shows the newest three).
5. `sw.js` `VERSION = 'vX.Y.Z'`, dotted per digit (`v4.29` → `'v4.2.9'`).

A changed page also bumps its `sitemap.xml` `<lastmod>` (a guide, its JSON-LD `dateModified` too).
README has no version history; it links to `CHANGELOG.md`, whose own "Versioning" section lists
only items 1, 2 and 5 — this list is the complete one.

## Naming: the app is SpikeSheet, the repo is VolleyballReferee (v4.23)

The v4.23 rename to **SpikeSheet** (see its `CHANGELOG.md` entry) covered app identity only. **The
repo and Pages URL deliberately did not move** — that would orphan every installed PWA at the old
SW `scope`, break the absolute OG tags, and split analytics history. So three things look wrong but
are correct:

- **Absolute `https://watermenon09.github.io/VolleyballReferee/` URLs keep that path** (canonical,
  OG/Twitter and JSON-LD in `index.html` and `guides/*.html`; `sitemap.xml`; `robots.txt`), as do
  `github.com/watermenon09/VolleyballReferee` links. "Finishing the rename" breaks links and unfurls.
- **Every `localStorage` key keeps its `vb-` prefix** (`vb-settings`, `vb-match-state`,
  `vb-match-history`, `vb-team-colors`, `vb-install-dismissed`, `vb-saved-teams`, `vb-rule-presets`, `vb-new-look-seen`, `vb-usage`); renaming one silently wipes users'
  data or re-shows the one-time iOS install banner. Never rebrand a storage key. `vb-match-state` is
  also hard-coded in `index.html`'s `<head>` entry gate, independently of `STORAGE_KEY`.
- **The `vbref-` SW cache prefix stays** — it is internal, and `sw.js`'s cleanup filters on
  `k !== CACHE`, so renaming it gains nothing.

## Architecture

A single-page vanilla JS app (four source files plus PWA support files), plus static pages outside
the SPA:

- `index.html` — all app markup; five screens toggled via the `hidden` class. Its inline `<style>`
  (entry-gate rule, `.court-only`) and its inline logic scripts (entry gate, first-paint look, gtag config,
  `applyUi` check, stale-cache net, SW registration) are deliberate exceptions to the next lines
- `styles.css` — the base layout and the **original** look, app **and** guides
- `court.css` — the **default** look since v5.0, on top of `styles.css`, app **and** guides (see "The two looks")
- `app.js` — all app logic; one classic script, no modules
- `manifest.webmanifest` — relative `start_url`/`scope` (`"./"`), so it works under the
  `/VolleyballReferee/` subpath and locally
- `sw.js` — service worker; `fonts/` — self-hosted woff2 (Archivo for `court.css`; Big Shoulders Display and
  Saira Semi Condensed for the original look and the match sheet), all in `APP_SHELL`
- `usage.js` — asks before Google Analytics, on the app, the guides and `privacy.html` (see its section)
- `privacy.html` — the privacy policy Google Play links to; linked from Settings and the homepage, and in `APP_SHELL`
- `icons/` — the app icon, drawn by the owner: the ball alone (`app-192`/`app-512`), and on black for Android, which cuts its own
  shape (`app-full-512`; its ball fills the 79% Android shows). iPhones put black behind `app-512` themselves; `volleyball.png` is a copy of `app-512`, kept only for pages cached before v5.02), `result-screen.webp` and `result-court.webp` (homepage, one for each look,
  precached), `social-card.png` (unfurls only)
- `guides/` — static rules pages (hub + one per topic) on `../styles.css`, **without** `app.js`, so
  their gtag keeps its automatic page_view — never copy `index.html`'s `send_page_view: false`
- `robots.txt` (inert at the subpath; read its header before adding a directive), `sitemap.xml`
  (hand-maintained `<lastmod>`), `screenshots/` (README only)

### Screen flow

Five views in `index.html`, toggled via the `hidden` class. **Never toggle one directly — call
`showScreen(name)`** (two documented exceptions: see the screen-router and homepage sections).

1. `#home` — homepage (a `<main>`), routed to **on load** when no match is restorable (in-session,
   Play again / Return to setup land on `#setup`). **The markup default** (the only one without
   `hidden`) and the only screen that is a `<body>` child, not inside `.container`
2. `#setup` — match configuration form
3. `#rotationSetup` — starting rotations before each set, only when `state.hasRotation`
4. `#scoreboard` — active game screen
5. `#matchResult` — post-match result

Fourteen modals in `index.html`: `#firstServeModal`, `#endModal`, `#subModal`, `#cardModal`, `#timeoutModal` (`timeoutDuration`, default 30 s;
technical timeouts reuse it at a fixed 60 s), `#setBreakModal` (`setBreakDuration`, default 3 min),
`#returnToSetupModal`, `#deciderSwitchModal` (at `ceil(finalSetPoints / 2)` in the deciding set — 8
by default), `#serveSwitchModal`, `#settingsModal`, `#feedbackModal` (Web3Forms), `#historyModal`, `#sheetModal`,
`#changelogModal`.

### State management

All game state lives in one global `state` object (top of `app.js`). `rotationSetupState` is reset
each time rotation setup is shown **but is persisted** by `saveState()`: a mid-setup reload
re-applies its pending assignments via `_restoredRotationSetup` (matched on `isNewSet`); the
selected slot is deliberately not restored.

`updateDisplay()` renders the **scoreboard** and ends with `saveState()`; end scoreboard-affecting
mutations with it. Other screens have their own renderers (`renderFinalScore()`,
`updateRotationSetupDisplay()`), and some mutations call `saveState()` without rendering
(rotation-setup picks, `startMatch()`, `showNewSetRotationSetup()`).

### Settings and rules

Settings live in `vb-settings`. `loadSettings()` merges them over `DEFAULT_SETTINGS` with per-field
type checks and clamping (via `coerceSettingValue()`, shared with `sanitizeRules()`), so a new
setting with a default is safe — **if it is boolean or integer**; a string or float setting needs
its own branch **there**.

- **Match rules** (every `RULE_KEYS` entry: timeouts, set break, set points, technical timeouts,
  `substitutionsPerSet`) — snapshotted into `state.rules` by `snapshotRules()` in `beginMatch()`,
  never mutated mid-match, so a mid-match change applies from the next match. `getRules()` falls
  back to a fresh `snapshotRules()` while `state.rules` is null: before `beginMatch()`, after
  `resetMatchState()`, or on a legacy restore.
- **App preferences** (sound, vibration, keepAwake) — read live from `settings`; apply immediately.
- **`settings.matchType` (3|5) is a setup default, not a match rule** — absent from `RULE_KEYS`. It
  persists the format radio so a Best-of-5 preset does not read "Custom rules" after every reload.
  `state.matchType` is still read from the radio in `startMatch()`.

`WEB3FORMS_ACCESS_KEY` in `app.js` holds a live key (the `TODO(owner)` beside it is stale).

### Undo system

`pushSnapshot()` pushes one step onto `state.pointHistory` before every point, timeout, substitution,
libero replacement, serve change and card (v4.33; points only before). `undoLastAction()` pops it, restores
every field in it and clears `matchOver`. `#setBreakModal` and `#matchResult` have undo buttons too.
Names, players and `OriginalId`s are never snapshotted.

- **Call `pushSnapshot()` after every guard and before the first mutation.** A refused action must not
  leave an empty step.
- **`setHistory`, `currentSetPoints` and `log` are stored as lengths** (`nSets`, `nPts`, `nLog`) and
  rewound by truncation; copying them made a long match's save 1.8M characters, near Safari's limit.
  This works only because all three just grow between undos: an edit to an existing entry is not undone.
- **Everything in a step is restored as it is, timeouts and `techTimeoutsFired` included.** Undoing a
  timeout gives it back. A technical timeout has **no step of its own** — it belongs to the point that
  caused it; with its own step, undoing it would let it fire again at 9.
- **The boundary trap (fixed v4.30):** `checkSetWin()` runs exactly one `switchSides()` *after*
  the set-winning snapshot is pushed, and `switchSides()` does not remap `pointHistory`. So
  `undoLastAction()` reverses that switch before restoring — the teams go back to their sides for
  the restored set. `swapTeams()` *does* remap every snapshot, so a manual swap stays in place across
  undo. **Do not add a `pointHistory` remap to `switchSides()`** — it would double-correct
  (`swapTeams()` calls it, then swaps what belongs to the running set). A
  match-ending point neither switches sides nor advances `currentSet`, so undoing it is not a crossing.
- **Undoing a match point** also clears `matchDurationSec`, deletes the `vb-match-history` entry whose
  `startedAt` matches (a match that ended on v4.32 has none), and takes the wake lock again.
- **Every undo shows a notice, points included:** side swaps and lineups have no step, so the step
  undone may not be the last thing the referee did. The final `updateDisplay()` comes after the notice
  with `_saveWarned` cleared, so a failing save still gets the last word.
- A new snapshot field goes in `pushSnapshot()`, and a **per-team** one also in the `swapTeams()`
  snapshot remap; the restore is generic. Seed it in `migrate()` for steps saved by an older version.

### Match log (v4.33)

`state.log` is the append-only record the match sheet is built from; `#eventLog` lists it, through
`eventText()`, and is rendered only while it is open.
`logEvent(k, side, extra)` writes `{k, set, t, l, a, b, at, …}`. **Teams are `'A'`/`'B'` (`OriginalId`),
never a side**, so no swap ever remaps it. `l` is the team on the left court: a manual swap has no entry
of its own, so without `l` nothing records it. `state.partial` is true for a match begun before v4.33.

- `addPoint()` logs `pt` right after scoring, **before** `rotateTeam()` and `checkSetWin()`, which can
  log a libero exit, change the set and swap sides.
- `makeSubstitution()` decides sub or libero with `isLiberoReturn()` **before** it mutates.
- `beginMatch()` calls `resetMatchState()`, so the set 1 lineup is logged after it.

### Cards and sending off (v4.34)

`giveCard()` and `giveDelay()` go through `giveSanction()`. A person is `{ who: jersey }` or
`{ staff: code }`, never one shared field: a jersey may be the letter "C". A penalty (either kind) calls
`addPoint(opponent, [kind, entry])`, which logs the card **before** the point and inside the same undo
step, so one undo takes back both; the point carries `pen` for the match sheet.

- **Who is out is derived from the log (`outReason()`), never stored.** Expulsion lasts for its set,
  disqualification and an exceptional exit for the match. Every place that lets a player on court asks it.
- **An exceptional substitution (FIVB 15.7)** is offered when at most one legal substitute is left: the
  app cannot know who is injured, and that one is usually the starter who went off hurt. It records a pair with `ex`, which `subEntriesUsed()` skips, and drops the slot's `subs[]` entry.
- **A covered player who is sent off comes back on when the libero leaves**, so `addPoint()` ends with
  `askForSubstitute()`. That stays quiet when nobody can come on, or it would open an empty dialog after
  every point.
- **`lineupBlockReason()` blocks nobody once fewer than six players may play:** the lineup screen has no
  way out except abandoning the match.

### Who serves first (v4.36)

A coin toss decides it before set 1 and again before the deciding set (FIVB 7.1), so the app asks, in
`#firstServeModal`; the sets between alternate by themselves (see Set break flow). `askFirstServe()` runs at the
end of `showScoreboard()`: **show the scoreboard only through `showScoreboard()`, never `showScreen('scoreboard')`,**
or the question is skipped.

- **Whether it is due is read from `state.log`, with no flag of its own:** set 1 or the decider, no point yet, and
  nothing logged for the set but its lineup. So undo and a reload need no extra code.
- The answer is a `first` entry with no undo step, like a lineup. Until the first point, the serve button changes it
  with one tap.

### Correcting a starting lineup (v4.36)

`openLineupFix()` (from `#subFixLineup` in the substitution dialog) opens `#rotationSetup` with `_fixingLineup`
set; that screen's two buttons then save or cancel. `saveLineupFix()` renames players in place, for the running
set only: its `lineup`, `sub` and `lib` log entries, and `state` plus every undo step of the set.

- **It is a rename, not an action:** no undo step and no log entry of its own. This is the one place that edits
  existing log entries, which is safe only because every undo step is renamed with them.
- **A new per-team snapshot field that holds jersey numbers must be renamed there too.** The test compares a
  corrected match with one entered right at every undo step, so it catches a field its script uses.
- **It refuses to put in, or move, a player who already came on or went off in the set** (`lineupFixProblem()`): the
  record would then say two different things, and choosing one would be a guess. A wrong starter who was replaced
  since can be corrected. Cards stay with the number they were given to.
- **`_fixingLineup` is never saved,** so a reload returns to the scoreboard with nothing changed.

### Ending a match early (v4.37)

`endEarly(how, side, why)` ends the match from the scoreboard or the lineup screen; `earlySets()` works out the sets.
`side` is the team at fault. `incomplete` (FIVB 6.4.3): it keeps its points and sets, the opponent gets what it still
needs. `default` (6.4.1, 6.4.2): it loses every set to zero. `abandoned`: no winner.

- **A match can have no winner, and a set can have `winner: null`.** Ask `matchWinner()` (0 = nobody), never
  `team1Sets > team2Sets`: an abandoned match has a leader too.
- **A set's score can be higher than its last point,** and a set given without play has `points: []`. Read what was
  played from `points`, the result from the scores.
- **How it ended is read from the log (`earlyEnd()`), with no flag of its own,** so undo and a reload are right.
- **Its undo step holds `setHistory` and `currentSetPoints` whole,** the one exception to "stored as lengths": a default
  replaces sets that were played. `currentSet` stays as it is, or undo would switch the sides.
- **On the sheet a default keeps two truths:** the grid shows what was played, the results 0:25.

### Match sheet (v4.35)

`matchRecord()` turns a finished match into plain data keyed by `'A'`/`'B'`; `buildSheet(record)` works out
what a scorer would have written; `renderSheet(record)` lays it out. Match History stores the record, so
**everything after `matchRecord()` reads the record only, never `state`** — `eventText()` takes a `name`
function for that reason.

- **The rules are the scorer's manual's.** Column I–VI is the player who started in position 1–6; `turn[team]`
  counts rotations, so a team's box is column `turn % 6`, round `floor(turn / 6)`. The receiving team's first
  box holds an X. A box gets the score when its team loses the serve, and the last one is circled. The
  expected sheet in `tests/core.test.mjs` was worked out by hand; change that test only with the manual open.
- **The deciding set has three sections:** the team on the left at the court change is written again after it,
  with its earlier line-up, substitutions and timeouts copied across. A serve that goes on through the change
  is not ticked a second time.
- **Service boxes need every point of the set.** If the log has fewer points than the score (a match begun
  before v4.33), they stay blank rather than guess.
- **Only the newest `HISTORY_RECORDS` (20) entries keep a `record`** (15,000–25,000 characters each).
  `writeHistory()` drops the oldest records first when storage is full; every history write goes through it.
- **`format: 1` in the record** is the export's version. Bump it if the shape changes, and keep reading 1.
- **`.ms` is paper:** fixed 1077 px (A4 sideways less 6 mm margins), black on white, raw colours on purpose.
  Marks are borders and SVG, because browsers leave backgrounds out of prints. Printing works by hiding
  everything else with `body:has(#sheetModal:not(.hidden))`; check a print with a PDF, not on screen.
- **`@page` sits in `renderSheet()`'s HTML, never in `styles.css`,** where it turned every page of the site
  sideways, guides included. `closeSheet()` empties `#sheetPage` to take it away again.
- **One page is a promise.** `drawSheet()` shrinks a tall sheet with `zoom`, so it must run while the dialog is
  visible. `.sheet-page` keeps the full width in print, or Safari scales the smaller sheet back up.
- **iPhones and iPads set the limits, and "one page" does not prove the sheet is whole.** They ignore `@page`,
  start with the paper upright and cut off whatever is wider than about 960 px, without a word. Hence the 0.88
  cap in `drawSheet()`. Print CSS cannot do it: `(orientation: portrait)` does not follow the paper picked
  there. After a layout change, check the **right edge** in the iOS Simulator's print preview, both ways up.
- **It must never pass for certified paperwork:** no FIVB name or logo, and the footer says so. Keep the FAQ
  answer's "No".

### Rotation array layout

The rotation is a flat 6-element array: index 0–5 = court positions 1–6. The server is position 1
(index 0, back-right). `rotateTeam()` moves element 0 to the end — clockwise per FIVB, so the
position-2 player (front-right, index 1) becomes the new server. `updateRotationDisplay()` maps DOM
node order (front row 4-3-2, back row 5-6-1, left to right) to array indices with a separate
`positionMap = [3, 2, 1, 4, 5, 0]`.

### Team color identity

Teams hold a permanent colour identity, 'A' or 'B', whose colours live in `--team1-color` /
`--team2-color` (setup pickers, persisted in `vb-team-colors`). `state.team1OriginalId` /
`team2OriginalId` record which identity each side holds across swaps; `updateTeamColors()` and
`updateRotationSetupColors()` apply colours by `originalId`, never by side. `updateTeamColors()`
also writes side-mapped `--side1-rgb/--side2-rgb/--side1-ink/--side2-ink` on `:root` (`inkFor()`: dark
navy above luminance 0.62 in the original look, white wherever it reaches 3:1 in the new one), consumed via `.team.team1/.team.team2 { --side-rgb; --side-ink }`.

### Side-swap vs. team-swap

There are two separate swap operations:

- `switchSides()` — called by `checkSetWin()` between sets, after it has reset the current score
  and timeouts; swaps names, **set counts**, players, captains, liberos, `OriginalId`s and
  `lastStartingRotation1 ↔ lastStartingRotation2`, and remaps `setHistory`. Undoing the
  set-winning point reverses it (v4.30)
- `swapTeams()` — triggered by the swap button during play **and** by confirming the deciding-set
  side switch (`closeDeciderSwitchModal()`); swaps everything including current scores, timeouts,
  rotations, and serving (and `lastStartingRotation1 ↔ lastStartingRotation2`);
  remaps all `pointHistory` snapshots so undo remains valid across the swap

### Set break flow

When a non-final set ends, `checkSetWin()` resets the per-set fields and **blanks both rotations, so a
reload during the break goes to rotation setup** (`migrate()` does the same for a v4.32 break save). It sets `serving = firstServer` — the same side
*number*, which `switchSides()` then hands to the other team (FIVB 12.1.2 alternation) — calls
`switchSides()`, then `showSetBreakModal()` with the incremented set number. On close, `closeSetBreakModal()` calls
`showNewSetRotationSetup()` when `state.hasRotation` is **true** (rotation tracking is on for the
whole match, so starting rotations are re-entered every set), else returns to the scoreboard.
`confirmReturnToSetup()` clears the interval and hides `#setBreakModal` directly, bypassing
`closeSetBreakModal()` so it cannot trigger `showNewSetRotationSetup()`.

### "Use previous rotation" feature

`state.lastStartingRotation1`/`2` hold each team's last confirmed starting rotation (flat 6-element
arrays), written in `confirmRotationSetup()` and nulled in `resetMatchState()`; `beginMatch()`
saves and restores both around its `resetMatchState()` call. `updatePrevRotationButtons()` hides
each `.use-prev-rotation[data-team="1/2"]` button while its field is null (set 1).

### PWA / offline

`sw.js` caches under `vbref-${VERSION}` (`VERSION` carries its own `v`: `vbref-v4.2.9`). **Bump
`VERSION` to invalidate every client on the next deploy.** `APP_SHELL` is the install-time precache
— **add any new file the app shell loads (CSS, JS, fonts, images), or it is missing offline.**
Deliberately excluded: `icons/social-card.png` (crawler-only) and `guides/*.html` (online-only; a
guide visited online is cached on navigation, an unvisited one falls back offline to unstyled
`index.html` — accepted). The precache uses `cache: 'no-cache'`: Pages sends `max-age=600`, and without
it a visit just before a release stored the OLD `app.js` under the new version for good (v4.33).
Navigations are network-first, but a saved copy wins after 3 s (weak Wi-Fi hangs instead of failing);
other same-origin assets are cache-first;
cross-origin requests (Analytics) are not intercepted and fail silently offline (acceptable).

### The two looks (v5.0)

`court.css` loads after `styles.css` and restyles everything; the switch turns that one file on or off through the
`media` attribute of `#courtCss` (`'screen'` or `'not all'`). Same HTML, same `app.js`. **Check every visible change
in both looks** (Settings > Original look).

- **`classicOn()` is the only rule:** the setting, or a live match without `state.courtUi` (begun before v5.0).
  `applyUi()` applies it. The first-paint script in `index.html` in `privacy.html` and in every `guides/` page is the same rule written again,
  so the page does not flash: change all of them together; `tests/look.test.mjs` compares them.
- **Selectors in `court.css` repeat those in `styles.css` on purpose:** equal weight, later file wins. It also beats
  every `@media` rule in `styles.css`, so anything restyled there needs its own responsive values there.
- **`!important` only** where `app.js` writes a colour inline or `styles.css` already uses it. Never on motion: the
  reduced-motion block in `styles.css` must keep winning.
- **`.court-only` marks elements for the new look alone.** `index.html` hides them inline and `court.css` lifts it.
  Guides lack that inline rule, so never use the class there. In `app.js`, wrap such markup in `courtOnly()`, which
  returns nothing on a cached page from before v5.0. It is a `const`: never call it while the file loads.
- **A team colour is a fill or a swatch, never text.** `inkFor()` promises only 3:1 on it in the new look, so words
  there are bold and at least 19px.
- **The court is `display: contents`:** `.team` and `.vs-container` have no box; `.team::before` paints a team's
  half, and everything sits in the grid of `.current-set`. Put no child elements in `.btn-score`.
- **Some breakpoints are in `em`,** where columns would collide with the browser's text enlarged. Test those with the
  browser's own text size (`--blink-settings=defaultFontSize=32`): a `font-size` on `html` does not move them.
- **Names over 40 characters get `.long-name`,** smaller on small phones: otherwise they push the +1 buttons off the screen.
- **On phones the court is pinned and the panel below slides over it.** It needs `--court-h` (a `ResizeObserver` in
  `init()`), and `overflow: visible` on `body`, or `position: sticky` stops working.
- **`walkTiles()` is the rotation.** `walkStep()` wants five of six places to match a one-place shift, not six: the
  libero often comes off on the same side-out. The homepage demo uses `walkTiles()` too.
- **Archivo is not preloaded, on purpose:** it delayed the first screen by 0.17 s (devtools throttling). The `Narrow`
  font face stands in for it, so the headline breaks the same way before it arrives.
- **The match sheet never changes with the look:** no `.ms` layout rules in `court.css`, and `media="screen"` keeps
  it out of every print. It is drawn inside `.modal-content`, so a rule there for `p` or another plain tag must exclude
  `.ms *`: `drawSheet()` measures the sheet on screen, and a taller one prints smaller.
- **The one-time notice waits for a free toast** (`applyUi()`): another message may be the only warning that a match was
  not kept.
- **To put everyone back on the original,** make `classicOn()` and every first-paint script (`index.html`, `privacy.html` and each `guides/` page) answer "original"
  and bump `sw.js`. Changing the default does not work: `saveSettings()` stores every key.

### Design tokens (v4.10)

`styles.css` opens (after the `@font-face` rules) with a design-token `:root` block (spacing
`--sp-*`, radii `--r-*`, surfaces `--surface-1/2/3`, strokes `--stroke-1/2/3`, ink opacities
`--ink-*`, gold/navy palette, motion `--dur-*/--ease-*`). Use tokens — never raw rgba values — for
new surfaces/strokes/spacing. **The final `@media (prefers-reduced-motion: reduce)` block must
remain the LAST rule in `styles.css`** (earlier reduced-motion blocks may sit anywhere).

### Substitution rules and the per-set cap (v4.21)

FIVB 15.6.1/15.6.2 (2025–2028 numbering) lock a starter and their substitute into a pair for the set. This is enforced by **player identity, never court position** — `rotateTeam()` remaps position keys on every side-out, and `makeSubstitution()` deletes its `subs[]` entry when a starter returns, so neither can carry set-long history.

`state.team1SubPairs` / `team2SubPairs` are arrays of `{ starter, sub, returned }` keyed by jersey number. One structure, two readers: `substitutionBlockReason()` enforces the pair lock, `subEntriesUsed()` counts the cap. Counting is **entries onto court, not pairs** (FIVB 15.1), so a starter going off and back consumes two: `pairs.length + pairs.filter(p => p.returned).length`.

Enforcement is defence-in-depth: `showSubModal()` disables the illegal chip and states why (in `title` *and* on screen in `#subRuleNote`), and `makeSubstitution()` guards independently.

**Maintenance traps:**

- These are mutable persisted fields, so they must appear in `pushSnapshot()` and in the `swapTeams()` remap (live *and* snapshot). They are team-specific, so unlike `techTimeoutsFired` they **cannot** be omitted from the swap. The snapshot push must **deep-copy**, because `recordSubstitution()` sets `returned` in place.
- Cleared at the set transition in `checkSetWin()` and in `resetMatchState()`. Deliberately **not** swapped by `switchSides()` — that runs only at the set boundary, after the reset, so there is nothing left to swap.
- **A libero may cover a substitute.** Their `subs[]` entry keeps the one below it in `under`;
  `endReplacement()` restores it, so the court badge still shows who the substitute replaced.
- **The libero is outside this system entirely.** FIVB 19 replacements are not substitutions: they create no pair and never consume the cap. Two helpers keep it that way — `isLiberoReturn()` (the libero going back off arrives at `makeSubstitution()` with `isLibero === false`, via the "Return original player" chip) and `liberoSlotBlockReason()` (a bench player may not be substituted straight into a libero-covered slot; the libero comes off first). Without the latter, `recordSubstitution()` reads the slot's occupant as the "starter" and files a pair naming the *libero*, locking the covered player out of the set.
- `substitutionsPerSet` is a **match rule**: `null` = unlimited, `0` = a literal "none permitted". Never `Infinity` — `JSON.stringify(Infinity)` is `null`, so it cannot round-trip. Read it only through `getRules()`; `NULLABLE_SETTINGS` exists because `onSettingChange()`'s `parseInt('')` → `NaN` would otherwise revert an intentionally cleared field.

### Keyboard access to the court (v4.33)

Court tiles, undo, swap and serve are `role="button" tabindex="0"` elements in the markup; one
document-level `keydown` listener in `init()` gives them Enter and Space. Player chips and substitute
choices are real `<button>`s built in JS. A blocked substitute is `aria-disabled`, never `disabled`, so
its reason stays reachable. **Markup new in a release runs with the previous `app.js` for one load**
(network-first page, cache-first script): ship a new control `hidden` and reveal it where it is bound,
as `#undoSetPoint`, `#undoMatchPoint`, `#cardsBtn`, `#eventLog`, `#subExceptional` and `#endEarly` do.

### Modal focus trap and dialog a11y (v4.24)

(`stashModalInvoker()` skips `.app-notice` so focus never returns to the v4.31 toast. The toast is
not a modal; it is not in the count.)

All fourteen modals share one focus-trap mechanism in `app.js`. It is driven by a **`MutationObserver` on
each modal's `class` attribute** — `observeModalVisibility()`, registered in `init()` — **not** by
setup/teardown calls inside their open/close functions.

**Why the observer, and why it must stay one:** `confirmReturnToSetup()` force-hides `#setBreakModal`
and `#deciderSwitchModal` with `classList.add('hidden')` directly, deliberately bypassing their close
functions (calling `closeDeciderSwitchModal()` there would fire `swapTeams()`). Teardown wired into
close functions leaks on exactly those paths. Observing the class attribute catches every hide path.

The observer compares the **net transition across the mutation batch** (`mutations[0].oldValue` vs the
live `classList`), so a redundant re-hide of an already-hidden modal cannot fire a phantom close.

**Android's Back button uses the same table (v5.02):** `onModalOpen()` makes a `CloseWatcher` that calls the dialog's
Escape function, and `onModalClose()` destroys it. The `preventDefault()` on Escape in `handleModalKeydown()` is what stops
the browser from closing a second dialog with the same press.

**The Escape table (`MODAL_ESCAPE_CLOSERS`) has three deliberate omissions. Do not "complete" it:**

- **`#deciderSwitchModal`** — its only close function sets `state.deciderSideSwitched = true` and calls
  `swapTeams()`. It is a confirm-only acknowledgement with no cancel path, so Escape would let a stray
  keypress silently perform the court switch.
- **`#firstServeModal`** — closing it without an answer would record a guess as the first serve.
- **`#setBreakModal`** — `closeSetBreakModal()` branches into `showNewSetRotationSetup()`, a full screen
  transition. Escape as screen navigation is a behaviour change, not an a11y fix, and this modal opens
  automatically on the set-winning point, not from any action aimed at opening it.

Escape entries always map to the **cancel** function, never a confirm, and always route through the
existing close function rather than the `hidden` class — `#timeoutModal`/`#setBreakModal` own live
intervals and a repeating vibration that their close functions clear; flipping `hidden` directly
leaves them running.

**Maintenance traps:**

- **`getModalFocusables()` must keep its explicit `el.tabIndex >= 0` filter.** The
  `[tabindex]:not([tabindex="-1"])` clause in `MODAL_FOCUSABLE_SELECTOR` does **not** exclude
  negative-tabindex elements on its own, because the earlier type clauses match them independently.
  `#feedbackBotcheck` is a spam honeypot (`<input type="checkbox" tabindex="-1">` at `left:-9999px`
  with real 13×13 layout), so neither the selector nor the `getClientRects()` filter drops it. A
  focusable honeypot sends focus off-screen and, once typed into, makes `submitFeedback()` discard
  genuine feedback as spam behind a fake success.
- **The focusable list is recomputed on every Tab press, never cached** — `#submitFeedback` toggles
  `disabled` while its modal is open (online/offline events, and mid-submit).
- **Keep `checked` on the first `feedbackCategory` radio.** The group collapses to one tab stop via
  `group.find(o => o.checked) || group[0]`; with nothing checked, Shift+Tab focuses the last radio
  while the stop list holds the first, and the next Tab yanks focus back to the top of the modal.
- `role="dialog"` / `aria-modal="true"` / `aria-labelledby` live on **`.modal-content`** (the element
  that takes focus), not the `.modal` backdrop. The four backdrop-dismiss handlers compare
  `e.target === <wrapper>`, so the wrapper must keep its identity — do not move those attributes back.
- In `index.html`, a grep for `role="dialog"` and for `aria-modal` must each return exactly **14**
  (the guides contain none; an unscoped repo grep also matches this file).

### In-app changelog (v4.22)

`#changelogModal` renders `CHANGELOG_ENTRIES`, an array in `app.js`. It deliberately does **not** `fetch('./CHANGELOG.md')` — that file is developer-toned, and fetching it would need adding to `APP_SHELL` in `sw.js` to survive offline.

`CHANGELOG_ENTRIES` does not read `CHANGELOG.md`, so a new entry is item 4 of the Release checklist
— skip it and the panel *and* the homepage What's-new band (`renderHomeWhatsNew()`, newest three)
go stale.

The button (`#changelogBtn`) is shown only on `#home` and `#setup`, via `updateAppBarForScreen(name)`
called from `trackScreen()` — the one function that already fires at every screen entry point. It
runs ahead of all analytics code there (the `ANALYTICS_DISABLED` local-dev check and the
`typeof window.gtag` guard), so neither local dev nor an ad blocker can strand the button; only the
`_currentScreen` dedupe returns earlier.

### Asking before Analytics (v5.02)

Google's script is loaded by `usage.js` alone, after a yes. The inline `gtag` lines on each page only queue in memory,
so `track()` may be called at any time.

- **`vb-usage` is `'yes'`, `'no'` or absent** (not asked yet). Any `<input type="checkbox" data-usage>` is a switch for it.
- **Never put the `googletagmanager.com` tag back on a page:** a test fails if one has it. A new page copies the
  `usage.js` line and the inline lines from a guide.
- **The bar shows on `#home`, `#setup`, the guides and `privacy.html`, never during a match** (CSS on `body[data-screen]`).
  `--usage-h` holds its height; anything fixed or sticky at the bottom of those screens has to add it.
- **No turning into yes cuts the queue** to `js`, `config` and the last `set`. The `set` must stay: without it Google
  reads `document.title`, which `printSheet()` fills with the team names.
- **`allow_google_signals: false` in every `config` line** beats the Analytics account, where signals are on.
- **`privacy.html` says what is sent.** A new `track()` event or parameter, or a new outside service, changes that page too,
  and its "Last changed" date.

### Screen tracking / virtual page views (v4.21)

The app is an SPA, so GA4 would otherwise record one `page_view` per session and pool all engagement time onto it. `trackScreen(name)` sends a virtual `page_view` (and a `gtag('set', ...)` so GA4's automatic engagement measurement follows the screen) whenever one of the five screens becomes visible. `trackVisibleScreen()` is the catch-all at the tail of `init()`.

**Two invariants this depends on. Breaking either silently corrupts the analytics:**

1. **Exactly one of the five screens may be visible at a time.** `trackVisibleScreen()` reports the *first* visible screen in `SCREEN_IDS` order, so two visible screens produce a wrong or phantom pageview. This is not merely an analytics concern: whichever screen is the markup default renders stacked above the real screen whenever a path forgets to hide it (it shipped twice — CHANGELOG v4.25). **Since the homepage landed, `#home` is the markup default and `#setup` carries `hidden`** — see the homepage section for the consequences of that flip. **`showScreen()` now enforces this structurally** — see the screen-router section below. **One legitimate exception:** while `#setBreakModal` is open, `showSetBreakModal()` has hidden `#scoreboard` as a modal backdrop and **zero** screens are visible. An assertion of "exactly one visible screen" is therefore false during a set break — assert it on screen *entry*, not at arbitrary moments.
2. **Any new site that shows one of the five screens must call `showScreen(name)`** — never `classList.remove('hidden')` on a screen directly. `showScreen()` hides every other screen *and* calls `trackScreen()` itself, so the DOM and the analytics cannot drift apart, and this is no longer a convention each site has to remember. Corollary: do **not** add a bare `trackScreen()` tail call at a new entry point. `app.js` has exactly **two** `trackScreen()` callers — `showScreen()` and `trackVisibleScreen()` — and that count is itself the invariant.

One more reason the `sw.js` `VERSION` bump is mandatory: `index.html` is network-first and `app.js`
cache-first, so a new `index.html` (with `send_page_view: false`) against a stale cached `app.js`
records **zero** pageviews indefinitely.

### The screen router: `showScreen()`

`showScreen(name)` is the only sanctioned way to change screens. It hides every id in
`SCREEN_IDS` except `name`, then calls `trackScreen(name)`. It replaced ten scattered toggle
sites that each hand-listed which siblings to hide — the arrangement that produced both bugs in
invariant 1 above.

**Maintenance traps:**

- **It also scrolls a new screen to its top (v4.36),** so no caller does. It leaves the first load alone (the
  browser restores the place on reload and Back) and the same screen shown again, as every undo does.
- **Modals are out of scope.** They overlay screens and the v4.24 `MutationObserver` system owns
  them. Do not route modal visibility through `showScreen()`.
- **`#rotation1` / `#rotation2` are not screens.** They are `.rotation-grid` panels *inside*
  `#scoreboard`, toggled by `showScoreboard()` after its `showScreen()` call; `showScreen()` must
  never touch them.
- **One deliberate omission. Do not "complete" it.** `showSetBreakModal()` hides `#scoreboard` as
  a modal backdrop without showing any screen — there is no target screen to pass, and zero
  visible screens is the correct state for a set break (see invariant 1's exception). Its
  partner `closeSetBreakModal()` *does* route through `showScreen()` — via `showScoreboard()` without
  rotation tracking, `'rotationSetup'` (via `showNewSetRotationSetup()`) with it.
- **Keep the `if (el)` null guard inside `showScreen()`.** Every current `SCREEN_IDS` entry does
  exist in `index.html`, so the guard is unreachable today — it is there so `SCREEN_IDS` *may*
  name a screen a given page lacks, and it mirrors the same guard in `trackVisibleScreen()`.
  Removing it as dead code would break the first caller that relies on that.
- **`trackVisibleScreen()` at the tail of `init()` is now a pure safety net, not load-bearing.**
  It stopped covering a unique path when the homepage landed: `routeInitialScreen()` calls
  `showScreen()` on **both** of its branches, so every entry path already reports for itself.
  Keep it anyway — nothing structurally stops a future path from un-hiding a screen directly,
  and the `trackScreen` dedupe makes the redundant call free.
- **`restoreSavedMatch()`'s `matchOver` branch calls `showScreen('matchResult')` immediately
  before `endMatch({ fromRestore: true })`, which calls it again.** It predates the homepage, when
  a throw in `endMatch()`'s two `state.setHistory.reduce(...)` calls (`loadState()` does no field
  validation) left `#setup` stacked on screen. Since v4.25 `#setup` is `hidden` in the markup and
  `routeInitialScreen()`'s catch recovers, so it is defence-in-depth; the second call dedupes on
  `_currentScreen`, so one page_view fires. **Do not "tidy" it by hoisting `showScreen()` to the
  top of `endMatch()`:** on the live path that moves the page_view ahead of
  `track('match_complete')` and re-attributes the app's most valuable conversion event from the
  scoreboard URL to the result URL. This is the only path that routes a screen twice.
- **`showScreen()` fires the page_view *before* the screen's DOM is populated**, where the old
  hand-placed tail calls fired after (most visibly in `endMatch()`, now ahead of
  `renderFinalScore()`). Harmless — `trackScreen()` reads nothing from the DOM or `state`, and
  `updateAppBarForScreen()` only toggles `#changelogBtn`'s `display` — but don't "restore" the
  old ordering by re-adding a tail call.

### The homepage (`#home`)

A fifth screen at the canonical URL, shown whenever **no match is in progress**. A restorable
match always wins and routes to its own screen exactly as before.

- **The gate is `restoreSavedMatch()`'s return value and nothing else.** `routeInitialScreen()`
  is the authority: `if (!restored) showScreen('home')`. There is deliberately **no**
  "has used this app before" flag and **no** standalone/installed special case (owner decision,
  31-Aug-2026). Do not add a `vb-returning` key — the only question is whether a match is
  restorable.
- **`matchOver` counts as restorable**, so reloading on the result screen shows the result, not
  the homepage.
- **`?start=setup` lands on `#setup`** (v5.02), for the Android app's start address only. The head gate and
  `routeInitialScreen()` both read it: change them together.
- **`#home` is a `<body>` child, NOT inside `.container`.** `.container` caps at 800px and
  carries the app-bar top padding — both wrong for a full-width homepage. `showScreen()` stamps
  `document.body.dataset.screen`, and CSS collapses `.container` (and un-fixes `.credits`) on
  home. That body attribute is the sanctioned hook for any screen-scoped CSS.
- **`#setup` now carries `hidden` in the markup and `#home` does not.** `#home` is the
  default-visible screen, so a crawler or a JS-less load gets real prose instead of a dead form.

**Maintenance traps:**

- **The one sanctioned exception to "never toggle a screen directly".** The stale-cache safety
  net at the bottom of `index.html` toggles `#home`/`#setup` classes by hand. It has to: it runs
  precisely when `showScreen()` does **not** exist. `index.html` is served network-first while
  `app.js` is cache-first, so a returning client can run this HTML against a pre-homepage
  `app.js` — for one load after a deploy, or forever until `sw.js`'s `VERSION` is bumped — which
  cannot hide the homepage (the failure modes are in the comment above the net). Its three
  branches are deliberate —
  `showScreen` present → return (this page's app.js owns routing); `startMatch` present but
  `showScreen` absent → old-but-working app.js, fall back to the pre-homepage layout; neither →
  `app.js` is dead, so leave the homepage's static prose up rather than a form that cannot work.
  **It also drops `data-entry` on both fallback branches** (everything past the `showScreen`
  early return), because in the last branch nothing else will, and `#setup` is `hidden` in the
  markup — the combination is a blank page. **Known gap:** if `app.js` loads but `init()` throws
  before `routeInitialScreen()`, `showScreen` exists (hoisted), so the net returns early and
  nothing clears `data-entry` — a user with saved state gets a blank page.
- **Watch item: `#setup`'s `tabindex="-1"` makes it match `MODAL_INVOKER_SELECTOR`**, which
  includes a bare `[tabindex]`. `stashModalInvoker()` uses `closest()`, so a pointerdown on the
  setup panel's own background could in principle stash the *panel* as the modal invoker and
  return focus there on close. Not reachable today — every modal opener on that screen is a
  `<button>` (the app-bar buttons, plus `#openSettingsFromSetup` inside the panel), which
  `closest()` matches first — but if you add a modal trigger
  inside `#setup` that is not itself focusable, check this.
- **The two-part entry gate.** A synchronous `<head>` script sets `data-entry="app"` on `<html>`
  when `vb-match-state` exists (**and for a `#share=` landing**, which routes to `#setup`, not
  `#home`; `routeInitialScreen()`'s removal covers both), and CSS hides `#home` so a restore cannot flash it.
  `routeInitialScreen()` then **removes that attribute** once `showScreen()` has set the `hidden`
  class. Deleting the removal permanently hides the homepage from anyone holding a stale,
  unrestorable `vb-match-state` — presence in storage is not the same as restorable.
  **Three parts of that function are load-bearing; do not simplify any of them:** the removal
  sits in a `finally` so it survives a throw in `showScreen()`; the `restoreSavedMatch()` call
  sits in a `try` because `loadState()` does no field validation, so a corrupt save throws
  mid-restore and — with `#setup` now `hidden` in the markup — used to paint *nothing at all*;
  and the `catch` calls `resetMatchState()` so the poisoned key cannot reproduce the failure on
  every subsequent reload. None of it can help when `app.js` never executes, which is why the
  stale-cache net above drops the attribute unconditionally.
- **`.reveal` is double-gated: `html[data-js]` AND `prefers-reduced-motion: no-preference`.**
  Scroll reveals start at `opacity: 0`, so an ungated failure renders the homepage's prose
  invisible — destroying the whole reason for putting prose at the canonical URL. Without the
  motion gate, a reduced-motion user would depend on an observer that never runs for them.
  **`data-js` is set inside `initHomeReveals()`, immediately before the observer is created —
  NOT in the `<head>` script**, which runs even when `app.js` throws and would then leave every
  `.reveal` (six feature cards, three steps, the result-screen figure) at `opacity: 0` with no
  observer to reveal them. `initHomeReveals()` also reveals anything already in view
  synchronously, so arming the gate cannot flash above-the-fold content.
- **The hero H1 is the page's only `<h1>`.** `.app-brand` in the app bar was demoted to a
  `<div role="img" aria-label="SpikeSheet">` — it keeps `role="img"` because the wordmark span is
  `display: none` at ≤360px and the mark is `aria-hidden`, so without it the brand has no
  accessible name at all. A grep for `<h1` in `index.html` must find exactly one element (each
  `guides/*.html` page has its own single `.guide-h1`).
- **`.home` needs `overflow: clip` on BOTH axes.** `.home-court` is deliberately oversized so its
  drift cannot expose an edge; with `overflow-x` alone it inflated document height.
- **`.home-demo-rail .demo-widget { max-width: none; }` keeps the original look's demo in line with the headline.** The
  widget's own `max-width: 700px; margin: 0 auto` would centre it. Up to v4.37 it ran past the right edge on wide
  screens, which read as a mistake.
- **FAQ `summary` is `display: block`, not flex.** As a flex container the question text became an
  anonymous flex item with `min-width: auto`, so it could not shrink below its longest word and
  overflowed at 320px. The chevron is positioned out of flow.
- **`.home-ghost-link` underlines with `text-decoration`, not `border-bottom`.** A border sits on
  the box, so growing the box to a 44px touch target drags the underline away from the text.
- **The iOS install banner writes `vb-install-dismissed` once it has been SEEN, not only when
  dismissed (v4.26). That is deliberate — do not "fix" it.** **"Seen" needs
  `showScreen('home')` to have actually run — NOT `initInstallBanner()` — and the banner to enter
  the viewport (next bullet).** `init()` calls `initHome()`
  *before* `routeInitialScreen()`, so when `initInstallBanner()` runs, nothing yet knows whether
  this load lands on the homepage or restores straight into a match. The iOS branch therefore only
  *arms* a one-shot (`_revealIosInstallBanner`) which `showScreen()` fires on its `home` branch,
  beside the `homeDemo` lifecycle. **Do not collapse that back into `initInstallBanner()`.** The
  write is permanent and nothing ever clears it, and `matchOver` counts as restorable — so an iOS
  referee who finished a match reloads onto `#matchResult` indefinitely, and firing at init time
  would burn their one-time instruction without ever showing it to them.
- **That one-shot is itself two stages, and both are needed.** It reveals the banner, then writes
  the key only when an `IntersectionObserver` says the banner actually entered the viewport (with
  no IO support it writes on reveal). `#homeInstall` sits near the bottom of `#home` — below the
  hero, features, how-it-works, the showcase, What's-new and the FAQ; only the guides band and the
  final CTA follow it, and the guides band was put below it **on purpose** so it does not push the
  banner deeper — so a first-time visitor who taps "Start scoring" in the hero never reaches it.
  **The reveal must come first**: while the banner carries `hidden` it is `display: none
  !important`, has no layout box, and the observer would never fire. This observer is deliberately
  **not** gated on `prefers-reduced-motion` — it records an impression, it animates nothing.
  Write-on-seen exists because an already-installed iOS user in a Safari tab is invisible to the
  standalone guard (no web API exposes "is installed"; Safari lacks `getInstalledRelatedApps()`),
  so without it they are re-offered the share-sheet instruction forever. **Chromium's branch
  deliberately does NOT do this** — `beforeinstallprompt` only fires when the app genuinely
  qualifies, so that offer is real and repeatable.

### The hero demo widget (`homeDemo`)

A scripted, self-playing replay of a deciding set's last rallies, inlined in `app.js` as an IIFE
exposing one global: `window.homeDemo = { init, start, pause }`.

- **Inlined deliberately.** A separate `home-demo.js`/`.css` would need `APP_SHELL` entries in
  `sw.js` or it would 404 offline, and this repo keeps all app logic in `app.js`.
- **`#homeDemoRoot` reserves the widget's height (v4.28):** `min-height: 353px`, `372px` at
  `min-width: 419px`, with `.demo-controls` pinned to 44px so reduced motion does not collapse it.
  The numbers are measured and the 419px breakpoint is derived (arithmetic in the comment above
  the rule). Anything that changes the widget's height — team names in `SCRIPT`, `.demo-panel`
  padding, `--sp-3`/`--sp-4`, the border, the `@container (max-width: 360px)` query — means
  re-measuring over HTTP and re-checking CLS with `--throttling-method=devtools`. That is the original look;
  in the new one `#homeDemoRoot` fills what is left of the first screen instead.
- **Isolation is the contract, and a reviewer greps for breaches.** It never reads or writes
  `state`, never calls `addPoint`/`updateDisplay`/`saveState`/`trackScreen`/`track`, never touches
  storage, and **every class it creates or queries is `demo-` prefixed** (plus `court-only`) so app restyles and demo
  restyles cannot collide in either direction. It renders only inside the root passed to `init()`.
- **`showScreen()` owns its lifecycle:** lazily `init()`-ed the first time `#home` is shown
  (`init()` is idempotent, so a user who never sees home never builds its DOM) and `pause()`-d on
  the way to any other screen, so its timers never tick behind the scoreboard.
- **The demo owns its team colours; it must NOT read `--team1-color`/`--team2-color`.** Those are
  the *visitor's* colours — `applyTeamColors()` writes them to `:root` and persists them under
  `vb-team-colors` — so consuming them made the homepage hero change colour depending on what
  colours the visitor last picked for their own teams, and made the "isolated" demo depend on app
  state. It now declares `--demo-t1`/`--demo-t2` (+ `-rgb`) on `.demo-widget` itself, which also
  stops them leaking outward. **These two colour definitions (hex plus its matching `-rgb`
  triple) are the one sanctioned exception to the tokens-only rule** — a token has to be defined
  somewhere, exactly as `:root` defines `--team1-color`.
- **The teams are a Haikyuu!! homage** (owner's call; colour rationale in the CSS comment). Real
  club names are long, so `.demo-teamname` reserves `min-height: 2.2em` — without it a name that
  wraps on one side only would knock that side's score off the shared baseline.
- **Edit the replay via the `SCRIPT` array**, not the interpreter. Each beat carries exactly one of
  `point` / `serve` / `timeout` / `rotate` / `label` / `hold`, with an optional `ms` override.
- Auto-pauses offscreen (`IntersectionObserver`) and on `visibilitychange`, tracking user intent
  separately so an automatic resume never overrides an explicit pause. Under
  `prefers-reduced-motion` it creates **no timers** and renders the final frame statically, and
  the play/pause control is **hidden** — with no motion there is nothing for it to pause (a
  "Replay" button there was provably inert). WCAG 2.2.2 only asks for a control when something
  is moving.
- **`el.hidden` only works here because of the `[hidden] { display: none !important }` rule near
  the top of `styles.css`.** The UA stylesheet's own `[hidden]` rule loses to any author rule
  that sets `display`, so `els.toggle.hidden = reducedMotion` against `.demo-toggle`'s
  `display: inline-flex` was a silent no-op. There are exactly **two** `el.hidden` assignments in
  `app.js` — the demo toggle, and `btn.hidden = true` in the install banner's iOS branch — and
  **both** only work because of that reset (`.btn` declares `display: inline-flex`, so it would
  have lost too). Everything else hides via the `.hidden` class (`display: none !important`) or an
  inline `style.display` (`#changelogBtn`, `#historyBtn`, `.use-prev-rotation`) — never the
  `hidden` attribute. If you add another `el.hidden`, that reset rule is what makes it real.
- The decorative subtree is `aria-hidden="true"` with `.demo-controls` kept outside it, so
  assistive tech never announces a permanently-present "MATCH POINT" or unlabelled digit changes.

### Deciding-set side switch

`state.deciderSideSwitched` (boolean, persisted) tracks whether the mid-set side switch has fired in the current deciding set. When either team reaches `deciderSwitchPoint()` = `ceil(finalSetPoints / 2)` (8 at the default 15), `maybeTriggerDeciderSwitch()` fires `showDeciderSwitchModal()`; on confirm, `closeDeciderSwitchModal()` sets the flag then calls `swapTeams()`. **The trigger condition is duplicated in `restoreSavedMatch()`** (reload past the switch point) — change both. The flag is reset in `resetMatchState()`, in the set-transition branch of `checkSetWin()`, and in `undoLastAction()` when the undo drops both scores below the switch point — which also calls `swapTeams()` to put the teams back, so the prompt returns when the point is replayed (v4.33). It is **not** in `pointHistory` snapshots.

### Technical timeouts

`state.techTimeoutsFired` is a flat array of the thresholds that have already triggered in the current set. The thresholds are **fixed** (`TECH_TIMEOUT_THRESHOLDS = [8, 16]`); only the on/off toggle (`rules.technicalTimeouts`) is configurable. `maybeTriggerTechnicalTimeout()` runs after every point: never in the deciding set, skipping any threshold ≥ `regularSetPoints`, it checks the leading score and pushes an unfired threshold into `techTimeoutsFired` (marking it sticky) before showing the timeout modal — at most one per point. The array is reset to `[]` at `beginMatch()` and at each set transition in `checkSetWin()`.

It is snapshotted, so undoing the trigger point re-arms the threshold and replaying the point fires it once (v4.33). The FIVB 2025–2028 rulebook has no technical timeouts — they are a competition option, so never cite FIVB for them. `swapTeams()` does not swap it: the thresholds are team-neutral.

### Match state persistence

The full `state` object is serialized to localStorage under the key `vb-match-state` after every `updateDisplay()` call. On load, `routeInitialScreen()` calls `restoreSavedMatch()`, which routes back to the correct screen (scoreboard / rotation setup / match result) — or `#home` when nothing is restorable. Stored under a `_schema` version field — `STORAGE_SCHEMA` is currently **5**. Bump it when the state shape changes in a way that breaks restore. Unlike earlier versions, schema changes are handled by `migrate()` rather than by silently dropping state: the 2 → 3 migration injects v2-era rule constants (see `migrate()`) and seeds `state.techTimeoutsFired = []`; the 3 → 4 migration (v4.21) seeds `team1SubPairs`/`team2SubPairs` to `[]` and `currentSetStartedAt` to `null`, sets `rules.substitutionsPerSet = null` (a v3 match was definitionally played with no limit), **and seeds the same three fields into every snapshot already on `state.pointHistory`** — without that, undoing back past the upgrade restores `undefined`. The 4 → 5 migration (v4.33) turns each snapshot's copied lists into lengths, seeds `log = []` and sets `partial = true`. All three preserve in-flight matches. `saveState()` warns once per page load when a write fails. Only add a `return null` (discard) path for truly irrecoverable breaks. `resetMatchState()` clears the stored state so a "Return to Setup" reliably starts fresh. Timer intervals (timeout countdown, set break) live in module-level vars, not in state — they are NOT restored, so a timeout interrupted by reload simply ends.

### Result screen stats layer (v4.20)

The result screen renders a **computed stats layer** derived entirely from persisted state — `state.setHistory` (including the per-set `startedAt`/`endedAt` added in v4.21) plus `state.matchDurationSec` for the Duration card.

- `renderFinalScore(fromRestore)` builds the whole `#finalScore` innerHTML. It was extracted out of `endMatch()` in v4.20; `endMatch()` passes `fromRestore` in explicitly. **Never read `fromRestore` from a global** — the count-up animation is gated on it (animate on live finish, render final values instantly on reload-restore).
- **Pure stat functions**, returning plain values with no `state` or DOM access: `longestRun`, `biggestComeback`, `leadChanges` and `largestLead` take the `setHistory` array; `longestRunInSet` takes one set's `points` array. `longestRun` delegates to `longestRunInSet` so the chart's run marker and the "Longest Run" card share one source of truth and can never disagree on screen. Every one must tolerate legacy saves via `(s.points || [])`.
- `leadChanges` counts changes of *which team is ahead*. A tie is not a change and does not clear the incumbent leader — a naive "count sign flips" reading double-counts every deuce.
- `buildMatchStoryCards()` caps the strip at 5. Selection priority is **not** display order: the two never-hide cards (Total Rallies, Points) take guaranteed slots, remaining slots go story-first. Display order stays left-to-right as pushed.
- **Colour rule:** use `sideColors()`, which resolves the identity-mapped `--team1-color`/`--team2-color` (keyed to `originalId`) into the current side order. Never use those custom properties directly for anything ordered by side.
- **Restore path is the regression trap.** `endMatch({fromRestore:true})` runs the same render on reload, so every element must derive from persisted state only — no transient variables, no `Date.now()` in the render path. After changing anything here, verify a reload on the result screen re-renders identically and the count-up does not replay.

### Saved teams, rule presets and share links (v4.31)

Two device-local libraries (`vb-saved-teams`, `vb-rule-presets`) surfaced inline on `#setup`. Teams
are auto-saved on Start Match; presets are saved by name. Either can be shared as a one-item link in
the URL hash. A paste-import box exists because an iOS installed PWA's storage is separate from
Safari's, so a link opened in Safari cannot reach it.

**Maintenance traps:**

- **The `#share=` strip in the `<head>` gate must stay ABOVE the gtag tag, in its own `try`.** gtag
  stamps its hits with `document.location`; this is why roster data never reaches GA. Never move it
  into `app.js` alone, and never switch to a query string (SW navigation cache key, server logs).
  A link pasted into an open tab is stripped on `popstate`, which comes before `hashchange` and which gtag listens to (v5.02).
- **`takeShareFromHash()` / `_pendingShare` live at top level, outside `init()`:** the stale-
  `index.html` fallback (no `window.__vbShare`) and the `hashchange` path.
- **`handleIncomingShare()` never calls `showScreen()`, never touches `state`, never calls
  `saveState()`** — an import must not disturb a restored match. An imported preset is never
  auto-applied. Its `track()` params (and every other event's here) carry no names, jerseys,
  payloads or URLs.
- **One sanitizer per type (`sanitizeTeam`, `sanitizePreset`) serves loader, upsert and import** —
  do not add a second validation path. `sanitizeTeam` deliberately accepts exactly what
  `validateSetup()` accepts (a captain with no roster is legal), so every team that can start a
  match can be saved.
- **Undo is item-scoped:** re-upsert the removed/previous item, or delete the added key. Never a
  whole-list rewind — the toast outlives screen changes and Start Match's silent auto-save can land
  inside its 10 s window. Upserts return `prevItem` for this. `startMatch()` calls `hideNotice()`
  once validation passes.
- **Auto-save** skips a side only when its name is empty, when it has no players but the saved team of
  that name does (a score-only match must not erase a roster), or when it is "Team A"/"Team B" with no
  jerseys, captain or libero. The key is the trimmed, lowercased name (`savedKey`); a name over 60
  code points is not saved — never truncate, it is the key. The 30-team cap evicts the least
  recently used (an unchanged reuse still moves a team to the top); the 12-preset cap refuses (updating an existing preset at the cap still works).
- **The active preset is derived (`presetMatches`), not stored;** `_presetHint` only breaks ties
  between identical twins. Presets write `settings` only — `state.rules` is still snapshotted solely
  in `beginMatch()`.
- **Share payload is `{v:1,t,d}` as base64url over UTF-8 bytes** (`TextEncoder`; plain `btoa`
  throws on a character like ⚡). If the shape changes, bump `v` and keep a v1 decode branch — old
  links live in chat histories.
- **`#appNotice` is a visual toast toggled by `.is-on` at `--z-modal + 1`;** announcements go
  through the always-rendered visually hidden `#appLive` via `announce()`, because a live region
  that enters the accessibility tree together with its text (visibility/display toggled in the same
  task) is often not announced — never put `role="status"` back on an element that is shown and
  filled in the same task. `.saved-name` wraps with `overflow-wrap: anywhere` (v4.26 rule).
- **Off `#setup`/`#home` the toast sits at the bottom** (`body:not([data-screen=…])` rule), because at
  the top it covered `#undoPoint`. Two exceptions (v4.33, when undo began using it mid-rally): while a
  modal is open it stays at the top, since phone modals are bottom sheets and it hid their buttons;
  and on a sideways phone it sits in the app bar between the logo and the buttons (fixed insets,
  sized for three buttons), since the bottom strip there is the +1 Point buttons. All of that is the original look: `court.css` keeps the
  toast at the top everywhere, clear of the +1 buttons. When focus leaves the toast, `noticeFocusFallback()` hands it to an open modal's `.modal-content` first
  — the toast floats above modals, so focus left on `<body>` would escape the dialog's trap.
- The homepage FAQ answer "Where does my match data go?" and its JSON-LD mention saved teams and
  share links — keep them verbatim-equal.

### Team names wrap, they do not truncate (v4.26)

Three surfaces display a team name in a box that does **not** grow with viewport width, and all
three used to clip it with `white-space: nowrap` + `text-overflow: ellipsis`. They now wrap:
`.ft-name` (the full-time scoreline), `.box-score td.box-score-name`, and `.history-team-name`.
`.story-card-detail` has wrapped rather than truncated since v4.20 for the same reason — an
ellipsis silently drops what the referee typed (it uses `break-word`, which is fine there: it is a
plain block, not a flex item or table cell).

It was not cosmetic at the edges: the scoreline's `1fr` track **does not widen with the
viewport**, so the ellipsis clipped long names at *every* screen size (figures: CHANGELOG v4.26).

**Maintenance traps:**

- **`min-width: calc(9ch + 26px)` on `.box-score td.box-score-name` (in the `≤480px` block) is
  load-bearing. It is NOT a redundant twin of the `max-width` beside it.** Wrapping reduces a
  cell's min-content contribution, and min-content is what reserves a column in auto table layout,
  so without the pin the name column *collapses* (figures in the CSS comment above the rule).
  **The pin is required whichever wrap mode is used.**
- **`overflow-wrap: anywhere`, not `break-word` — the reason is intrinsic sizing, not line
  breaking.** Both values break an otherwise-unbreakable word; per CSS Text 3 the *only*
  difference is that `break-word` does **not** fold those break opportunities into min-content.
  All three surfaces are flex items or table cells whose automatic minimum size is min-content, so
  under `break-word` each is unable to shrink below its longest word. **Note the `html` and `body`
  rules at the top of `styles.css` both set `overflow-x: hidden`, so a page-level horizontal-scroll
  assertion cannot fail — always verify these surfaces with per-element
  `scrollWidth > clientWidth`.**
- **Do not add `text-align` to `.ft-name`** — it already computes `center` by inheritance.
- **Do not add `title=` tooltips as a "better" fix.** They were considered and rejected: `title` is
  inert on touch, which is exactly where the truncation was worst.
- **Do not add `maxlength` to the name inputs.** The layout survives a 60-character unbroken word
  with no element overflowing, so `maxlength` would only silently truncate what the user typed —
  and do nothing for names already in `vb-match-history`.
- A wrapped name **cannot** ragged the box score's numeric columns — a table row's cells share a
  height by definition.

### Guide pages (`guides/`, v4.29)

Static HTML on `../styles.css`; they never load `app.js` (local-dev and APP_SHELL notes are above).

- **Adding a guide touches 6 places:** the new file; the page count in `tests/look.test.mjs`; the hub's `<ul>` **and** its `ItemList`
  JSON-LD in `guides/index.html`; `.guide-morelinks` in every other guide and the hub; the
  homepage "Learn the rules" band in `index.html`; and `sitemap.xml`.
- **Never rename or delete a published guide.** GitHub Pages has no redirects; the indexed URL 404s.
- **FAQ JSON-LD answers must match the on-page `<p>` verbatim** (Google drops rich results
  otherwise) — edit both together. Guides keep each answer on one line with literal characters
  (`—`, not `&mdash;`) so `grep -F` verifies them; `index.html`'s FAQ is line-wrapped, so compare
  it with whitespace collapsed. CI does not parse JSON-LD — do it yourself after editing.
- **`volleyball-scoresheet.html` serves three PDFs and two `.webp` close-ups made once from the app's own sheet**
  (v5.01), by scripts in `docs/scoresheet-pdfs/` (local only) that print `openSheet(record)` from headless Chrome. The
  blanks add their own print CSS (upright, bigger boxes for a pen). They do not follow the code: after a change to
  `renderSheet()` or `.ms`, make them again. New guides need no `FAQPage`: Google dropped FAQ results in May 2026.
- **Guides keep gtag's automatic page_view.** Copying `index.html`'s `send_page_view: false`
  would zero their pageviews.
- **Guide copy states what the app enforces** (substitution pair lock and entry cap, libero
  exemption, technical timeouts at 8/16 skipped in the decider, configurable timeouts). When that
  logic changes in `app.js`, re-check the guide's prose **and** its FAQ JSON-LD.
- **`styles.css` and `court.css` are also their stylesheets:** they use `.app-bar`, `.app-brand`, `.eyebrow`, `.btn`
  and `.btn-primary` plus the base `html`/`body` rules (none of `.home-wrap`/`.home-card`), so a
  change to any of those restyles every guide.

## Code Review Checklist

Every code review for this repo **must** verify UI across all of these viewports, in both looks:

| Viewport | Dimensions |
|---|---|
| Desktop | 1280 × 800 (or wider) |
| Tablet landscape | 1024 × 768 |
| Tablet portrait | 768 × 1024 |
| Mobile portrait | 390 × 844 (iPhone 14 proxy) |
| Mobile landscape | 844 × 390 |
| Small phone | 375 × 667 (iPhone SE proxy) |
| Narrow phone | 320 × 568 |

For each affected screen, modal, or `guides/*.html` page (guides share the rules listed above),
confirm:
- No overflow: check per-element `scrollWidth > clientWidth` — `html`/`body` set
  `overflow-x: hidden`, so page-level horizontal scroll can never show it. `.box-score-wrap` at
  ≤480px is the one panel allowed to scroll
- Touch targets are large enough (≥ 44px)
- Text is readable (no truncation, no overlap)
- Modals are fully visible and scrollable if needed
- Buttons and interactive elements are reachable (not clipped by safe-area or other elements)
