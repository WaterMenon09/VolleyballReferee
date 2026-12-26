// The FIVB Official Volleyball Rules 2025-2028 written a second time, from the rulebook and apart from app.js.
// core.test.mjs plays random matches through both. Never copy code from app.js to here: a mistake would be in both.
//
// A match is the list of what happened. Teams are 'A' and 'B', never a side of the court. play() starts from
// nothing each time, so an undo is only a shorter list.

const other = team => (team === 'A' ? 'B' : 'A');

export function play({ sets, points, decider, timeouts, substitutions, technical, libero }, events) {
    const m = { left: 'A', won: { A: 0, B: 0 }, done: [], winner: null, refused: false };
    const delays = { A: 0, B: 0 }; // 16.2.1.1: they stay in force for the whole match
    let first = null;              // who serves first in the running set; null = the toss is still to be held
    const lastSet = () => m.done.length + 1 === sets;

    function newSet() {
        const team = () => ({ points: 0, timeouts, entries: 0, turns: 0, columns: [] });
        Object.assign(m, { A: team(), B: team(), rallies: [], started: false, changed: false });
        // 12.1.1: the toss decides in the first and the deciding set. 12.1.2: the others alternate.
        first = m.done.length === 0 || lastSet() ? null : other(first);
        m.serving = first;
    }

    // A column is a starting position, I to VI on the score sheet. 7.6.2: with every turn the next one serves.
    const column = (team, position) => m[team].columns[(position - 1 + m[team].turns) % 6];
    const starterOrSub = c => (c.sub && !c.back ? c.sub : c.starter);
    const onCourt = (team, position) => {
        const c = column(team, position);
        return c.libero ? libero[team] : starterOrSub(c);
    };

    // 19.3.1.1, 19.3.1.3: the libero is a back row player and may not serve.
    const liberoMayStand = (team, position) =>
        [1, 5, 6].includes(position) && !(position === 1 && m.serving === team);

    function rally(team) { // won by `team`, played or given by a penalty (6.1.3)
        m[team].points++;
        m.rallies.push([team, m.serving, m.left, m.A.points, m.B.points].join(' '));
        if (m.serving !== team) { m.serving = team; m[team].turns++; } // 6.1.3.2, 12.2.2.2
        // 6.2, 6.3.2. Only the team that has just scored can win the set.
        if (m[team].points < (lastSet() ? decider : points) || m[team].points - m[other(team)].points < 2) return;
        m.won[team]++;
        if (m.won[team] > sets / 2) m.winner = team; // 6.3.1
        m.done.push({ A: m.A.points, B: m.B.points, winner: team, rallies: m.rallies });
        if (m.winner) return;
        m.left = other(m.left); // 18.2.1
        newSet();
    }

    const happens = {
        lineup: e => { // `A` and `B`: the players in positions 1 to 6, or none when lineups are not tracked
            for (const t of ['A', 'B']) m[t].columns = e[t].map(starter => ({ starter, sub: null, back: false, libero: false }));
            m.started = true;
        },
        first: e => { first = m.serving = e.team; },
        serve: () => { m.serving = other(m.serving); if (!m.rallies.length) first = m.serving; }, // the referee corrects it
        point: e => rally(e.team),
        penalty: e => rally(other(e.team)),                                // 21.3.1
        delay: e => { if (delays[e.team]++) rally(other(e.team)); },       // 16.2.2, 16.2.3
        timeout: e => { if (m[e.team].timeouts) m[e.team].timeouts--; else m.refused = true; }, // 15.1
        swap: () => { m.left = other(m.left); },
        change: () => { m.left = other(m.left); m.changed = true; },       // 18.2.2
        libero: e => {
            if (m[e.team].columns.some(c => c.libero) || !liberoMayStand(e.team, e.position)) m.refused = true;
            else column(e.team, e.position).libero = true;
        },
        sub: e => {
            const team = m[e.team], c = column(e.team, e.position);
            if (c.libero) { // 19.3.2.1, 19.3.2.2: only the player they replaced comes back, and it is no substitution
                if (starterOrSub(c) === e.player) c.libero = false; else m.refused = true;
                return;
            }
            const back = c.sub && !c.back && c.starter === e.player;       // 15.6.1
            const fresh = !c.sub && !team.columns.some(x => x.starter === e.player || x.sub === e.player); // 15.6.2
            if (!(back || fresh) || team.entries >= substitutions) { m.refused = true; return; }
            team.entries++;
            if (back) c.back = true; else c.sub = e.player;
        }
    };

    newSet();
    for (const e of events) {
        m.refused = false;
        happens[e.what](e);
        for (const t of ['A', 'B']) {
            m[t].columns.forEach((_, i) => { if (!liberoMayStand(t, i + 1)) column(t, i + 1).libero = false; });
        }
    }

    const lead = Math.max(m.A.points, m.B.points);
    return {
        refused: m.refused,
        started: m.started,
        tossDue: m.started && m.serving === null,
        changeDue: !m.winner && lastSet() && !m.changed && lead >= Math.ceil(decider / 2),
        state: {
            set: m.done.length + (m.winner ? 0 : 1), left: m.left, serving: m.started ? m.serving : null, winner: m.winner,
            done: m.done, rallies: m.winner ? [] : m.rallies,
            // Not a FIVB rule: a competition may have them at 8 and 16, never in the deciding set.
            technical: technical && !(m.done.length + (m.winner ? 0 : 1) === sets) ? [8, 16].filter(n => n < points && lead >= n) : [],
            ...Object.fromEntries(['A', 'B'].map(t => [t, {
                points: m[t].points, sets: m.won[t], timeouts: m[t].timeouts, entries: m[t].entries,
                court: m[t].columns.map((_, i) => onCourt(t, i + 1))
            }]))
        }
    };
}

// The app's undo takes back the last of these. Lineups, the toss and the court change after it go with it;
// the swap button only says where the teams stand, so it stays.
const STEPS = ['point', 'penalty', 'delay', 'timeout', 'serve', 'libero', 'sub'];
export const canUndo = events => events.some(e => STEPS.includes(e.what));
export function undo(events) {
    const last = events.findLastIndex(e => STEPS.includes(e.what));
    return [...events.slice(0, last), ...events.slice(last + 1).filter(e => e.what === 'swap')];
}
