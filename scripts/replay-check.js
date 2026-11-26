'use strict';
// Replay our bot on real games: rebuild, turn by turn, the observation our bot got on meow.tel,
// feed it to the bot version that played, and check that it decides what it decided live.
// A decision that differs means the observation we rebuild (= what our simulator would give)
// differs from the real one somewhere: field shapes, event timing, vision, bell, ...
//
// usage: node scripts/replay-check.js [--logs dir[,dir]] [--examples N] [--json file] [--versions file]
//   --versions  write which of our versions played each house (house id -> v1|v2|v3) to this file
//
// Most of an observation is in the log (positions, facing, stamina, cheese, events, score). The
// rest is rebuilt from the best evidence the log has, and the comments say how:
//   - what each animal sees: the vision models measured in docs/SIM_FIDELITY.md (the sim's);
//     whether our cat saw the mouse (a mouse on a table is seen only sometimes) comes from its debug;
//   - the bell: exact where our mouse's debug shows a new loudest reading, otherwise the true
//     distance (the real reading is noisy, see SIM_FIDELITY.md); null when our debug says the cat
//     was not heard;
//   - heavy: our debug says "heavy turn", or a move that should have worked did not;
//   - scent: rebuilt from the mouse's path with the fitted model (x0.86 per turn, smell range 2).

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadLiveLegs } = require('./replay-stats.js');
const { Grid, hasLineOfSight } = require('../sim/grid.mjs');
const { catVisibleKeys, mouseVisibleKeys } = require('../sim/engine.mjs');

const REPO = path.join(__dirname, '..');
const STEP = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
// Scent model used to rebuild what the cat smells (fitted in docs/SIM_FIDELITY.md, see fitScent).
const SCENT = { kind: 'exp', rate: 0.86, range: 2, walls: false };
const CAT_NEAR = 1.5;       // measured

const moveOf = (a) => (!a ? 'STAY' : typeof a === 'string' ? a : a.move || 'STAY');
const round1 = (v) => Math.round(v * 10) / 10;

const VERSIONS = ['v1', 'v2', 'v3'];

const TIE = 0.01; // agreement gap under which two versions are a tie (v2 and v3 differ only rarely)

/**
 * Which of our frozen versions played a house: the one that best reproduces our mouse's live
 * decisions there (v2 and v3 have the same cat, so the mouse leg is what tells them apart).
 * The download folder is only a hint: games in replays/live predate v3; replays/live-v3 is
 * mostly v3 but also holds v1 games (e.g. 8cb402876496: v1 reproduces 98.8%, v3 36%).
 * A near-tie goes to the version of the folder's era.
 * @param {(leg) => boolean} isOld  true for a game from before v3 existed
 */
function identifyVersions(legs, isOld) {
  const byHouse = new Map();
  for (const leg of legs.filter((l) => l.us === 'mouse')) {
    const candidates = isOld(leg) ? ['v1', 'v2'] : VERSIONS;
    const scores = candidates.map((v) => {
      const rows = replayLeg(leg, path.join(REPO, 'sim/bots', `${v}.js`));
      return { v, agree: rows.filter((r) => r.same).length / rows.length };
    }).sort((a, b) => b.agree - a.agree);
    const era = scores.find((x) => x.v === (isOld(leg) ? 'v2' : 'v3'));
    byHouse.set(leg.house, scores[0].agree - era.agree < TIE ? era : scores[0]);
  }
  return byHouse;
}

