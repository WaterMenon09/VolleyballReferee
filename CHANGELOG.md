# Changelog

All notable changes to **SpikeSheet** (released as "Volleyball Referee" through v4.22) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [calendar-incremented semantic versioning](#versioning):
each change merged to `main` increments the patch version by `0.01`.
v5.0 is the one jump: the redesign.

## v5.03 — 2026-12-31

### Changed

- **The original icon is back**, everywhere v5.02 had replaced it. It is the ball alone, with nothing behind it. Where a phone needs a background, that is black: a round Android icon shows only the ball, and other shapes get black corners.

## v5.02 — 2026-12-30

Asks before it counts anything, and gets the site ready for an Android app on Google Play.

### Added

- **A question before Google Analytics runs.** Until now it ran for everyone. The new `usage.js` loads Google's script only after a yes, on the app, the guides and the privacy page. It asks on the homepage, on match setup, on the guides and on the privacy page, never during a match. Both answers are one tap, and a switch in Settings changes the answer later. Fewer visits will show up in Analytics from this release on.
- **`privacy.html`**: what stays on the device, what is counted after a yes, what the feedback form sends, how long each is kept and how to have it deleted. Google Play requires such a page. It is linked from Settings and the homepage, and opens offline.
- **Android's Back button closes the open dialog** instead of leaving the app, through the browser's own `CloseWatcher` (Chrome 126 and later). In other browsers Back does what it did before. The set break, the deciding-set switch and the first-serve question still have to be answered.
- `?start=setup` opens match setup instead of the homepage. The Android app will start there; the website and the installed web app still open on the homepage.

### Changed

- **A new app icon**, drawn for SpikeSheet. The old one's clear background did not suit phones, which cut icons into their own shape.
- Google's advertising features are switched off in the code, whatever the Analytics account says.

### Fixed

- On a phone, a refused **Start match** or lineup showed its message further down the page, often out of sight, so the tap seemed to do nothing. The page now moves to the message and a screen reader reads it out.
- Opening a team link in a tab that already had SpikeSheet open could show the link, with the team's name and numbers, to Google Analytics before the app removed it from the address.
- Printing a match sheet was counted while the page title held both team names.

## v5.01 — 2026-12-29

A scoresheet to print, and a homepage that says what people search for.

### Added

- **A scoresheet guide**, `guides/volleyball-scoresheet.html`: blank sheets to print for best of 3 and best of 5, a completed example, and what goes in each box. The way to fill it in was checked against USA Volleyball's 2013-2016 manual for international scorers. It is linked from the guides hub, every other guide and the homepage.
- The blank sheets are upright and have larger boxes than the app's own match sheet, which is laid out for print: 6 mm wide and 5 to 6 mm tall, against about 4 mm. The app's match sheet has not changed.

### Changed

- The page title and description now say scoresheet, scoreboard and tracker, and the first sentence of the homepage says scoresheet and match tracker. Searches for "volleyball tracker" had nothing to match: the word was nowhere on the page.

## v5.0 — 2026-12-27

A new look for the whole app, the homepage and the guides, with a switch back to the original.

### Added

- **The "Centre court" look.** The scoreboard is the court as the referee sees it: the net runs down the middle, each team owns its half, and only the teams have bright colours. All five screens, all 14 dialogs, the homepage and the six guides have it. The printed match sheet has not changed.
- **Original look**, a switch in Settings, brings the old one back at any time, also during a match. A match already running at the update keeps the original until it ends. Anyone who used the app before is told once, with a button to go back.
- **The players walk.** On a side-out the six slide one place clockwise, and back again on undo. A substitution, a new set or a court swap does not look like a rotation. With reduced motion on, nothing slides.
- **Sets won** are shown at the top of the scoreboard.
- **Who was ahead**: a chart for each set on the result screen, with one team above the line and the other below, so it can be read whatever the team colours are. If the rest of a set was awarded, the chart says what was played.
- The homepage's live demo has the court with both line-ups, and rotates them.

### Changed

- **On a phone, the score, the court, the tools and both +1 buttons fit on one screen**, from 320 × 568 up, and sideways. Court tiles are at least 44 px tall and about three times as wide as before.
- The court stays in place on a phone while the point-by-point panel slides over it.
- Text on a team colour is readable for every preset. White on green and on sky blue used to be too faint. The original look keeps its old rule.
- Buttons and titles use sentence case. The original look still shows them in capitals.
- The app's start-up screen and status bar follow the new look's colour.

### Fixed

- **"Share result" failed where the browser has no clipboard access**, such as some in-app browsers, and did nothing when the share sheet failed. It now falls back to the older way of copying in both cases. The same goes for shared teams and rules.
- **A swipe to scroll the lineup screen could swap two players without a word.** In both looks, a swipe up or down over the court now always scrolls, and so does one over the bench once all six places are filled. By touch, tap a position and then a player, or drag a player: up from the bench while a place is empty, sideways on the court.
- The live demo on the homepage was pushed to the right on wide screens. It now lines up with the headline, in both looks.

### Known limits

- On a phone held sideways, scrolling down to the match log covers the score. Scroll back up to see it.
- The app icon, and the start-up screen of an installed app, are the same for both looks.

### Internal

- One page, one `app.js`, one extra stylesheet: `court.css` loads after `styles.css` and is switched off through its `media` attribute for the original look. A short script in the page picks the look before the first paint, and a test compares it with the app's own rule and with the copy in every guide.
- New font: Archivo (SIL Open Font License 1.1), 90 KB, self-hosted. It is not preloaded: preloading delayed the first screen by 0.17 s on a slow connection. The main content of the homepage appears in about 0.65 s there, against about 0.8 s in v4.37.
- The tests share a harness, `tests/harness.mjs`; `tests/look.test.mjs` covers the switch, the walk and the demo.

## v4.37 — 2026-12-27

A set won after 25:25 goes to the right team, and a match can end early with its result and match sheet kept.

### Fixed

- **A set won after 25:25 by the team on the right was given to the team on the left.** At 25:27 both teams have 25 points, and the app only checked that the scores were two apart, not who was ahead. The same happened after 15:15 in a deciding set, where it named the wrong winner of the match. It was there from the first version, and hit about 3 in 100 sets between even teams. Results already in Match History are not corrected: check the ones with a set like 25:27.
- A match that ended before the phone had answered the request to stay awake kept the screen on.

### Added

- **End Match Early**, on the scoreboard and on the lineup screen, for the three ways a match stops before the last point:
  - **A team can't continue** (FIVB 6.4.3, too few players). It keeps its points and sets, and the opponent gets what it still needs to win.
  - **A team forfeits** (FIVB 6.4.1 and 6.4.2, it didn't come or refuses to play). It loses every set to zero.
  - **Match abandoned.** Nobody wins, and the score stays as it was.
- The dialog shows the final result before you confirm, and takes a reason for the sheet.
- On the match sheet, points that were given are slashed and circled as in the scorer's manual, and the remarks say what happened, when, at what score and why.
- **Resume Match** on the result takes it back in one tap. It removes the match from Match History again.

### Changed

- "Return to Setup" now says that it deletes the match and its sheet. Before, it was the only way to stop a match.

### Known limits

- On a phone held sideways the button is hidden, like "Return to Setup". Turn the phone upright.
- It can't be opened during the set break. Continue to the next set first.
- "Resume Match" works until the next match is started, and only on the same device.

## v4.36 — 2026-12-27

A wrong number in a starting lineup can be corrected, and the app asks who serves first.

### Added

- **Who serves first?** The app asks before set 1 and before the deciding set, where a coin toss decides (FIVB 7.1). Before, it silently gave the serve to the team on the left. If the referee didn't notice, the rotation and the service rounds on the sheet were wrong from the first point. The answer is in the match log and the export. Until the first point, the serve button still changes it with one tap.
- **Fix the lineup.** Tap a player on court, then "Wrong number? Fix the lineup". It opens the lineups this set started with; put the right player in and save. The score, timeouts, cards and undo history stay, and the match sheet shows the corrected starter. Before, the only way was to record a substitution that never happened, or to abandon the match.

### Changed

- On the lineup screen, a position you clear stays selected, so replacing a player takes two taps instead of three.
- The match score above the lineups is centred on wide screens.
- Every screen opens at its top. On a phone, the lineup screen used to open with the first team out of view, and the scoreboard with the team names cut off.
- The court change message no longer says "8 points" when the deciding set has another length.
- An error on the lineup screen goes away as soon as the lineup is changed. Before, it stayed until the next try and asked for something already fixed.
- The reminder in the break before a deciding set is shorter, since the app now asks about the serve itself.

### Known limits

- Only the set being played can be corrected.
- The player you put in must not have come on or gone off in this set already, because the record would then contradict itself. The app names them and asks you to undo back to before that. That includes a substitution recorded to hide the mistake.
- Not offered in the running set of a match that began before v4.33.

### Internal

- The correction renames players in the set's log and undo steps. 1,010 random matches corrected late ended equal to the same match entered right, at every undo step.

## v4.35 — 2026-12-27

The match sheet: the third of three releases towards a printable match record.

### Added

- **Match sheet.** A button on the final result opens a printable sheet laid out like the international scoresheet: for each set the line-ups, substitutions, service rounds, points and timeouts; then sanctions, results, players, remarks and signature lines. It prints on one A4 page, sideways; long names or many cards make it smaller, never longer. An iPhone or iPad starts with the paper upright: choose Landscape there for a larger print. The deciding set has its third section for after the court change.
- **Competition, place and match number**, typed on the sheet and saved with the match.
- **Sheets for older matches** from Match History, for the newest 20 matches. Older ones keep their result.
- **CSV and JSON export** of every logged action. On a phone it opens the share sheet where the browser allows that file type.

### Changed

- When storage is full, the oldest match sheets are removed first and their results stay. If a match can't be kept at all, the app says so. Before, it was lost silently.
- On a phone held sideways, the undo, swap, serve, cards and timeout buttons are 44 px instead of 40.
- On an iPhone held sideways, dialogs keep clear of the camera cut-out.
- The homepage feature card about the full-time graphic now describes the match sheet; the section below it already showed the graphic.

### Known limits

- The sheet is not an official FIVB form and says so.
- The app doesn't know about injuries: a circled player in the line-up means an exceptional substitution.
- For a match that began before v4.33, only the results of its earlier sets can be shown.

### Internal

- `matchRecord()` → `buildSheet()` → `renderSheet()`; the first two are plain data and tested against a sheet worked out by hand from the scorer's manual.
- The deploy's size limit for minified `app.js` is now 160,000 B (was 130,000).

## v4.34 — 2026-12-26

Cards, delays, and what to do when a player can't continue. Second of three releases towards a printable match record.

### Added

- **Cards & Delays**, a button in the middle of the scoreboard: warning, penalty, expulsion or disqualification for a player or a member of staff (coach, two assistant coaches, therapist, doctor). The dialog shows the person's earlier cards and marks the usual next step (FIVB 21.4.2); the referee decides. A match without player lists takes a typed number.
- **Delay sanctions.** One button per team: the first delay in the match is a warning, every later one a penalty (FIVB 16.2).
- **A penalty is scored for you.** The opponent gets the point, the serve and the rotation. One undo takes back the card and the point together.
- **Players who are sent off stay off.** An expelled player can't be picked for the rest of the set, a disqualified one for the rest of the match, in substitutions, lineups and "Use previous rotation". If they are on court, the substitution dialog opens for them and their tile is marked until they are replaced. The libero can't stand in for them.
- **Exceptional substitution (FIVB 15.7)** for an injured, ill or sent-off player when no legal substitute is left, or only one who may be injured too. It doesn't count toward the limit, and the player who leaves can't return in the match. Before, every option was greyed out.
- **Match log** under the point timeline: every action with its set and score, newest first. Like the timeline, it is not shown on a phone held sideways.

### Changed

- With fewer than six players left who may play, the lineup screen lets the referee pick anyone, so a match with an incomplete team (FIVB 6.4.3) can still be recorded.
- When one dialog opens another, keyboard focus stays in the second one and returns to where the first was opened from.

### Internal

- Who is out is worked out from `state.log` (`outReason()`), never stored, so undo needs nothing extra. New log kinds: `card` and `delay`; new flags: `pen` on a point, `ex` on a substitution.
- The "covered by the libero" guard moved into `substitutionBlockReason()`; the dialog and `makeSubstitution()` each had a copy.

## v4.33 — 2026-12-26

Undo covers every action, and the app now keeps a log of the match. First of three releases towards a printable match record.

### Added

- **Undo for every action.** Timeouts, substitutions, libero replacements and serve changes each get their own undo step. Before, only points did, and a mis-tapped timeout could not be taken back at all. A short notice says what was undone, points included.
- **Undo from the set break and the final result.** An undo button on both, so a mis-tapped set point or match point can be corrected. Undoing a match point also removes the match from Match History.
- **Coin toss reminder** in the break before a deciding set (FIVB 7.1).
- A warning when the match can't be saved to the device. The failure was silent before.
- **Lineups and substitutions work with a keyboard and a screen reader.** Court tiles, players and substitutes are now buttons with names. Undo and Swap react to Enter and Space.

### Fixed

- **An update always brings the new code.** The offline copy could be filled from the browser's 10-minute cache, so someone who opened the app just before a release kept the old `app.js` under the new version until the next release.
- **Weak Wi-Fi no longer blocks the installed app.** If the network does not answer within 3 seconds, the saved page opens. It used to wait for as long as the network hung.
- **A score-only match no longer erases a saved team's players.** Typing only the name of a saved team saved it again with an empty player list.
- **The libero may be the captain**, as the FIVB 2025–2028 rules allow. Setup refused it.
- **First serve alternates between sets (FIVB 12.1.2).** The same team was set to serve first in every set, because the side switch between sets cancelled out the alternation.
- **Reloading during a set break asks for lineups again.** It used to show the previous set's rotations with the sides already switched, putting one team's players on the other team's court.
- **Undoing below the switch point of a deciding set puts the teams back on their old sides**, and the switch prompt returns when the point is replayed.
- **Lineup screen colours follow the team, not the side.** In every even set, each team's player chips had the other team's colour.
- A click that moves the mouse slightly counts as a click on the lineup screen. Any movement used to turn it into a drag that did nothing.
- The small number on a court tile still shows who was replaced after the libero has covered that player.
- The lineup screen no longer opens with the error from an earlier, unfinished lineup.
- The homepage's privacy answer says what Google Analytics receives. It claimed that match data goes nowhere.
- The version text at the bottom of the screen no longer swallows taps meant for a control under it, on the setup and lineup screens on phones.
- The installed app on an iPhone with a notch no longer leaves an empty band under the app bar: the notch margin was added twice.
- The notice at the bottom of the screen no longer covers a dialog's buttons on phones, or the +1 Point buttons on a phone held sideways.
- Rule numbers in substitution and libero messages match the FIVB 2025–2028 rulebook: cap 15.1, pair lock 15.6.1/15.6.2, libero serving 19.3.1.3.

### Changed

- Undo gives a timeout back when the timeout was the last action. Undoing the point that caused a technical timeout re-arms it.

### Internal

- `state.log` records every point, substitution, libero replacement, timeout, serve change, lineup and deciding-set side switch with its score, its time and the team on the left. Nothing shows it yet.
- Undo steps store list lengths instead of copies of the whole set history. In a simulated long five-set match, the saved state peaked at about 1.8 million characters before.
- `STORAGE_SCHEMA` is 5. A match in progress from v4.32 is migrated and its earlier steps can still be undone; its log is marked partial. One saved during a set break asks for lineups again.
- First automated tests: `node --test tests/*.test.mjs`, also run in CI on every pull request and before each deploy.
- `swapTeams()` builds on `switchSides()`, and every colour lookup by side uses `sideColors()`. Unused demo functions and CSS rules removed.

## v4.32 — 2026-11-16

On phones, the six player tiles on the scoreboard court now stay inside their team's card instead of spilling past its edge.

### Fixed

- **Court tiles stay inside the team card on phones.** In portrait at about 470px wide and below, each team card was 74–129px wide, while a row of three fixed 40px tiles needed 130px, so the outer tiles hung over the card edge (by up to 22px at 320px). Tiles are now fluid squares capped at the old 40px: 25px at 320, 26.5px at 375, 29px at 390, and the full 40px from 480. Tablet, desktop and landscape are unchanged.
- **Later sets no longer squeeze both teams.** The centre column showed one chip per finished set, all on one line, and grew to 199px by the deciding set of a best-of-5, leaving each team card 28px wide at 320px. Set 1's "No sets completed" placeholder did the same at 96px. The chips and the placeholder now wrap at the serve indicator's width, so the centre column is 68px in every set.
- The substitution badge on a court tile is smaller and sits on the tile's corner, so it no longer covers a three-character jersey number ("100" read as "10").

### Internal

- All changes are in the `≤600px` and `≤360px` blocks of `styles.css`, tagged `court fit`. The `≤360px` block no longer sets a fixed tile size; it trims the scoreboard, gap and card padding so 320px keeps tiles at or above the 24px WCAG 2.5.8 minimum.
- Verified with per-element bounding rects (the overflow is `visible`, so `scrollWidth` cannot see it) at all seven review viewports plus 480 and 568×320, in sets 1, 2, 3 and 5, with a substituted three-digit jersey walked through every court position.

## v4.31 — 2026-11-16

Saved teams and rule presets, so setup takes a tap instead of retyping both rosters every match. Either can travel as a one-item share link.

### Added

- **Saved teams.** Every named team is saved when a match starts (name, jerseys, captain, libero, colour) and updated in place the next time it starts with changes. Each team card has a "Saved teams" list: tap a team to fill the card, then edit it before starting. Default "Team A"/"Team B" cards with no roster are not saved. Up to 30 teams, least recently used dropped first.
- **Rule presets.** "Save as preset" on the setup screen stores the current match rules (points per set and deciding set, timeouts and their length, set break, substitutions, technical timeouts) plus Best of 3/5 under a name; picking a preset applies it. Editing any rule shows "Custom rules". Up to 12 presets.
- **Share links.** Any saved team or preset can be shared as a link (system share sheet, or copied to the clipboard). Opening the link saves it on the receiving device; a match in progress is not touched.
- **Paste import.** "Import a shared link" on the setup screen accepts a pasted link — needed on iPhone, where a tapped link opens in Safari, whose storage is separate from the installed home-screen app.
- Delete and overwrite actions show a 10-second Undo.

### Changed

- The format choice (Best of 3/5) is remembered between visits.
- A shared-link landing opens the setup screen instead of the homepage.
- The homepage FAQ answer "Where does my match data go?" (and its structured data) now covers saved teams and share links.

### Internal

- New storage keys `vb-saved-teams` and `vb-rule-presets`; `settings.matchType` is a setup default, not a match rule. `STORAGE_SCHEMA` is unchanged.
- `coerceSettingValue()` is extracted from `loadSettings()` and shared with `sanitizeRules()`. One sanitizer per item type serves storage loads, saves and imports.
- Share payload `{v:1,t,d}` is base64url over UTF-8 bytes in the URL hash. The `<head>` entry gate strips `#share=` before the gtag tag, so roster data never reaches analytics; `location.search` is preserved.
- Minified sizes after this release: app.js 114,913 B (from 95,590), styles.css 79,561 B (from 75,438) — gates 130,000 / 95,000.
- Toast messages and inline setup errors are announced through an always-rendered visually hidden live region (`#appLive`); deleting or undoing returns focus to a stable control. Off setup/home the toast sits at the bottom so it never covers the scoreboard's undo button.

## v4.30 — 2026-11-16

Undo of the point that ended a set now puts that set back exactly as it was. Since v2.02 it restored the score in the old side order but left the team names in the new one.

### Fixed

- **Undo across a set break scrambled the teams.** After undoing the set-winning point, the scoreboard showed the losing team's name beside the winner's score, and replaying the point recorded the set for the wrong team. Over several sets, earlier sets could end up credited to the wrong team while the set counter disagreed. `undoLastPoint()` now detects the crossing (`snapshot.currentSet !== state.currentSet`) and reverses the set-transition `switchSides()` before restoring the snapshot, so the teams also return to their sides for the restored set. Manual and deciding-set swaps stay in place, as before.
- **Technical timeouts fired a second time** after undoing back into a finished set — the set's fired list had been reset at the transition and was never restored.
- **Undo across a set break refunded used timeouts** and reset the first server.

### Internal

- Snapshots gain `team1Timeouts`, `team2Timeouts`, `firstServer` and `techTimeoutsFired`, restored only on a set-boundary crossing (within a set they stay sticky, as before); `swapTeams()` remaps them. `STORAGE_SCHEMA` stays 4 — snapshots saved by older versions restore without error: the fired list is rebuilt from the thresholds the restored lead has passed, but the timeouts and first server they never recorded keep the new set's side-indexed values, so a match in progress across the update and undone across a set break can show those on the other team.
- Found by the 03-Oct-2026 CLAUDE.md audit, whose "Known limitation" for technical timeouts described the opposite of the real failure; reproduced in a browser before the fix, and covered by eight in-page tests (single and double crossings, a manual swap after the break, match-end undo, rotation tracking, and pre-v4.30 snapshots).

## v4.29 — 2026-09-02

Release B of the discoverability plan, and the first content this project has ever had. v4.28 shipped the plumbing — a sitemap, a robots.txt, a verified Search Console property — but the plan's own diagnosis opens by saying the real problem is that **there is nothing to rank**: `index.html` carried ~282 words of visible text, all of it UI chrome like "Team 1" and "Start Match". v4.25's homepage fixed that for one URL. This adds six.

### Added
- **Five rules guides and a hub, under `guides/`.** Hand-written static HTML, no build step:
  - `volleyball-rotation-explained.html` — positions 1–6, why the numbers advance clockwise while the players appear to walk the other way, and the rule everyone gets wrong: **you rotate on a side-out, not on a point**. Carries an inline SVG court diagram.
  - `how-to-keep-score-in-volleyball.html` — rally scoring, the two-point margin, best-of-five, the 15-point decider.
  - `volleyball-substitution-rules.html` — the six-entry cap, that it counts **entries onto court rather than pairs**, and the starter/substitute pair lock.
  - `libero-rules-explained.html` — why a libero replacement is not a substitution.
  - `timeouts-and-technical-timeouts.html` — requested timeouts versus the automatic ones at 8 and 16.
  - `index.html` — the hub.

  Each carries its own title, description, canonical and OG tags, plus `Article` + `BreadcrumbList` JSON-LD and, where there is a real on-page FAQ, `FAQPage`. The answers are byte-identical to the on-page copy, because Google drops FAQ rich results whose answers do not appear on the page — the same invariant `index.html` already documents for the homepage.

  Content for the substitution, libero and timeout pages came straight out of this repo's own `CLAUDE.md`, which had already written up the FIVB details the app enforces. The rotation page has the best hook of the five: the app *is* an interactive rotation tracker, so the guide can hand the reader the thing it just explained.

- **A "Learn the rules" band on the homepage**, linking all five guides plus the hub.

  It sits **after** `#homeInstall` and **before** the final CTA, and the position is deliberate. Crawlers do not scroll, so link position is SEO-neutral; putting it above the install banner would push that banner's one-shot `IntersectionObserver` further down an already four-viewport page, which is exactly what v4.26 was built to avoid. It is also **not** in `.credits` — that element is `position: fixed` on every screen except home, so guide links there would float over a live scoreboard.

### Internal — three constraints settled by construction rather than by argument
- **The guides add no new `.js` or `.css` file, and reuse `styles.css`.** This is the load-bearing decision. The deploy's minify step is a **hardcoded two-filename list**, and this repo's notes contradicted themselves on whether a new asset belongs in `APP_SHELL`. A guide-specific stylesheet would have needed resolving both; reusing the app's stylesheet needs neither. The pages inherit the Stadium Night ground, the token scale and the self-hosted fonts for free, and the new `.guide-*` block composes entirely off existing tokens. Cost: a text page pulls the full 70 KB app stylesheet, which is the cheaper side of that trade.
- **The guides are deliberately absent from `APP_SHELL`.** They are online-only surface, not app shell. Worth stating the offline outcome precisely rather than optimistically: a failed navigation to a never-visited guide falls back to the cached `./index.html`, whose `styles.css` and `app.js` references are **document-relative**, so at a `/guides/` URL they resolve to `/guides/styles.css` and `/guides/app.js` and 404. The offline fallback is therefore unstyled, script-less prose — not a working homepage. That is an accepted consequence of keeping these out of the app shell, not a defect. A guide the visitor *has* opened online is a different story: HTML navigations are network-first and cache on success, so a previously-read guide does work offline.
- **They do not load `app.js`,** so their gtag snippet keeps its **automatic** pageview. `index.html` sets `send_page_view: false` only because `app.js` sends virtual pageviews for the SPA's five screens; copying that flag here would have recorded zero pageviews for every guide, permanently and silently. Each page carries a comment saying so.
- New CSS sits before the `prefers-reduced-motion` block, which remains the last rule in `styles.css`. Minified `styles.css` measures **75,438 B** against the deploy gate's 95,000 B ceiling (`app.js` 94,541 B against 130,000) — the guide block cost about 4.9 KB minified, leaving room for more pages without touching the ceiling.
- `sw.js` `VERSION` → `v4.2.9`; `sitemap.xml` extended from 1 URL to 7.

### Note on scope
These pages describe the FIVB indoor rules as commonly applied, and say so in a footer on every page — competitions vary, and the guides point the reader at their own federation for anything sanctioned. No FIVB rule numbers were invented: where the exact clause was not certain, the rule is described rather than cited.

## v4.28 — 2026-09-02

The first repo-side release of the search-and-AI discoverability work, plus the layout-shift bug that work uncovered. Auditing what the plan still needed turned up that most of its on-page phase had already shipped in v4.25 — title, meta description, canonical, JSON-LD and the social card were all live, and the UTM attribution fix landed with them. What was actually missing was the crawler plumbing, and one genuine bug nobody had scheduled.

### Fixed
- **The homepage no longer jumps as it loads.** `#homeDemoRoot` was an empty `<div>` with no reserved height, and `homeDemo.init()` builds the ~340–370 px hero widget into it — so `section#homeFeatures` and every band below it were pushed down the moment `app.js` ran. Measured CLS was **0.1373** against the 0.1 "good" threshold, of which `#homeFeatures` alone accounted for **0.1364**. Reserving the box with `min-height` takes CLS to **0.0022** and `#homeFeatures` out of the layout-shift audit entirely.

  The CLS delta is the attributable number and the only one claimed here. Both figures come from paired local runs against a `python3 -m http.server` copy, with the reservation removed and restored on an otherwise identical build; the Performance score moved 87 → 92 across that pair, but deployed v4.27 already measured 92 *with the bug present*, so that is a property of the local harness rather than a win this release delivers. An earlier run against deployed v4.27 put the same shift at 0.160 / 0.1587 — same bug, different environment, and the reason the rule's own comment cites the local pair instead.

  This is the same bug class already documented for `icons/result-screen.webp` in the comment at `index.html:278` — a JS- or network-populated box with no reserved space. It survived this long because **Lighthouse's default `simulate` mode reports this shift as 0.002**, so every default-mode run showed a false pass.

  `min-height` and deliberately **not** `aspect-ratio`: the widget's width swings far more than its height, so the ratio runs 0.85 at a 320 px viewport to 3.14 at 1280 px and no single ratio fits. The height is also a curve rather than a constant — `.demo-score` is `clamp(2rem, 15cqw, 3.6rem)` and `.demo-teamname` is `clamp(0.66rem, 3.1cqw, 0.9rem)` with `min-height: 2.2em`, container units that track the widget's own inline size and top out at 384 px and ~465 px of content width respectively. Two steps, each pinned to the tallest measurement it covers; the measured table lives in the rule's comment.

  **The breakpoint is 419 px, and it is derived rather than eyeballed.** A first cut used 420 px and under-reserved by 9 px at exactly 419 — a real residual shift, invisible to Lighthouse (whose mobile emulation is 412 px wide) and reachable in the wild through browser zoom. The step at that width is not the clamps at all: it is `@container (max-width: 360px)` releasing `.demo-panel`'s vertical padding. Container queries key on the widget's **content** box, so the query stops matching at content 361 px, and 361 + 24 (padding) + 2 (border) + 32 (rail padding) = **419**. If any of those tokens or that container query change, the arithmetic has to be redone.

- **`.demo-controls` now reserves its own 44 px.** Under `prefers-reduced-motion` the play/pause toggle is hidden (`app.js:1717`), which collapsed that row and made the whole widget 44 px shorter — measured 346 → 302 at 375 px wide. The reservation above would then over-reserve by ~50 px for precisely the users least well served by a large dead gap. Pinning the row makes the widget's height independent of the toggle, so one measured table now covers both motion preferences.

### Added
- **`robots.txt`** — allow-all with a `Sitemap:` line. `GPTBot`, `ClaudeBot` and `PerplexityBot` are **deliberately not blocked**: being crawled and cited by AI answer engines is the goal, not a side effect.
- **`sitemap.xml`** — the canonical URL, with a hand-maintained `lastmod`.

  **`robots.txt` is currently inert, and that is worth stating plainly rather than discovering later.** Per RFC 9309 a crawler fetches `/robots.txt` from the *authority* — scheme, host and port — so a file at `/VolleyballReferee/robots.txt` is never consulted for `watermenon09.github.io`. The deploy ships `path: '.'` from the repo root and the site is served from that subpath, so the subpath is the only place it can land. The origin root 404s because the `watermenon09.github.io` user-site repo is unclaimed — and per RFC 9309 §2.3.1.3 an unavailable robots.txt means **unrestricted**, so crawlers already have full access and `Allow: /` grants nothing that was being withheld. Google confirms it from its own side: with the property verified, Search Console reports `robots.txt` and Crawl stats as "only available in root-level properties", and even the Search-generative-AI control as "inherit from: watermenon09.github.io".

  Two things this does **not** mean. It is not a reason to move the origin — that stays fixed, and moving it would wipe every `vb-*` localStorage key and orphan every installed PWA. And claiming the user-site repo would **not** relocate this file: that repo would serve the host root while this project site keeps its `/VolleyballReferee/` subpath (GitHub Pages is built for exactly that coexistence: a user site serves the host root, a project site serves its own subpath, and the two are independent). The authoritative robots.txt would live in *that* repo, not here. This file is kept because it costs nothing and documents the situation where someone will go looking for it — but it steers no crawler today, and no directive should be added expecting otherwise.

  **`sitemap.xml` does not share that problem.** A sitemap constrains only which URLs it may list — one at `/VolleyballReferee/sitemap.xml` legitimately covers everything under `/VolleyballReferee/`, which is the entire site — and Search Console accepts it by direct submission for a URL-prefix property. It is fully functional where `robots.txt` is not; submitting it in the Search Console UI is what registers it, since the inert `Sitemap:` line cannot.

### Changed
- **README opens with the category terms it was missing.** The old first sentence — "a comprehensive web-based volleyball scoresheet application" — carried none of *free*, *scoreboard*, *offline* or *no sign-up*, which are the words people actually search. A `▶ Open SpikeSheet` link now sits in the first five lines rather than nine lines down under its own heading.

### Internal
- `sw.js` `VERSION` → `v4.2.8`. Required: `styles.css` is served cache-first, so without the bump returning clients keep the pre-fix stylesheet and never receive the layout-shift fix.
- `CHANGELOG_ENTRIES` **does** get an entry, for the layout-shift fix only. The crawler files are invisible to a referee and the README is not app surface, so an earlier draft skipped the array entirely — on the stated grounds that the panel "does not cover" the homepage. That reason was simply false: `renderHomeWhatsNew()` (`app.js:1467`) renders `CHANGELOG_ENTRIES.slice(0, 3)` into `#homeWhatsNew` **on the homepage itself**, so skipping it would have left the welcome page advertising v4.27 as newest beside a footer reading v4.28. Precedent agrees — v4.27 was a pure load-time change and got an entry.

## v4.27 — 2026-09-02

Closes the one target the v4.25/v4.26 work left unmet. Lighthouse mobile Performance measured **79** against a ≥90 goal (Accessibility, Best Practices and SEO were all 100, and CLS a flat 0), with 102 KiB of unused JavaScript and ~880 ms of render-blocking requests as the top two drivers. Both trace to a single unminified `app.js` and a single unminified `styles.css`, which in turn trace to this project deliberately having no build system.

### Changed
- **`app.js` and `styles.css` are now minified in CI, for the deployed artifact only.** `app.js` 196 → 94 KB and `styles.css` 124 → 70 KB — **41.6 KB off the wire gzipped** (53.1 → 25.4 KB and 27.3 → 13.5 KB respectively), a little over half of each file.

  This was picked over three alternatives, and the reason is architectural rather than numerical. Minifying at deploy time rewrites the runner's checkout and **commits nothing**: the repo stays plain readable source, `open index.html` still works, and no dependency enters local development. The larger single win on paper — splitting the hero demo widget out of `app.js` and lazy-loading it, roughly a third of the file — was **rejected**, because it costs an `APP_SHELL` entry in `sw.js`, which is exactly the trade-off the demo was inlined to avoid. Inlining critical CSS was deferred: it targets the bigger figure but risks a flash of unstyled content on the one page whose entire job is a first impression.

### Internal
- esbuild is **pinned** to `0.28.2`. `@latest` on a job with permission to publish to the live site is both non-deterministic and a supply-chain foothold.
- Minification is invoked through `npx --yes`, which caches into `~/.npm` rather than the working directory. This is load-bearing: the deploy ships `path: '.'`, so a `node_modules/` in the checkout would be published.
- A **`Verify minified output`** step gates the deploy. `app.js` is a plain script, so its top-level declarations *are* its globals, and `index.html`'s stale-cache fallback probes two of them by name (`window.showScreen`, `window.startMatch`). A future esbuild flag that mangled those would still produce a parseable file and a silently broken app, which `node --check` alone cannot catch — so the step asserts each required global by name, and that `prefers-reduced-motion` is still the last rule in the stylesheet. A deliberately mangled build was used to confirm the guard fails rather than passes.
- `index.html` and `sw.js` are deliberately **not** minified: the former carries inline scripts (the entry gate, the stale-cache net) where the risk outweighs a few hundred bytes, and the latter is ~2.5 KB and is what cache-busts everything else.
- `sw.js` `VERSION` → `v4.2.7`. Required even though no source file's behaviour changed: `app.js` and `styles.css` are served cache-first, so without the bump returning clients keep the old bytes and never receive the improvement.

### Outcome — the bytes came off; the problem this release targeted turned out not to exist
The transfer savings are real and confirmed on the wire (`app.js` 25.7 KB, `styles.css` 13.9 KB), and 41.6 KB less to download on a phone at the side of a court is worth having on its own terms.

The Performance score is a different story, and it is worth recording precisely because the *premise* was wrong. **Lighthouse defaults to `throttlingMethod: "simulate"`** — it loads the page on the real connection and then mathematically models slow-4G with 4× CPU (Lantern). The "79", the "LCP 4.7 s" and the "2,899 ms element render delay" that motivated this work were all **model outputs, not measurements**. Two simulate runs on identical builds scored 79 and 84, so they are also too noisy to compare.

Measured with real throttling (`--throttling-method=devtools`), twice:

| | simulate (default) | devtools (measured) |
|---|---|---|
| Performance | 79 / 84 | **92, 92** |
| LCP | 4.3–4.6 s | **1.65 s / 1.62 s** |
| TBT | 20–50 ms | 21 / 20 ms |
| CLS | 0.002 | **0.160** |

**The ≥90 target was already being met.** LCP is not and never was the bottleneck: the LCP element is `h1.home-h1`, the static hero heading, confirmed from Lighthouse's own trace as a single `largestContentfulPaint::Candidate` of `type=text` at 38,720 px² — and it paints *at first paint*, so LCP equals FCP. The network is idle by 1.66 s and TBT is ~20 ms. There was no download or main-thread bottleneck to fix, which is exactly why halving the bytes moved nothing.

**What the measured run did surface is a real defect the default mode hides completely: CLS 0.160**, against a 0.1 threshold, where simulate reports 0.002. It is almost entirely one element — `section#homeFeatures` at 0.1587 of the 0.1596 total. The cause is `<div id="homeDemoRoot"></div>`, which is empty in the markup with no reserved height, so `homeDemo.init()` building the ~351 px-tall hero widget pushes every section below it down. That is the same bug class this project already documents for `icons/result-screen.webp`, whose `width`/`height` attributes exist for precisely this reason. Tracked as the live item in Phase 6 of `docs/todo/seo-discoverability-plan.md`, together with the measured widget dimensions and why `aspect-ratio` is the wrong tool for it.

**Standing lesson: verify Core Web Vitals with `--throttling-method=devtools`.** The default mode's LCP is modelled and its CLS is near-blind.

### Verification
- The full app was exercised against minified assets before shipping: homepage renders with the hero, prose and self-playing demo intact; the hero CTA routes to setup; a match starts; the result screen renders with all five story cards, three set charts, wrapped long team names, aligned numeric columns and no truncation. Exactly one screen visible, one `<h1>`, `data-js` armed, all ten scroll-reveals correct, and **zero console errors**.
- Guard verified in both directions — it passes real esbuild output and fails a build with a renamed global.

## v4.26 — 2026-09-02

A bug fix release that clears the way for the SEO work. v4.25 shipped a homepage whose full-time
showcase screenshot deliberately used short jersey names ("MSBY", "SCHWEIDEN") — because long ones
truncate. Shipping more marketing on top of a product bug the marketing is already dodging is the
wrong order, so this lands first.

### Fixed
- **Long team names no longer truncate on the three surfaces that display them.** The result
  screen's full-time scoreline, its set-by-set box score, and the match-history modal rows all
  clipped to an ellipsis. The cause was the same in each: `white-space: nowrap` plus
  `text-overflow: ellipsis` on a container that does not grow with viewport width. The hero
  scoreline's name track is capped at roughly `(container − digits − gaps) / 2` — measured at 99px
  at 400px wide, 82px at 375px, **54px at 320px** — so it clipped anything past ~12 characters at
  every screen size. The history modal was worse still: 81px per name at 320px. All three now wrap.
- **The iOS install banner no longer reappears after the app has been installed.** An
  already-installed iOS user browsing the site in a Safari tab reports display-mode `browser` —
  `navigator.standalone` is true only inside the installed shell, and no web API exposes "is
  installed" — so the existing standalone guard could not see them, and they were re-offered the
  share-sheet instruction they had already followed on every visit. The iOS branch now marks the
  banner dismissed the first time it is actually seen — the banner is the last band on the
  homepage, so the write is gated on it scrolling into view rather than on the homepage merely
  being routed, and a visitor who taps straight into a match is not charged for an impression they
  never had. Chromium's branch is untouched: there the deferred prompt is a real, repeatable
  offer, so it stays until the user dismisses it.

### Changed
- **`icons/result-screen.webp` regenerated with the full club names**, since the workaround that
  forced short ones no longer applies. The `width`/`height` attributes on the homepage `<img>` were
  updated in the same edit to match the new capture — they are load-bearing for the CLS budget, not
  decorative.

### Internal
- The box-score name cell gains `min-width: calc(9ch + 26px)` beside its existing `max-width`.
  This is **not** a redundant duplicate. Wrapping reduces a cell's min-content contribution, and
  min-content is what reserves a column in auto table layout, so without the pin the name column
  collapses in the five-set case (105px → 63px at 375px, with rows 89px tall). `overflow-wrap:
  break-word` does not avoid this either — it leaves min-content at the longest word, still only
  76px — so the pin is required whichever wrap mode is used. Pinned, rows grow only 44px → 52px and
  the panel's horizontal scroll is unchanged from before the fix.
- `overflow-wrap: anywhere` rather than `break-word` on all three surfaces, for intrinsic sizing
  rather than line breaking: both values break an otherwise-unbreakable word, and per CSS Text 3
  the only difference is that `break-word` does not fold those break opportunities into
  min-content. All three surfaces are flex items or table cells whose automatic minimum size is
  min-content, so `break-word` would leave each unable to shrink below its longest word.
- This brings the three surfaces into line with `.story-card-detail`, which has wrapped rather than
  truncated team names since v4.20 for exactly this reason.

### Verification
- Measured at 320 / 375 / 390 / 400 / 768 / 844 / 1024 / 1280 px, with the history modal both open
  and closed: zero elements where `scrollWidth` exceeds `clientWidth` on any of the three surfaces,
  box-score numeric columns stay aligned, and the full-time digits stay centred. Default
  `Team A` / `Team B` renders exactly as before — 44px rows, single-line names. That per-element
  measurement is the load-bearing one: `html` and `body` both set `overflow-x: hidden`, so a
  page-level horizontal-scroll assertion cannot fail and proves nothing by itself.
- **Lighthouse, finally run** — a v4.25 commitment that had been carried unmet. Measured against
  the deployed v4.25 build, so these are the numbers this release inherits, not numbers it caused:

  | | Mobile | Desktop | Target |
  |---|---|---|---|
  | Performance | **79** | 100 | ≥ 90 (mobile) |
  | Accessibility | 100 | 100 | ≥ 95 |
  | Best Practices | 100 | 100 | — |
  | SEO | 100 | 100 | ≥ 95 |

  Accessibility and SEO clear their targets with room to spare, and CLS is a flat **0** on both —
  the explicit image dimensions are doing their job. **Mobile Performance misses at 79** and is
  recorded as an open item rather than quietly dropped. The causes are structural, not incidental:
  102 KiB of unused JavaScript and ~880 ms of render-blocking requests, because `app.js` is a
  single 191 KB unminified file loaded up front and `styles.css` is a single unminified sheet. Both
  follow directly from this project having no build system, which is a deliberate architectural
  choice, so closing the gap is a scoped decision about tooling — not a fix that belongs in a
  bug-fix release. Desktop already scores 100.

## v4.25 — 2026-09-02

SpikeSheet gets a homepage. Until now the app opened on a bare match-configuration form: ~282 words of visible text, every one of them a UI label. Nothing on the page said what SpikeSheet is, who it is for, or why it beats a paper scoresheet — which made it a poor landing page for anyone arriving from a search result, a forum post, or an AI recommendation.

### Added
- **A homepage at the canonical URL**, shown whenever no match is in progress. A match in progress always wins: the app restores straight to its screen exactly as before. There is deliberately **no** "has used this app before" flag — the only question asked is whether a match is restorable, which also means no new `localStorage` key.
- **A self-playing scoreboard in the hero** — a scripted replay of a deciding set's last rallies (12–12 climbing to 16–14, side-out serves, a timeout, a rotation, match point), built from the app's own component language rather than a screenshot or a video. It is a fully isolated module: it never touches `state`, never calls the app's scoring or analytics functions, never writes to storage, and every class it creates is `demo-` prefixed. It pauses when scrolled offscreen, when the tab is hidden, and on any screen change; under `prefers-reduced-motion` it creates no timers at all and renders the final frame statically.
- **A feature grid, a three-step "how it works", a What's-new strip** (fed from the existing `CHANGELOG_ENTRIES`, so it cannot go stale independently), **a full-time-screen showcase, six FAQ answers, and an install banner.** The install banner appears only when there is a real offer behind it — either the browser fired `beforeinstallprompt` or this is iOS, where the share-sheet instruction is the only honest route — is never shown once installed, and remembers a dismissal.
- **Head and structured-data payload**: a keyword-bearing `<title>`, a rewritten meta description, a canonical link, `WebApplication` + `FAQPage` JSON-LD, and a purpose-built 1200×630 social card so a shared link unfurls as a real card instead of a square app icon. No `aggregateRating` — this project has no real ratings and will not invent them.
- **Pinch zoom works again.** The viewport meta had `maximum-scale=1.0, user-scalable=no`, which blocks zoom app-wide and is an outright accessibility failure on a page carrying real prose to read.

### Changed
- **All screen changes now route through one `showScreen()` helper.** The four screens were previously toggled at ten scattered sites, each hand-listing which siblings to hide. Two bugs had already shipped from a site forgetting one — the v4.20 result-screen reload that rendered the setup form above the result, and the set-2 rotation reload that pushed the rotation screen ~1400px below the fold. "Exactly one screen visible" is now structural rather than a convention every site has to remember.
- **Campaign parameters now reach the analytics pageview.** Because the app suppresses the automatic pageview and sends one virtual pageview per screen, every reported URL was a clean per-screen path, so landing-page and campaign reports keyed on that URL saw nothing. The first pageview now carries the landing campaign parameters (`utm_*`, `gclid` and friends, allowlisted — arbitrary query strings are never forwarded); later screens stay clean.

### Fixed
- **The set-2 rotation reload and result-screen reload overlays** can no longer recur by omission — see the `showScreen()` change above. These were real bugs in v4.20.

### Internal
These are guards for hazards this release itself introduces, not fixes for anything users hit before:

- **Restore failures can no longer strand you on an empty page.** Making the homepage the default-visible screen means `#setup` is now hidden in the markup, so an exception while restoring a corrupt or hand-edited save would leave nothing on screen at all — where previously it left a usable setup form. Restore is now wrapped, the unusable save is discarded so it cannot recur on the next reload, and the homepage is shown.
- **The `hidden` attribute now actually hides things.** The browser's own `[hidden]` rule loses to any author rule that sets `display`, so `el.hidden = true` was a silent no-op. No code used it before this release; the new install banner and demo controls do.

## v4.24 — 2026-08-10

Every dialog in the app becomes properly keyboard- and screen-reader-usable. Until now no modal trapped focus, so a keyboard user could Tab straight out of an open dialog and reach the controls behind it — including the scoring buttons sitting behind a confirmation prompt. The v4.20 review demonstrated the consequence: with the serve-switch confirmation open, you could Tab behind it, score the set-winning point, then confirm, and the side switch would apply to the *next* set. This release closes that for all ten modals at once, as a single shared mechanism rather than ten patched copies.

### Added
- **Focus is trapped inside the open dialog.** Tab and Shift+Tab now cycle within the modal and wrap at the ends; the controls behind it are unreachable until it closes. Verified against the v4.20 exploit above — it no longer reproduces.
- **Escape closes most dialogs**, and always means *cancel*, never *confirm*. On the "Return to setup?" and "Switch serving team?" prompts it takes the cancel branch. **Two dialogs deliberately ignore Escape:** the deciding-set **Switch Sides** notice, whose only action performs the court switch, and the **Set Break** timer, whose only action advances the match to the next set. Neither has a cancel path, so a stray keypress must not be able to trigger them — their buttons stay the only way through.
- **Dialogs announce themselves to screen readers** — each carries a dialog role, a modal flag, and a title reference, and focus moves onto the dialog when it opens so its heading is read out. Focus returns to the control that opened it on close.
- **The match-history and What's-new lists are keyboard-scrollable.** Both were scrollable regions that keyboard users could not reach at all; each is now a labelled, focusable region.

### Fixed
- **The What's-new and match-history dialogs could hide their own Close button.** Each had a scrolling list inside an already-scrolling box, so on a short screen — a phone held in landscape, most obviously — reaching Close required scrolling the outer box after the inner list had bottomed out. Both now use the same single-scroll layout the Settings dialog already used; the Close button stays put and visible at every supported size.
- **The feedback form's hidden spam trap could receive keyboard focus.** It is parked off-screen, so focus would have vanished with no visible cursor, and anything typed into it would have made a genuine submission look like spam and be silently discarded behind a success message. It is now excluded from the tab order.

### Internal
- The trap is driven by a `MutationObserver` on each modal's `class` attribute rather than by edits inside the ten open/close functions. `confirmReturnToSetup()` force-hides `#setBreakModal` and `#deciderSwitchModal` directly, deliberately bypassing their close functions (calling `closeDeciderSwitchModal()` there would fire `swapTeams()`), so teardown wired into close functions would leak on exactly those paths. Observing the class attribute catches every hide path and keeps the change additive — no match-flow code was restructured.
- Escape routes through the existing close functions, never the `hidden` class, because `#timeoutModal` and `#setBreakModal` own live intervals and a repeating vibration that only those functions clear.
- The focusable-element scan is recomputed on every Tab press, since `#setKeepAwake` and `#submitFeedback` toggle `disabled` while their dialog is open, and it collapses each radio group to a single stop to match native behaviour.
- No change to scoring, rotation, substitution, or persistence logic. `STORAGE_SCHEMA` stays at **4** — no state shape changed, so there is no migration.

## v4.23 — 2026-08-10

The app is renamed from **Volleyball Referee** to **SpikeSheet**. The old name is a category label rather than a mark, which put it inside a crowded cluster of identically-named volleyball scoring apps and caused an app store rejection. Stores reject on confusing similarity, not exact match, so a similarly descriptive replacement would have failed the same way — the new name is distinctive, and the descriptive keywords move to the store listing fields where they belong.

### Changed
- **App name is now SpikeSheet** — window title, app-bar brand, web manifest `name`/`short_name` (was `VB Ref`), Open Graph and Twitter card titles, feedback email subject, and the match-result share text. The name fields carry the **bare mark only**: a store's duplicate-name check reads `name` and `<title>`, so appending a category label there would partly re-create the collision this release exists to fix. Descriptive wording lives in `description` and the store listing fields
- **Meta description rewritten** to lead with "Volleyball scoresheet tracker" and name rotations, substitutions, libero, timeouts, FIVB rules, and offline support, so the rename costs no search relevance

### Fixed
- **The app name is visible on phones again.** A `@media (max-width: 460px)` rule hid the app-bar wordmark because the old 18-character name could not fit beside four buttons. At 10 characters it fits, so the threshold dropped to 360px. Measured at 375px with all four buttons visible: the wordmark renders complete with 6px of clearance and no overflow
- **`.top-btn` now declares a font.** It previously declared none, and since the `*` reset sets no font and there is no `button {}` rule, the History button's label rendered in the browser's default button font. That made it the one width-variable element in a `flex-shrink: 0` row, so the app bar's fit depended on which browser was rendering it. Pinned to the app's own typeface, which also fixes History being the only app-bar text in a foreign font
- **The app-bar heading has an accessible name.** Below 360px the wordmark is hidden and the volleyball mark is `aria-hidden`, which left the `<h1>` with no name for screen readers. An `aria-label` closes it at every width
- **iOS home-screen name pinned** via `apple-mobile-web-app-title`, for versions predating manifest `short_name` support

Known and accepted: at 375px with browser text scaling at 110% or above, the wordmark ellipsizes. Text scaling grows fonts without changing viewport width, so no media query can detect it. Measured to 200% — the bar never overflows and touch targets hold at 44px, so it degrades to a truncated wordmark rather than a broken layout. Raising the breakpoint would fix it only by hiding the brand on iPhone SE and mini at default settings, which is the worse trade.

### Internal
- **The repository and GitHub Pages URL are deliberately unchanged.** Renaming them would move the Pages path, which orphans every installed PWA at the old service-worker `scope`, breaks the absolute `og:url`/`og:image` tags, and splits the analytics history. The absolute URLs in `index.html` are therefore left pointing at `/VolleyballReferee/` on purpose
- **No `localStorage` key was touched** — `vb-settings`, `vb-match-state`, `vb-match-history`, and `vb-team-colors` keep their names, so an in-flight match, saved history, settings, and team colours all survive the upgrade. `STORAGE_SCHEMA` stays at **4**: the state shape is unchanged, and a bump would route live matches through `migrate()` with no 4 → 5 path
- The `vbref-` service worker cache prefix is retained; it is internal and renaming it buys nothing
- `APP_VERSION` bumped to v4.23 so analytics events and feedback submissions report the current build
- Service worker v4.2.3

## v4.22 — 2026-08-07

An in-app "What's new" panel, so changes are visible to whoever wants to read them without leaving the app, plus the metadata that makes a shared link unfurl properly.

### Added
- **"What's new" button on the home screen** — a small icon beside the gear that opens a readable summary of recent releases, written for referees rather than developers. It appears only on the setup screen; mid-match the app bar stays out of the way
- **Open Graph and Twitter card tags** — sharing the app previously unfurled as bare text. It now carries a title, description, and icon on every platform that reads them

### Fixed
- The web manifest claimed the app icon existed at 192×192 as well as 512×512. Only the 512×512 file was ever there, so the smaller declaration was a lie browsers had to work around by downscaling. It now states only what is true

### Internal
- Changelog content is an in-app array rather than a fetch of `CHANGELOG.md`: the raw file is developer-toned, and fetching it would need adding to the service worker's precache list to survive offline. **The array must be updated with each release** — it does not read this file
- Homepage-only visibility hangs off `trackScreen()`, which since v4.21 already fires at every screen entry point, rather than adding toggles to the ~12 scattered places that show and hide screens. The app-bar update runs before the analytics guard, so an ad blocker cannot leave the button stranded
- Service worker v4.2.2

## v4.21 — 2026-08-06

Substitutions now follow the FIVB rulebook. A starter and their substitute are locked to each other for the rest of the set, so a player can no longer be walked around the court by subbing out and back in somewhere else — the loophole that quietly defeated the rotation rule the scoresheet exists to enforce.

### Added
- **Substitution position lock (FIVB 15.6.2 / 15.6.3)** — when two players substitute against each other they become a pair for the set: the starter may only come back in place of their own substitute, and that substitute may only ever be replaced by that same starter. Illegal options are greyed out in the substitution list with the reason stated on screen, citing the rule, rather than failing silently when tapped
- **Substitutions per team per set** — a new match rule in Settings. Empty means unlimited, which stays the default, so nothing changes unless you set a number; the field suggests 6 for FIVB indoor. `0` is a real setting meaning no substitutions at all. The substitution dialog shows how many of the allowance you've used. Note this counts *entries onto the court*, per 15.6.1 — a starter going off and coming back consumes two
- **Per-set durations** on the result screen — the box score gains a duration row beneath the set scores. Sets under a minute read in seconds. Matches recorded before this release simply omit the row rather than showing blanks
- **Per-screen analytics** — the app is a single page, so all four screens previously reported as one, making it impossible to see which screen people actually use or how long they spend there. Each screen now reports itself. No personal data is collected: screen names and counts only, never team or player names

### Fixed
- **Reloading between sets rendered the entire match-setup form above the rotation screen**, pushing the real screen roughly 1400px below the fold — it read as though the app had thrown the match away. The set-2-onward rotation path was the only one that never hid the setup screen. This had been shipping since before v4.20; found while verifying this release
- Taking the libero off court no longer counts as a substitution — it never was one under FIVB 19, but it would have consumed the new per-set allowance and filed a bogus pairing
- A bench player could be substituted directly into the slot the libero was covering. That is not a legal single step (the libero comes off first, then you substitute), and doing it recorded the *libero* as the starter of the pair, permanently locking the covered player out of the set with a message quoting the wrong shirt number

### Internal
- Substitution legality is tracked by **player pairing, not court position** — `state.team{1,2}SubPairs` holds `{starter, sub, returned}` records keyed by shirt number. Position keys are remapped by `rotateTeam()` on every side-out, so anything position-keyed cannot survive a set. One structure serves both readers: the pair lock and the allowance counter
- `STORAGE_SCHEMA` 3 → 4, with a real migration. In-progress matches saved under v4.20 restore intact; the new fields are seeded into live state **and** into every undo snapshot already on the stack, so undoing back past the upgrade still works
- New pure helpers `substitutionBlockReason()`, `subEntriesUsed()`, `isLiberoReturn()`, `liberoSlotBlockReason()`; enforcement is defence-in-depth, gating the UI *and* guarding `makeSubstitution()`, the same shape as the v4.11 libero fix
- Virtual page views via `trackScreen()`, with `send_page_view: false` on the GA4 config. `sw.js` v4.2.1 — the bump is load-bearing here, not housekeeping: `index.html` is served network-first while `app.js` is cache-first, so shipping them apart would leave returning clients running new markup against a stale script
- Four unused image assets deleted (~1.5 MB of dead repo weight, none of them referenced or precached)

## v4.20 — 2026-08-05

Match result screen rebuilt as a post-match broadcast graphic. Every new number is computed from data the app already stored — no new tracking, no schema change.

### Added
- **Full-time scoreline** — the sets score is now the hero of the screen, with each team's name and colour dot, and the winner's digit in gold. The digits count up when a match finishes live, and render instantly on a reload so you never see a wrong number
- **Box score table** — set scores are a proper table (teams as rows, sets as columns) instead of a loose row of pills, so you can scan one team across the whole match. Set winners are highlighted per column
- **"Match Story" strip** — computed insight cards: longest scoring run, biggest comeback, lead changes, largest lead, match duration, total rallies, and total points. Cards that would read as noise hide themselves, so a straight-sets win shows fewer, stronger cards rather than a wall of zeroes
- **Chart annotations** — each set's momentum chart now marks where the longest run began and enlarges the final point, so the shape of the set is readable without decoding it
- Set charts become a swipeable carousel on phones instead of shrinking to fit

### Fixed
- **Reloading on the result screen rendered the entire match-setup form above the result**, which read as though the match had been thrown away. The result-restore path was the only one that never hid the setup screen. Long-standing bug, found while verifying this release
- Set-score pills coloured themselves from the persisted team-colour slots rather than the current side, so they showed the wrong team's colour after a mid-match swap. The pills are gone and the replacement resolves colour through the same side-mapping the momentum charts already used
- Losing set scores in the box score rendered at full strength instead of dimmed, so the gold winner didn't stand out as intended
- A match ending within 30 seconds of an hour boundary showed a nonsense duration ("60m", "1h 60m")
- The version credit is pinned to the bottom of the screen, so on a short landscape phone it floated over the result screen instead of sitting below it. It is now hidden at that size, alongside the other chrome that block already sheds
- `prefers-reduced-motion` zeroed animation *durations* but not *delays*, so staggered entrances still revealed progressively over ~0.7s for users who asked for no motion. Now zeroed too, which also fixes the pre-existing result-screen staggers

### Internal
- The result-screen HTML builder was extracted out of `endMatch()` into `renderFinalScore(fromRestore)`; the stats layer is a set of pure functions (`longestRun`/`longestRunInSet`, `biggestComeback`, `leadChanges`, `largestLead`) that take the set history and return plain values
- `sideColors()` centralises the identity-to-side colour resolution that was previously inline in the chart renderer
- CI now gates deployment on `node --check` for `app.js` and `sw.js` — previously every push to `main` shipped to production unverified
- Service worker v4.2.0 (cache invalidation); `APP_SHELL` unchanged, `STORAGE_SCHEMA` stays 3

### Not included
- Share-as-image ("Share Card") is deliberately held back. Its whole value is the share sheet firing on a real device, and that cannot be verified in an automated browser — it ships separately after on-device testing. Sharing result text is unchanged

## v4.12 — 2026-08-05

Polish release addressing eight pieces of end-user feedback on the v4.10 build. No scoring-logic changes.

### Added
- "Match Settings" button on the setup screen — settings were previously only reachable via the app-bar gear, which users weren't finding (the gear stays where it is)
- "Return to Setup" button on the rotation-setup screen — you're no longer forced to finish assigning positions before going back to fix a setup mistake. Pre-match it returns directly; mid-match (set 2+) it asks for confirmation first
- Serve indicator now responds to Enter/Space when focused, so the control is reachable by keyboard and assistive tech

### Changed
- Manually switching the serving team mid-set now asks for confirmation. Serve already follows the score automatically, so an accidental tap was a real source of scoring confusion. Switching is still free at 0–0, before any point is played
- Timeout countdown shows whole seconds instead of centiseconds — the rapidly changing digits made the timer visibly jitter. The progress ring still animates smoothly. The countdown now rounds up rather than down, so it starts at the full duration and reaches zero only at expiry (rounding down was harmless while centiseconds were displayed, but would have shown "29" immediately and hit "0" a second early once they were dropped)
- The "rule changes apply to the next match" note now sits under the *Match Rules* heading instead of above it, where it read as if it applied to every setting

### Fixed
- The timeout button visually clipped the team colour bar above it
- Point timeline never actually auto-scrolled to the newest point — the scroll was applied to a container that cannot scroll, so long rallies scrolled out of view and stayed there
- Point timeline no longer pops a scrollbar into view once points overflow; the edge fade remains as the overflow cue
- Settings and feedback modals scrolled the rounded outer container, so the scrollbar track was clipped at the corners. Both now scroll an inner region with the heading and buttons pinned, matching the match-history modal. The feedback submit status can no longer be scrolled out of view as it appears

### Internal
- Service worker v4.1.2 (cache invalidation); `APP_SHELL` unchanged, no new files
- Persisted state shape untouched — `STORAGE_SCHEMA` stays 3
- The service worker no longer registers on `localhost`/`127.0.0.1`, and actively unregisters any leftover registration and clears its caches there. Cache-first serving was handing back stale CSS/JS during local development and masking edits — it caused false verification failures twice while testing this release. Production behaviour is unchanged

## v4.11 — 2026-06-13

### Fixed
- Libero can now be subbed into position 1 (back-right) while their team is receiving — previously blocked unconditionally, which violated FIVB rules (position 1 is only restricted when the team is serving)
- Manual serve-indicator tap while a team has its libero at position 1 (receiving) now auto-evicts the libero before rendering, preventing an illegal server display

## v4.10 — 2026-06-12

### Changed — full UI/UX revamp ("Stadium Night: Broadcast Edition")
- New typography: Big Shoulders Display + Saira Semi Condensed, self-hosted woff2 (works offline; Google Fonts dependency removed)
- New design-token system (palette unchanged): spacing/radius/type/motion/elevation scales
- Fixed app bar with brand wordmark replaces floating title and action buttons
- Broadcast-style scoreboard: fluid hero scores, team-color +1 buttons with auto-contrast text, center score bug, set chips
- Rotation screens drawn as real court diagrams (net strip, attack line, zone tiles)
- Unified modal shell: blurred backdrop, bottom sheets on phones, consistent headers
- All PNG UI icons replaced with inline SVG; emoji icons removed
- Component library: segmented controls, redesigned inputs/switches/buttons, gold focus rings
- Motion pass: score pop, screen entrances, serve glow; full prefers-reduced-motion support

### Internal
- Service worker v4.1.0: fonts precached, dead PNG icons dropped from APP_SHELL
- Legacy CSS variables being retired in favor of tokens (completed in this release)

## [v4.01] - 2026-06-11

### Fixed

- **Feedback form delivery**: replaced `WEB3FORMS_ACCESS_KEY` placeholder with a live
  key so submissions now reach the owner's inbox. (Previously the API rejected every
  submission silently.)
- **Service worker cache bust**: bumped `VERSION` in `sw.js` to `v4.0.1` so existing
  clients evict the stale `vbref-v4.0.0` cache and receive the corrected `app.js`.

## [v4.00] - 2026-06-11

### Added

- **Settings modal** (`#settingsModal`): configurable match rules (timeout duration,
  timeouts per set, technical timeouts at 8 & 16 pts, set break duration, regular-set
  points, final-set points) and app preferences (sound on/off, vibration on/off,
  keep-awake screen lock). Rules are snapshotted into `state.rules` at `beginMatch()`
  and never mutated mid-match; app prefs are read live from `settings`.
- **Technical timeouts**: automatic 60-second timeout at the first team to reach 8 and
  16 points in any non-deciding set (when enabled). `state.techTimeoutsFired` tracks
  fired thresholds per set; sticky, excluded from `pointHistory` snapshots (same
  semantics as `deciderSideSwitched`).
- **Synthesized whistle sounds** via Web Audio API (no audio files shipped); all sound
  playback gated behind the `settings.sound` preference.
- **Haptic feedback gating**: `navigator.vibrate()` calls now check `settings.vibration`
  before firing — previously always-on.
- **Wake Lock** (`navigator.wakeLock`): keeps the screen on during an active match when
  the keep-awake preference is enabled; released on match end or app blur.
- **Feedback modal** (`#feedbackModal`): in-app feedback form submitted to Web3Forms.
  Owner must replace the `WEB3FORMS_ACCESS_KEY` placeholder in `app.js` with a live key
  from web3forms.com before submissions will deliver.
- **Share result button**: uses the Web Share API (with clipboard fallback) to share the
  final match scoresheet from the match-result screen.
- **Top action row** fixed top-right across all screens: feedback, settings, and history
  buttons grouped in a persistent header row.
- **Stadium Night visual polish**: contrast lift across all panels, ≥ 44 px tap targets
  enforced, `:focus-visible` keyboard rings on all interactive elements, full
  `prefers-reduced-motion` support, staggered entrance animation on the match-result
  screen, team-colored serve indicator dot.
- **Dynamic timeout dots**: remaining timeouts per team rendered as filled/empty dots
  built dynamically from the configured count; the dot row hides entirely when timeouts
  per set are configured to 0 (v3.09 showed dots, but fixed at 2 regardless of settings).
- `#historyModal` for the match history log (already present since v3.03, now
  explicitly listed alongside the other modals).

### Changed

- `STORAGE_SCHEMA` bumped from 2 to 3. The `migrate()` function performs a real 2 → 3
  migration (injects hardcoded v2-era rule constants into `state.rules` and seeds
  `state.techTimeoutsFired = []`) so in-flight matches are preserved rather than dropped.
- `settings` object loaded from `vb-settings` localStorage key; merged against
  `DEFAULT_SETTINGS` on load with per-field type checking and numeric clamping so
  future additions never corrupt existing saves.
- Version string format in `sw.js` now uses the dotted form `v4.0.0` (was `v3.0.9`).

### Known limitations

- iOS hardware silent switch mutes Web Audio whistles; there is no programmatic
  workaround available in the browser.
- Undoing a point across a set boundary can re-arm a technical timeout threshold in the
  restored set. This is intentional: `techTimeoutsFired` is sticky per set and excluded
  from `pointHistory` snapshots, mirroring the existing `deciderSideSwitched` semantics.
- The feedback form requires the owner to replace the `WEB3FORMS_ACCESS_KEY` placeholder
  in `app.js` with a live key from web3forms.com before submissions will deliver.

## [v3.09] - 2026-05-25

### Fixed

- Libero is no longer allowed to occupy position 1 (the server), per FIVB rule
  19.3.2.5 ("the libero cannot serve"). Position 1 is technically a back-row
  position, so `checkLiberoFrontRow` did not cover it.
  - The substitution modal now disables the libero option when position 1 is
    selected and shows the tooltip "Libero cannot serve (FIVB rule 19.3.2.5)".
  - `makeSubstitution` rejects any libero sub targeting `rotationIndex === 0`
    as defence-in-depth.
  - A new `checkLiberoAtServer(team)` helper runs after every `rotateTeam`
    call: if the libero rotated into index 0, the original player they
    replaced is restored automatically (mirroring the existing front-row
    auto-sub-out behaviour).

## [v3.08] - 2026-05-25

### Fixed

- Team rotation direction. `rotateTeam()` was rotating counter-clockwise (pos 6
  → pos 1 became the new server) instead of clockwise per FIVB rules (pos 2
  → pos 1 becomes the new server). Both teams were affected identically. The
  sub remap and libero shift were inverted to match (`(idx + 5) % 6`).

### Changed

- `STORAGE_SCHEMA` bumped to `2`. Any in-flight match saved under v3.07 or
  earlier is dropped on next load — restoring it would place players on the
  wrong court positions for the rest of the set.

## [v3.07] - 2026-05-25

### Added

- PWA telemetry: `launch` event with `display_mode` (standalone / minimal-ui /
  fullscreen / standalone-ios / browser) and `online` status; `pwa_installed`
  event on `appinstalled`.
- Core Web Vitals reporting via `PerformanceObserver`: `LCP` on observation,
  `CLS` and `INP` reported once on the first `visibilitychange` → hidden or
  `pagehide`.
- JS error tracking: `js_error` (window `error` events) and
  `js_promise_rejection` (`unhandledrejection`), with messages clamped to
  200 chars and source-paths to basename only.
- `app_version` param attached to every analytics event for release-cohort
  slicing.
- Match duration: `match_complete` now includes `duration_sec` (computed
  from a new `state.matchStartedAt` set in `beginMatch()`).

### Changed

- `track()` no-ops on `localhost`, `127.0.0.1`, `::1`, and `file://` so dev
  sessions don't pollute production analytics.

### Fixed

- `match_complete` no longer re-fires (with an inflated `duration_sec`)
  every time the user reloads while the result screen is showing.
  `endMatch()` now takes a `{ fromRestore }` flag and the duration is
  frozen into persisted state at match-end time.

## [v3.06] - 2026-05-25

### Added

- `CHANGELOG.md` as the single source of truth for release notes.

### Changed

- `README.md` Version History section replaced with a link to this changelog.

## [v3.05] - 2026-05-25

### Added

- Google Analytics 4 event instrumentation for the full match flow:
  `match_start`, `set_complete`, `match_complete`.
- Feature-usage events: `timeout_used`, `substitution`, `swap_teams_manual`,
  `decider_side_switch`, `undo_point`, `history_open`, `use_prev_rotation`,
  `color_swatch_used`.
- Safe `track()` helper in `app.js` that no-ops if `gtag` is unavailable
  (ad blockers, privacy mode).

## [v3.04]

### Added

- FIVB Rule 18.2.2: automatic side-switch modal when either team reaches
  8 points in the deciding set; state survives page reload.
- Timer-end shake animations and haptic feedback (vibration on supporting
  devices) for timer expirations and the deciding-set side-switch popup.

### Fixed

- Timeout and set-break timers now keep accurate time when the browser tab
  is in the background.

## [v3.03]

### Added

- Schema migration framework for future localStorage upgrades.
- Rotation-setup state persisted across reloads.
- Match history log with per-set score pills.

### Fixed

- Serve indicator behavior.

## [v3.02]

### Added

- Full match state survives app close/reload (full scoresheet retention
  via localStorage).

## [v3.01]

### Added

- PWA support: installable to home screen, full offline capability via
  service worker.

## [v3.0]

### Added

- Drag-and-drop rotation assignment.
- Customizable team colors.
- Letter/emoji jerseys.
- Lead-margin charts and total-points display.
- Return-to-setup mid-match.
- "Use previous rotation" button.

### Changed

- Polished indoor arena theme.

## [v2.01]

### Changed

- Optimized landscape mode for mobile phones; reduced scrolling.

## [v1.7]

### Added

- Live demo link and GitHub Actions deployment.

## [v1.5]

### Added

- README and deployment documentation.

## [v1.4]

### Added

- Mobile responsiveness, substitution system, rotation management.

## [v1.3]

### Added

- Timeout timer with countdown.

## [v1.2]

### Added

- Score timeline and service tracking.

## [v1.1]

### Added

- Basic scoring and set management.

## [v1.0]

### Added

- Initial release.

---

## Versioning

Each change merged to `main` bumps the version by `0.01`. When bumping:

1. Add a new entry at the top of this file under the new version heading.
2. Update the footer in `index.html` to match.
3. Update the `VERSION` constant in `sw.js` so the service worker cache
   invalidates and clients re-download updated assets.
