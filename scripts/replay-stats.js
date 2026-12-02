'use strict';
// Sim fidelity: measure, from real meow.tel turn logs, everything a log lets us infer about the
// real game (house layouts, cat stamina, bell noise, heavy turns, tunnels, cheese respawns, how
// each side plays), measure the same things on simulated games of our bot against our reference
// rivals, and print both side by side. A gap = something the simulator gets wrong.
//
// usage: node scripts/replay-stats.js [--logs dir[,dir]] [--bot src/bot.js] [--rivals a,b,c]
//                                      [--houses N] [--seed S] [--md file]
//   --logs    live log folders (default replays/live,replays/live-v3; duplicate files counted once)
//   --houses  simulated houses per rival (default 30; 0 = live only)
//   --md      also write the table as Markdown to this file
//
// Both sides go through the same code: simulated legs are first converted to the live log
// format (see simLegToLog), so a metric can only differ because the games differ.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const REPO = path.join(__dirname, '..');

// ------------------------------------------------------------------ loading

/**
 * One leg in the live log format: { source, house, kind, map, rules, us, opponent, result, turns }.
 * turns[0] is the start state; turns[t] is the state after turn t, with the actions of turn t.
 * `us` is the role our bot played ('cat' | 'mouse').
 */
function loadLiveLegs(dirs) {
  const legs = [];
  const seen = new Set();
  for (const dir of dirs) {
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
      if (seen.has(file)) continue; // the same game downloaded twice
      seen.add(file);
      legs.push(loadLiveLeg(dir, file));
    }
  }
  return legs;
}

/** One live log file `file` in folder `dir`, as a leg (see loadLiveLegs). */
function loadLiveLeg(dir, file) {
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n');
  const head = JSON.parse(lines[0]);
  return {
    source: 'live',
    file,
    house: head.house,
    kind: head.houseType,
    map: head.map,
    rules: head.rules,
    us: head.you,
    opponent: head.you === 'cat' ? head.players.mouse : head.players.cat,
    result: head.result,
    turns: lines.slice(1).map((l) => JSON.parse(l)),
  };
}

/** A simulated leg (sim/engine.mjs records) in the live log format. */
function simLegToLog(leg, house, us, opponent) {
  const state = (s) => ({
    cat: s.cat,
    mouse: {
      x: s.mouse.x, y: s.mouse.y, carrying: s.mouse.carrying,
      tunnel: s.mouse.tunneling ? { to: s.mouse.tunneling.to, left: s.mouse.tunneling.turnsLeft } : null,
    },
    cheese: s.cheese,
  });
  const turns = [{ turn: 0, ...state(leg.start), events: [], score: { cat: 0, mouse: 0 } }];
  for (const r of leg.turns) {
    turns.push({
      turn: r.turn, ...state(r), events: r.events, score: r.score,
      actions: { cat: r.catAction, mouse: r.mouseAction },
      debug: { cat: r.catDebug, mouse: r.mouseDebug },
    });
  }
  const s = leg.stats;
  return {
    source: 'sim',
    house: `sim-${house.index}`,
    kind: house.kind,
    map: house.map,
    rules: { catStaminaMax: house.params.staminaMax, catVisionRange: house.params.catViewRange, mouseVisionRange: house.params.mouseViewRange },
    us,
    opponent,
    result: { score: leg.score, stats: { catches: s.catches, delivered: s.deliveries, dropped: s.drops } },
    turns,
  };
}

/** Plays `houses` houses of our bot against each rival and returns every leg in the log format. */
function simulateLegs({ bot, rivals, houses, seed, kinds }) {
  const { playHouse } = require(path.join(REPO, 'sim/arena.js'));
  const legs = [];
  for (const rival of rivals) {
    const rivalFile = path.join(REPO, 'sim/bots', `${rival}.js`);
    for (let i = 0; i < houses; i++) {
      // Same mix of house kinds as the live logs.
      const kind = kinds[i % kinds.length];
      const r = playHouse({ a: path.resolve(bot), b: rivalFile, seed, kind, strict: false }, i, true);
      legs.push(simLegToLog(r.legs[0], r.house, 'cat', rival));   // leg 1: our bot is the cat
      legs.push(simLegToLog(r.legs[1], r.house, 'mouse', rival)); // leg 2: our bot is the mouse
    }
  }
  return legs;
}