/** Our mouse's debug at turn t, and the loudest bell it had heard (its "[bell X]"), if printed. */
function mouseDebugAt(leg, t) {
  const d = (leg.turns[t].debug && leg.turns[t].debug.mouse) || '';
  const m = /\[bell ([0-9.]+)/.exec(d);
  return { text: d, loudest: m ? +m[1] : null };
}

/**
 * The bell our mouse heard at turn t (obs built from the state after turn t-1).
 * Our debug tells whether the cat was heard ("cat heard ..."), not heard ("cat tracked/unknown"),
 * and the loudest reading so far: a new loudest value is this turn's exact reading.
 */
function bellAt(leg, t, state, lastLoudest) {
  if (state.mouse.tunnel) return null;
  const { text, loudest } = mouseDebugAt(leg, t);
  if (/\| cat (tracked|unknown)/.test(text)) return null;
  if (loudest !== null && loudest > lastLoudest) return loudest;
  const d = round1(Math.hypot(state.cat.x - state.mouse.x, state.cat.y - state.mouse.y));
  return lastLoudest > 0 ? Math.min(d, lastLoudest) : d;
}

/** Was turn t a heavy turn for our mouse? Our debug says so, or a move that should work did nothing. */
function heavyAt(leg, t, state) {
  const m = state.mouse;
  if (!m.carrying || m.tunnel) return false;
  // "heavy turn, heading to hole" or "dropping cheese: heavy turn with the cat in sight": both prove it.
  if (/heavy turn/.test(mouseDebugAt(leg, t).text)) return true;
  const act = leg.turns[t].actions && leg.turns[t].actions.mouse;
  const move = moveOf(act);
  if (move === 'STAY' || (act && act.drop)) return false;
  const [dx, dy] = STEP[move];
  const after = leg.turns[t].mouse;
  return leg.map.rows[m.y + dy][m.x + dx] !== '#' && after.x === m.x && after.y === m.y && after.carrying;
}

/**
 * Scent strengths the cat smells at the start of turn t: [x, y, strength] within scent.range.
 * kind 'exp': strength = rate^age; 'linear': 1 - age * rate (age 0 = the mouse ended last turn there).
 */
function scentAt(leg, t, lastOn, cat, scent, grid) {
  const out = [];
  for (const [key, leftOn] of lastOn) {
    const x = key % leg.map.width;
    const y = Math.floor(key / leg.map.width);
    if ((x - cat.x) ** 2 + (y - cat.y) ** 2 > scent.range * scent.range) continue;
    if (scent.walls && !hasLineOfSight(grid, cat.x, cat.y, x, y)) continue;
    const age = t - 1 - leftOn;
    const raw = scent.kind === 'exp' ? scent.rate ** age : 1 - age * scent.rate;
    const strength = Math.round(raw * 100) / 100;
    if (strength > 0) out.push([x, y, strength]);
  }
  return out;
}

/** Replays one leg and returns per-turn comparisons. */
function replayLeg(leg, botFile, scent = SCENT) {
  const { createBot } = require(botFile);
  const grid = new Grid(leg.map);
  const act = createBot({ role: leg.us, map: JSON.parse(JSON.stringify(leg.map)), rules: { ...leg.rules } });
  const holeAt = (x, y) => leg.map.holes.findIndex((h) => h.x === x && h.y === y);
  const lastOn = new Map(); // tile key -> last turn the mouse ended its turn there (for scent)
  let loudest = 0;
  const out = [];
  for (let t = 1; t < leg.turns.length; t++) {
    const s = leg.turns[t - 1];
    const live = leg.turns[t].actions && leg.turns[t].actions[leg.us];
    const liveDebug = (leg.turns[t].debug && leg.turns[t].debug[leg.us]) || '';
    const common = {
      turn: t, maxTurns: leg.rules.maxTurns, role: leg.us, score: { ...s.score },
      cheese: s.cheese.map((c) => [...c]), events: (s.events || []).map((e) => ({ ...e })),
    };
    let obs;
    if (leg.us === 'mouse') {
      const tunneling = s.mouse.tunnel ? { to: s.mouse.tunnel.to, turnsLeft: s.mouse.tunnel.left } : null;
      const inHole = tunneling ? null : holeAt(s.mouse.x, s.mouse.y);
      const visibleKeys = tunneling ? [] : mouseVisibleKeys(grid, s.mouse, { mouseViewRange: leg.rules.mouseVisionRange });
      const seesCat = visibleKeys.includes(grid.key(s.cat.x, s.cat.y));
      const bell = bellAt(leg, t, s, loudest);
      if (bell !== null) loudest = Math.max(loudest, bell);
      const prevCat = t >= 2 ? leg.turns[t - 2].cat : s.cat;
      const sprinted = !!(s.actions && s.actions.cat && s.actions.cat.sprint)
        && Math.abs(prevCat.x - s.cat.x) + Math.abs(prevCat.y - s.cat.y) === 2;
      obs = {
        ...common,
        you: { x: s.mouse.x, y: s.mouse.y, carrying: s.mouse.carrying, inHole: inHole >= 0 ? inHole : null, tunneling, heavy: heavyAt(leg, t, s) },
        cat: seesCat ? { ...s.cat } : null,
        bell,
        bellLoud: bell !== null && sprinted,
        visible: visibleKeys.map((k) => [k % leg.map.width, Math.floor(k / leg.map.width)]),
      };
    } else {
      const visibleKeys = catVisibleKeys(grid, s.cat, { catViewRange: leg.rules.catVisionRange, catNearRange: CAT_NEAR });
      // Seen or not: our cat chases exactly when obs.mouse is set (a mouse on a table is seen only sometimes).
      const seen = /^(pounce|intercept|chase)/.test(liveDebug);
      obs = {
        ...common,
        you: { ...s.cat },
        mouse: seen ? { x: s.mouse.x, y: s.mouse.y, carrying: s.mouse.carrying } : null,
        visible: visibleKeys.map((k) => [k % leg.map.width, Math.floor(k / leg.map.width)]),
        scent: scentAt(leg, t, lastOn, s.cat, scent, grid),
      };
    }
    // The mouse marks the tile it ends this turn on (for next turn's scent).
    const after = leg.turns[t].mouse;
    if (!after.tunnel && holeAt(after.x, after.y) < 0) lastOn.set(after.y * leg.map.width + after.x, t);

    const mine = act(JSON.parse(JSON.stringify(obs)));
    out.push({ t, live, liveDebug, mine, same: sameAction(leg.us, live, mine) });
  }
  return out;
}

/** Same decision: same move, and the same sprint / look (cat) or tunnel / drop (mouse). */
function sameAction(role, a, b) {
  if (moveOf(a) !== moveOf(b)) return false;
  const f = (x, k) => (x && typeof x === 'object' ? x[k] : undefined);
  if (role === 'cat') return !!f(a, 'sprint') === !!f(b, 'sprint') && (f(a, 'look') || null) === (f(b, 'look') || null);
  return (f(a, 'tunnel') ?? null) === (f(b, 'tunnel') ?? null) && !!f(a, 'drop') === !!f(b, 'drop');
}

/** First words of a debug line, numbers removed: the kind of decision. */
const kindOf = (d) => (d || '').split(/[|[:(]/)[0].replace(/-?[0-9.,]+/g, '#').trim().slice(0, 40);

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      logs: { type: 'string', default: 'replays/live,replays/live-v3' },
      examples: { type: 'string', default: '8' },
      json: { type: 'string' },
      versions: { type: 'string' },
    },
  });
  const dirs = values.logs.split(',').map((d) => path.resolve(REPO, d));
  const legs = loadLiveLegs(dirs);
  const older = new Set(fs.existsSync(path.join(REPO, 'replays/live')) ? fs.readdirSync(path.join(REPO, 'replays/live')) : []);
  const versions = identifyVersions(legs, (leg) => older.has(leg.file));
  if (values.versions) fs.writeFileSync(values.versions, JSON.stringify(Object.fromEntries([...versions].map(([h, b]) => [h, b.v])), null, 1));

  const summary = {};
  const mismatches = {};
  for (const leg of legs) {
    const version = versions.get(leg.house).v;
    const rows = replayLeg(leg, path.join(REPO, 'sim/bots', `${version}.js`));
    const key = `${version} ${leg.us}`;
    const s = summary[key] || (summary[key] = { legs: 0, turns: 0, same: 0 });
    s.legs++;
    s.turns += rows.length;
    s.same += rows.filter((r) => r.same).length;
    for (const r of rows.filter((x) => !x.same)) {
      const k = `${key} | live: ${kindOf(r.liveDebug)} | replay: ${kindOf(r.mine.debug)}`;
      const m = mismatches[k] || (mismatches[k] = { n: 0, examples: [] });
      m.n++;
      if (m.examples.length < 2) {
        m.examples.push({ file: leg.file, t: r.t, live: r.live, liveDebug: r.liveDebug.slice(0, 150), mine: { move: r.mine.move, sprint: r.mine.sprint, look: r.mine.look, tunnel: r.mine.tunnel, drop: r.mine.drop }, mineDebug: (r.mine.debug || '').slice(0, 150) });
      }
    }
  }
  console.log('decision agreement (replayed obs vs live):');
  for (const [k, s] of Object.entries(summary)) console.log(`  ${k.padEnd(9)} legs ${String(s.legs).padStart(3)}  turns ${String(s.turns).padStart(6)}  same ${(100 * s.same / s.turns).toFixed(1)}%`);
  const top = Object.entries(mismatches).sort((a, b) => b[1].n - a[1].n).slice(0, Number(values.examples));
  console.log('\nmost common disagreements:');
  for (const [k, m] of top) {
    console.log(`  ${String(m.n).padStart(5)}  ${k}`);
    for (const e of m.examples) console.log(`         ${e.file} t${e.t}\n           live  ${JSON.stringify(e.live)} ${e.liveDebug}\n           replay ${JSON.stringify(e.mine)} ${e.mineDebug}`);
  }
  if (values.json) fs.writeFileSync(values.json, JSON.stringify({ summary, mismatches }, null, 1));
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { replayLeg, sameAction, identifyVersions };
