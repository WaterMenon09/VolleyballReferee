# SpikeSheet

**A free volleyball scoreboard and scoresheet app that runs in your browser — offline, installable, no download and no sign-up.** Track scores, rotations, substitutions, the libero and timeouts under FIVB rules, on a phone at the side of the court or on a desktop.

**[▶ Open SpikeSheet](https://watermenon09.github.io/VolleyballReferee/)**

> Formerly released as "Volleyball Referee." The app was renamed in v4.23; the URL, your saved matches, and all settings are unchanged.

## Live Demo

**[https://watermenon09.github.io/VolleyballReferee/](https://watermenon09.github.io/VolleyballReferee/)**

![The SpikeSheet homepage: the headline "The volleyball scoresheet that knows the rules" above a volleyball court that replays the end of a deciding set between the MSBY Black Jackals and the Schweiden Adlers, with both line-ups](screenshots/homepage.webp)

Opening the app with no match in progress shows this page. If a match *is* in progress, the app
goes straight back to it — the homepage never gets in the way of a live game.

## Features

### Match Setup

- **Best of 3 or 5 sets** - Choose your match format
- **Team customization** - Set team names, jersey numbers, captain, and libero
- **Custom team colors** - Color picker with preset swatches, persisted across sessions
- **Jersey flexibility** - Numbers, letters, and emojis supported (up to 3 characters)
- **Input validation** - Ensures valid jerseys with no duplicates

### Scoring

- **Live score tracking** - Track points for each team with large, easy-to-tap buttons
- **Set management** - Automatic set progression (25 points, final set to 15)
- **Win by 2** - Proper volleyball scoring rules enforced
- **Visual score log** - Timeline showing point-by-point scoring history
- **Match log** - Every point, substitution, timeout and card with its set and score
- **Undo** - Take back the last action (point, timeout, substitution, libero swap, card or serve change), also from the set break and the final result; works even after team swaps
- **End a match early** - A team can't continue, forfeits, or the match is abandoned: the result and match sheet are kept (FIVB 6.4)

### Rotation System

- **Starting rotation setup** - Assign players to positions by clicking or drag-and-drop
- **Drag-and-drop** - Drag players from the palette or swap filled slots directly
- **Repeat previous rotation** - One-tap button to reuse the previous set's starting rotation per team
- **Automatic rotation** - Players rotate clockwise on side-out
- **Position display** - Both teams on one court, facing each other over the net, and the players walk one place on a side-out
- **Captain indicator** - Underlined jersey number for team captain
- **First serve** - Asked before set 1 and the deciding set, alternates in between; a volleyball icon shows which team served first

### Substitutions

- **Player substitutions** - Tap any player in rotation to substitute
- **Libero management** - Special libero rules enforced:
  - Can only enter in back row positions (1, 5, 6)
  - Automatically exits when rotated to front row
  - Distinct green color for easy identification
- **Sub tracking** - Small indicator shows original player for each substitution
- **Volleyball rules** - Players can only return to their original position
- **Exceptional substitution** - For an injured or sent-off player when no legal substitute is left

### Cards and Delays

- **Cards** - Warning, penalty, expulsion and disqualification for players and staff, with the usual next step marked
- **Delays** - The first is a warning, every later one a penalty
- **Consequences applied** - Penalties score the point and the serve; players who are sent off can't be picked again

### Match Results

- **Final summary** - Set scores with total points across all sets
- **Lead charts** - Who was ahead after every rally of a set, and by how much
- **Match sheet** - Print the match on one A4 page, laid out like the international scoresheet, or save it as a PDF; not an official FIVB form
- **Export** - Every action of the match as CSV or JSON
- **Match history** - The last 50 results, with the match sheets of the newest 20
- **Match control** - Return to setup at any time during the match

### Additional Features

- **Service tracking** - Visual indicator shows which team is serving
- **Timeout management** - 2 timeouts per set with 30-second countdown timer
- **Team swap** - Switch sides with all data preserved, including undo history
- **Set break timer** - 3-minute break timer between sets
- **Responsive design** - Works on desktop, tablet, and mobile devices
- **Two looks** - The new one from v5.0, or the original, with a switch in Settings

## Installation

No installation required! Simply open `index.html` in any modern web browser.

### For Local Development

```bash
git clone https://github.com/watermenon09/VolleyballReferee.git
cd VolleyballReferee
# Open index.html in your browser
```

## Usage

1. **Setup Match**
   - Enter team names and jersey numbers (comma-separated, minimum 6)
   - Optionally set captain and libero numbers
   - Pick team colors using the color picker or preset swatches
   - Choose best of 3 or 5 sets

2. **Set Starting Rotation**
   - Click a position to select it, then click a jersey from the palette — or drag jerseys directly into slots
   - Use "Use previous rotation" (shown from set 2 onward) to instantly fill a team's rotation from the prior set
   - Libero cannot be in starting rotation

3. **During the Match**
   - Tap score buttons to add points
   - Tap players in rotation grid to make substitutions
   - Use timeout button when needed
   - Tap the volleyball icon to manually switch service
   - Use the undo button to take back the last action

4. **Between Sets**
   - A 3-minute set break timer shows automatically
   - Set up new starting rotations, or reuse the previous set's rotation with one tap

5. **Match Result**
   - Final score, set breakdown, total points, and per-set score charts

## Technologies Used

- HTML5
- CSS3 (with CSS Variables and Flexbox)
- Vanilla JavaScript (ES6+)
- No external dependencies

## Browser Support

- Chrome (recommended)
- Safari (iOS and macOS)
- Firefox
- Edge
- Samsung Internet

## Mobile Support

The app is fully responsive and optimized for:

- iOS Safari (iPhone and iPad)
- Android Chrome
- Supports notched devices (safe area insets)
- Can be added to home screen as a web app

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full version history.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Author

Created by **Menon Pranto**

## Contributing

You can also open GitHub issues to suggest new features or report bugs.