// ------------------------------------------------------------------ small helpers

const STEP = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const tileAt = (map, x, y) => (x < 0 || y < 0 || x >= map.width || y >= map.height ? '#' : map.rows[y][x]);
const isHoleTile = (map, x, y) => tileAt(map, x, y) === 'H';
const walkableForMouse = (map, x, y) => tileAt(map, x, y) !== '#';
const moveOf = (a) => (!a ? 'STAY' : typeof a === 'string' ? a : a.move || 'STAY');
const hidden = (map, m) => m.tunnel !== null || isHoleTile(map, m.x, m.y);

function mean(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN; }
function sd(xs) { const m = mean(xs); return xs.length ? Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) : NaN; }
function quantile(xs, q) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

// ------------------------------------------------------------------ metrics
// Each function reads one leg (log format) and adds samples to `acc`. A comment says how the
// quantity is inferred from what a log shows.

/** House layout as the bots see it. */
function houseMetrics(leg, acc) {
  const { map } = leg;
  let floor = 0;
  let tables = 0;
  for (const row of map.rows) for (const c of row) { if (c === '.' || c === 'T') floor++; if (c === 'T') tables++; }
  acc.push(`${leg.kind}.size`, map.width * map.height);
  acc.push(`${leg.kind}.holes`, map.holes.length);
  acc.push(`${leg.kind}.tables%`, (100 * tables) / floor);
  acc.push(`${leg.kind}.cheeseStart`, leg.turns[0].cheese.length);
  acc.push('cheese on floor (mean)', mean(leg.turns.map((t) => t.cheese.length)));
  acc.push('cat stamina max', leg.rules.catStaminaMax);
  acc.push('cat vision range', leg.rules.catVisionRange);
  acc.push('mouse vision range', leg.rules.mouseVisionRange);
}

/**
 * Cat stamina: on a turn the cat sprinted (2 tiles in a straight line) it pays the sprint cost;
 * on other turns below the max it regenerates. Read from consecutive states.
 */
function staminaMetrics(leg, acc) {
  for (let t = 1; t < leg.turns.length; t++) {
    const a = leg.turns[t - 1].cat;
    const b = leg.turns[t].cat;
    const act = leg.turns[t].actions && leg.turns[t].actions.cat;
    const moved = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (act && act.sprint && moved === 2) acc.push('sprint cost / stamina max', (a.stamina - b.stamina) / leg.rules.catStaminaMax);
    else if (!(act && act.sprint) && a.stamina < leg.rules.catStaminaMax - 1) acc.push('stamina regen per turn', b.stamina - a.stamina);
  }
}

/**
 * Bell noise. Our mouse prints "bell X" = the loudest reading so far, so its first value in a
 * game is one unbiased reading: compare it with the true straight-line distance at that time
 * (the state before the turn). Later increases are biased (they are maxima) and are skipped.
 */
function bellMetrics(leg, acc) {
  if (leg.us !== 'mouse') return;
  for (let t = 1; t < leg.turns.length; t++) {
    const d = leg.turns[t].debug && leg.turns[t].debug.mouse;
    const m = d && /\[bell ([0-9.]+)/.exec(d);
    if (!m || +m[1] === 0) continue;
    const s = leg.turns[t - 1];
    const dist = Math.hypot(s.cat.x - s.mouse.x, s.cat.y - s.mouse.y);
    acc.push('bell reading − distance (first reading)', +m[1] - dist);
    return;
  }
}

/**
 * Heavy turns: a carrying mouse outside a hole that tries to move (or, for our bot, says it is on
 * a heavy turn) and does not move. Moves into walls are not counted.
 */
function heavyMetrics(leg, acc) {
  for (let t = 1; t < leg.turns.length; t++) {
    const before = leg.turns[t - 1].mouse;
    const after = leg.turns[t].mouse;
    if (!before.carrying || hidden(leg.map, before)) continue;
    const act = leg.turns[t].actions && leg.turns[t].actions.mouse;
    const ourDebug = leg.us === 'mouse' && leg.turns[t].debug && leg.turns[t].debug.mouse;
    const said = !!ourDebug && ourDebug.startsWith('heavy turn');
    const move = moveOf(act);
    if (said) { acc.push('heavy turn rate (carrying)', 1); continue; }
    if (move === 'STAY' || (act && act.drop)) continue;
    const [dx, dy] = STEP[move];
    if (!walkableForMouse(leg.map, before.x + dx, before.y + dy)) continue;
    const stuck = after.x === before.x && after.y === before.y && after.carrying;
    acc.push('heavy turn rate (carrying)', stuck ? 1 : 0);
  }
}

/** Tunnel trips: turns from the request to the arrival, per tile of straight-line hole distance. */
function tunnelMetrics(leg, acc) {
  const holes = leg.map.holes;
  for (let t = 1; t < leg.turns.length; t++) {
    const prev = leg.turns[t - 1].mouse;
    const cur = leg.turns[t].mouse;
    if (prev.tunnel || !cur.tunnel) continue; // not the turn a trip starts
    const from = holes.findIndex((h) => h.x === prev.x && h.y === prev.y);
    const to = cur.tunnel.to;
    let end = t + 1;
    while (end < leg.turns.length && leg.turns[end].mouse.tunnel) end++;
    if (from < 0 || end >= leg.turns.length) continue;
    const dist = Math.hypot(holes[from].x - holes[to].x, holes[from].y - holes[to].y);
    acc.push('tunnel turns per tile', (end - t + 1) / dist);
    acc.push('tunnel "left" right after the request / trip turns', cur.tunnel.left / (end - t + 1));
  }
}

/** Cheese respawn: turns from a delivery (or a catch with cheese) to the next cheeseSpawned event. */
function respawnMetrics(leg, acc) {
  const waiting = [];
  for (let t = 1; t < leg.turns.length; t++) {
    const carriedBefore = leg.turns[t - 1].mouse.carrying;
    for (const e of leg.turns[t].events || []) {
      if (e.type === 'delivered' || (e.type === 'caught' && carriedBefore)) waiting.push(t);
      if (e.type === 'cheeseSpawned' && waiting.length) acc.push('cheese respawn delay (turns)', t - waiting.shift());
    }
  }
}

/** How each cat plays: standing still, turning with look, sprinting, sticking to one post. */
function catStyle(leg, acc, who) {
  let still = 0;
  let looks = 0;
  let sprints = 0;
  const visits = new Map();
  const n = leg.turns.length - 1;
  for (let t = 1; t < leg.turns.length; t++) {
    const a = leg.turns[t - 1].cat;
    const b = leg.turns[t].cat;
    const act = leg.turns[t].actions && leg.turns[t].actions.cat;
    if (a.x === b.x && a.y === b.y) still++;
    if (act && act.look) looks++;
    if (act && act.sprint && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 2) sprints++;
    const k = `${b.x},${b.y}`;
    visits.set(k, (visits.get(k) || 0) + 1);
  }
  acc.push(`${who} cat: turns standing still %`, (100 * still) / n);
  acc.push(`${who} cat: turns with look %`, (100 * looks) / n);
  acc.push(`${who} cat: sprints per leg`, sprints);
  acc.push(`${who} cat: share of turns on its favourite tile %`, (100 * Math.max(...visits.values())) / n);
  acc.push(`${who} cat: distinct tiles visited`, visits.size);
}

/** Leg outcome, from the mouse's point of view (who = 'our' / 'rival'). */
function mouseOutcome(leg, acc, who) {
  let hiddenTurns = 0;
  let pickups = 0;
  let drops = 0;
  let deliveries = 0;
  let catches = 0;
  for (let t = 1; t < leg.turns.length; t++) {
    if (hidden(leg.map, leg.turns[t].mouse)) hiddenTurns++;
    for (const e of leg.turns[t].events || []) {
      if (e.type === 'pickup') pickups++;
      if (e.type === 'dropped') drops++;
      if (e.type === 'delivered') deliveries++;
      if (e.type === 'caught') catches++;
    }
  }
  const last = leg.turns[leg.turns.length - 1].score;
  acc.push(`${who} mouse: hidden turns per leg`, hiddenTurns);
  acc.push(`${who} mouse: deliveries per leg`, deliveries);
  acc.push(`${who} mouse: caught per leg`, catches);
  acc.push(`${who} mouse: pickups per leg`, pickups);
  acc.push(`${who} mouse: drops per leg`, drops);
  acc.push(`${who} mouse: points per leg`, last.mouse);
  acc.push(`${who === 'our' ? 'rival' : 'our'} cat: points per leg`, last.cat);
}

/** Our cat's own estimate of the scent decay at the end of the game ("decay X" in its debug). */
function scentMetrics(leg, acc) {
  if (leg.us !== 'cat') return;
  for (let t = leg.turns.length - 1; t > 0; t--) {
    const d = leg.turns[t].debug && leg.turns[t].debug.cat;
    const m = d && /decay ([0-9.]+)/.exec(d);
    if (m) { acc.push('scent decay per turn (our cat\'s estimate)', +m[1]); return; }
  }
}

/** All metrics of a set of legs: { name: number[] }. */
function collect(legs) {
  const samples = {};
  const acc = { push(name, v) { if (Number.isFinite(v)) (samples[name] = samples[name] || []).push(v); } };
  for (const leg of legs) {
    houseMetrics(leg, acc);
    staminaMetrics(leg, acc);
    bellMetrics(leg, acc);
    heavyMetrics(leg, acc);
    tunnelMetrics(leg, acc);
    respawnMetrics(leg, acc);
    scentMetrics(leg, acc);
    if (leg.us === 'mouse') { catStyle(leg, acc, 'rival'); mouseOutcome(leg, acc, 'our'); }
    else { catStyle(leg, acc, 'our'); mouseOutcome(leg, acc, 'rival'); }
  }
  return samples;
}

// ------------------------------------------------------------------ output

function describe(xs) {
  if (!xs || !xs.length) return '—';
  const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
  return `${fmt(mean(xs))} (sd ${fmt(sd(xs))}, ${fmt(quantile(xs, 0.1))}..${fmt(quantile(xs, 0.9))}, n ${xs.length})`;
}

function table(live, sim) {
  const names = [...new Set([...Object.keys(live), ...Object.keys(sim)])].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const rows = names.map((n) => [n, describe(live[n]), describe(sim[n])]);
  return rows;
}

/** Group rows: rules and physics first, then houses, then play style and outcomes. */
function order(name) {
  if (/stamina|sprint cost|regen|vision|bell|heavy|tunnel|respawn|scent/.test(name)) return 0;
  if (/^(cottage|kitchen|pantry|mansion|ranch)\.|cheese/.test(name)) return 1;
  if (/cat:/.test(name)) return 2;
  return 3;
}

function toMarkdown(rows) {
  const lines = ['| Metric | Live (meow.tel logs) | Sim (our bot vs rivals) |', '|---|---|---|'];
  for (const [n, l, s] of rows) lines.push(`| ${n} | ${l} | ${s} |`);
  return lines.join('\n');
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      logs: { type: 'string', default: 'replays/live,replays/live-v3' },
      bot: { type: 'string', default: 'src/bot.js' },
      rivals: { type: 'string', default: 'greedy,camper,juker,timid,v2' },
      houses: { type: 'string', default: '30' },
      seed: { type: 'string', default: '1' },
      md: { type: 'string' },
    },
  });
  const liveLegs = loadLiveLegs(values.logs.split(',').map((d) => path.resolve(REPO, d)));
  const kinds = liveLegs.map((l) => l.kind);
  const houses = Number(values.houses);
  const simLegs = houses > 0
    ? simulateLegs({ bot: values.bot, rivals: values.rivals.split(','), houses, seed: Number(values.seed), kinds })
    : [];
  const rows = table(collect(liveLegs), collect(simLegs));
  const width = Math.max(...rows.map((r) => r[0].length));
  console.log(`live legs ${liveLegs.length}, sim legs ${simLegs.length}`);
  console.log(`${'metric'.padEnd(width)} | live | sim`);
  for (const [n, l, s] of rows) console.log(`${n.padEnd(width)} | ${l} | ${s}`);
  if (values.md) fs.writeFileSync(values.md, `${toMarkdown(rows)}\n`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { loadLiveLegs, loadLiveLeg, simLegToLog, simulateLegs, collect, table, toMarkdown };
