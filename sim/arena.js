#!/usr/bin/env node
'use strict';
// Arena: plays bot A against bot B on N random houses, both legs per house, and prints
// how A did. Leg 1 = A cat vs B mouse, leg 2 = B cat vs A mouse, on the same house with the
// same engine seed. Match score = cat points + mouse points, like the real ladder.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { HOUSE_KINDS } = require('./params.mjs');
const { runLeg } = require('./engine.mjs');
const { makeHouse, botSeed, matchPoints, ArenaTally } = require('./match.mjs');
const { loadBot } = require('./loadBot');

const USAGE = `Usage: node sim/arena.js [options]
  --a <file>        bot A (default src/bot.js)
  --b <file>        bot B (default sim/bots/greedy.js)
  --houses <n>      number of houses, each played in both legs (default 100)
  --seed <n>        base seed (default 1)
  --kind <kind>     only this house kind: ${HOUSE_KINDS.join(' | ')}
  --json            print the summary as JSON
  --strict          interrupt bot calls that run past 50 ms (slower: ~0.1 ms extra per call)
                    In every mode a leg with a timeout is played again (at most twice) and the first run
                    without one counts: a pause of the machine moves, a slow bot times out every run.
  --show <i>        play only house i and print ASCII frames
      --leg <1|2>   which leg to show (default 1)
      --from <t>    first turn to show (default 1)
      --frames <n>  how many turns to show (default 8)
  --dump <file>     play only one house (--show index, or --house <i>, default 0) and write
                    both legs' turn records as JSON`;

// ------------------------------------------------------------------ playing

/**
 * A full garbage collection between legs, for --strict. The arena plays every leg in one process, so the heap
 * fills with the bots of finished legs and a major collection (44.6 ms measured on seed 5813) can land inside
 * any act and turn it into a timeout on either side, at random (the v11 mirror got 3 and 1 in two runs). On the
 * site each match runs on its own. Collecting between legs keeps those pauses out of the timed calls.
 * Uses `gc` if node was started with --expose-gc, else enables it through V8 flags; null if neither works.
 */
const collectGarbage = (() => {
  if (typeof global.gc === 'function') return global.gc;
  try {
    require('node:v8').setFlagsFromString('--expose-gc');
    return require('node:vm').runInNewContext('gc');
  } catch {
    return null;
  }
})();

// How many times a leg with a timeout is played again (see untilNoTimeout).
const TIMEOUT_REPLAYS = 2;

/**
 * Plays a leg with `playOnce()` and, while the run has a timeout, plays it again (same house, seeds and bots),
 * at most TIMEOUT_REPLAYS times. The first run without a timeout counts; if every run has one, the last counts.
 * Why: this desktop sometimes pauses the whole process for 50 ms or more, and a pause inside any act turns it
 * into a timeout for whichever bot was playing. Measured: one or two legs in 200 per run, on either side, a
 * different house and turn every run, and the same leg replayed is clean (docs/EXPERIMENTS.md, v12 "Per-turn
 * time"). A bot that is really too slow is slow on every run, so its timeouts stay. The returned run keeps the
 * timeouts of the runs played again in `replayedTimeouts`, and the arena lists them.
 */
function untilNoTimeout(playOnce) {
  const replayedTimeouts = [];
  let leg = playOnce();
  while (leg.stats.timeouts.cat + leg.stats.timeouts.mouse > 0 && replayedTimeouts.length < TIMEOUT_REPLAYS) {
    replayedTimeouts.push(leg.stats.timeoutCalls);
    leg = playOnce();
  }
  leg.replayedTimeouts = replayedTimeouts;
  return leg;
}

function playLeg(opts, house, catFile, mouseFile, legNumber, record) {
  return untilNoTimeout(() => {
    if (opts.strict && collectGarbage) collectGarbage();
    return runLeg({
      map: house.map,
      params: house.params,
      seed: house.legSeed,
      catCreate: loadBot(catFile, { seed: botSeed(house, legNumber, 'cat'), hardTimeout: opts.strict }),
      mouseCreate: loadBot(mouseFile, { seed: botSeed(house, legNumber, 'mouse'), hardTimeout: opts.strict }),
      record,
    });
  });
}

/** Both legs on one house. Returns the legs plus A's and B's match points. */
function playHouse(opts, index, record = false) {
  const house = makeHouse(opts.seed, index, opts.kind);
  const leg1 = playLeg(opts, house, opts.a, opts.b, 1, record); // A is the cat
  const leg2 = playLeg(opts, house, opts.b, opts.a, 2, record); // A is the mouse
  return { house, legs: [leg1, leg2], ...matchPoints(leg1, leg2) };
}

// ------------------------------------------------------------------ stats

function runArena(opts) {
  const started = Date.now();
  const tally = new ArenaTally();
  for (let i = 0; i < opts.houses; i++) {
    const result = playHouse(opts, i);
    tally.addHouse(result.house, result.legs);
  }
  const s = tally.summary();
  return {
    a: opts.a, b: opts.b, houses: opts.houses, seed: opts.seed, kind: opts.kind || 'all',
    wins: s.wins, draws: s.draws, losses: s.losses,
    diff: s.diff,
    sideA: s.sideA,
    sideB: s.sideB,
    kinds: s.kinds,
    errorSamples: s.errorSamples,
    timeoutSamples: s.timeoutSamples,
    replays: s.replays,
    replaySamples: s.replaySamples,
    seconds: (Date.now() - started) / 1000,
  };
}

// ------------------------------------------------------------------ output

const fmt = (v, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : String(v));
const signed = (v) => (v >= 0 ? '+' : '') + fmt(v);

function formatSummary(s) {
  const legs = s.houses; // each side plays each role once per house
  const row = (label, va, vb) => `  ${label.padEnd(26)}${String(va).padStart(10)}${String(vb).padStart(10)}`;
  const lines = [
    `A = ${s.a}`,
    `B = ${s.b}`,
    `${s.houses} houses x 2 legs, seed ${s.seed}, kind ${s.kind}, ${fmt(s.seconds, 1)} s`,
    '',
    `A vs B: ${s.wins} W / ${s.draws} D / ${s.losses} L   mean diff ${signed(s.diff.mean)} ± ${fmt(s.diff.ci95)} (95% CI)`,
    '',
    row('', 'A', 'B'),
    row('match points / house', fmt(s.sideA.meanPoints), fmt(s.sideB.meanPoints)),
    row('catches / leg (as cat)', fmt(s.sideA.catches / legs), fmt(s.sideB.catches / legs)),
    row('deliveries / leg (mouse)', fmt(s.sideA.deliveries / legs), fmt(s.sideB.deliveries / legs)),
    row('hiding tax paid / leg', fmt(s.sideA.hidingTaxPaid / legs), fmt(s.sideB.hidingTaxPaid / legs)),
    row('ms / turn', fmt(s.sideA.msPerTurn, 3), fmt(s.sideB.msPerTurn, 3)),
    row('errors', s.sideA.errors, s.sideB.errors),
    row('timeouts', s.sideA.timeouts, s.sideB.timeouts),
    row('invalid actions', s.sideA.invalid, s.sideB.invalid),
    row('legs out of time', s.sideA.outOfTime, s.sideB.outOfTime),
    `  legs played again after a timeout: ${s.replays} (the first run without one counts)`,
    '',
    'By kind (A - B):',
    ...Object.entries(s.kinds).map(([kind, k]) => `  ${kind.padEnd(8)} n=${String(k.houses).padEnd(4)} ${signed(k.mean)} ± ${fmt(k.ci95)}`),
  ];
  if (s.errorSamples.length) lines.push('', 'First errors:', ...s.errorSamples.map((e) => `  ${e}`));
  if (s.timeoutSamples && s.timeoutSamples.length) lines.push('', 'First timeouts:', ...s.timeoutSamples.map((e) => `  ${e}`));
  if (s.replaySamples && s.replaySamples.length) {
    lines.push('', 'Timeouts in runs that were played again:', ...s.replaySamples.map((e) => `  ${e}`));
  }
  return lines.join('\n');
}

/**
 * ASCII frame of one turn record: C cat, M mouse (m when inside a hole or tunnel),
 * * cheese, the rest is the map. Shows the state at the END of that turn.
 */
function renderTurn(map, rec) {
  const cells = map.rows.map((row) => row.split(''));
  for (const [x, y] of rec.cheese) cells[y][x] = '*';
  const hidden = rec.mouse.inHole !== null || rec.mouse.tunneling;
  cells[rec.mouse.y][rec.mouse.x] = hidden ? 'm' : 'M';
  cells[rec.cat.y][rec.cat.x] = 'C';
  const action = (a) => JSON.stringify(a);
  const info = [
    `turn ${rec.turn}  score cat ${rec.score.cat} mouse ${rec.score.mouse}`
      + `  cat facing ${rec.cat.facing} stamina ${rec.cat.stamina}`
      + `  mouse${rec.mouse.carrying ? ' carrying' : ''}${rec.mouse.tunneling ? ` tunneling->${rec.mouse.tunneling.to} (${rec.mouse.tunneling.turnsLeft})` : ''}`,
    `  cat   ${action(rec.catAction)} ${rec.catStatus}${rec.catSawMouse ? ' (sees mouse)' : ''}  ${rec.catDebug || ''}`,
    `  mouse ${action(rec.mouseAction)} ${rec.mouseStatus}${rec.heavy ? ' (heavy)' : ''} bell=${rec.bell}  ${rec.mouseDebug || ''}`,
  ];
  if (rec.events.length) info.push(`  events ${JSON.stringify(rec.events)}`);
  return [...cells.map((r) => r.join('')), ...info].join('\n');
}

function showHouse(opts) {
  const { house, legs, aPoints, bPoints } = playHouse(opts, opts.show, true);
  const leg = legs[opts.leg - 1];
  const p = house.params;
  const out = [
    `house ${opts.show} (${house.kind}, ${house.map.width}x${house.map.height}, ${house.map.holes.length} holes)  `
      + `leg ${opts.leg}: cat=${opts.leg === 1 ? 'A' : 'B'}  final ${JSON.stringify(leg.score)}  match A ${aPoints} - B ${bPoints}`,
    `params ${JSON.stringify(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(fmt(v))])))}`,
    '',
  ];
  for (const rec of leg.turns.slice(opts.from - 1, opts.from - 1 + opts.frames)) out.push(renderTurn(house.map, rec), '');
  return out.join('\n');
}

function dumpHouse(opts) {
  const index = opts.show ?? opts.house;
  const { house, legs } = playHouse(opts, index, true);
  const data = {
    house: index, kind: house.kind, seed: opts.seed, a: opts.a, b: opts.b,
    map: house.map, params: house.params,
    legs: legs.map((leg, i) => ({ leg: i + 1, cat: i === 0 ? 'A' : 'B', ...leg })),
  };
  fs.mkdirSync(path.dirname(path.resolve(opts.dump)), { recursive: true });
  fs.writeFileSync(opts.dump, JSON.stringify(data));
  return `wrote ${opts.dump} (house ${index}, ${house.kind}, 2 legs, ${legs[0].turns.length + legs[1].turns.length} turns)`;
}

// ------------------------------------------------------------------ CLI

function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      a: { type: 'string', default: 'src/bot.js' },
      b: { type: 'string', default: 'sim/bots/greedy.js' },
      houses: { type: 'string', default: '100' },
      seed: { type: 'string', default: '1' },
      kind: { type: 'string' },
      json: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      show: { type: 'string' },
      leg: { type: 'string', default: '1' },
      from: { type: 'string', default: '1' },
      frames: { type: 'string', default: '8' },
      dump: { type: 'string' },
      house: { type: 'string', default: '0' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const toInt = (name, v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a non-negative integer, got "${v}"`);
    return n;
  };
  if (values.kind && !HOUSE_KINDS.includes(values.kind)) throw new Error(`--kind must be one of ${HOUSE_KINDS.join(', ')}`);
  return {
    a: path.resolve(values.a),
    b: path.resolve(values.b),
    houses: Math.max(1, toInt('houses', values.houses)),
    seed: toInt('seed', values.seed),
    kind: values.kind,
    json: values.json,
    strict: values.strict,
    show: values.show === undefined ? undefined : toInt('show', values.show),
    leg: values.leg === '2' ? 2 : 1,
    from: Math.max(1, toInt('from', values.from)),
    frames: toInt('frames', values.frames),
    dump: values.dump,
    house: toInt('house', values.house),
    help: values.help,
  };
}

function main(argv) {
  const opts = parseCli(argv);
  if (opts.help) return USAGE;
  if (opts.dump) return dumpHouse(opts);
  if (opts.show !== undefined) return showHouse(opts);
  const summary = runArena(opts);
  // Show paths relative to the repo in the report; they are absolute internally.
  const shortPath = (p) => path.relative(process.cwd(), p).split(path.sep).join('/') || p;
  summary.a = shortPath(summary.a);
  summary.b = shortPath(summary.b);
  return opts.json ? JSON.stringify(summary, null, 2) : formatSummary(summary);
}

if (require.main === module) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (err) {
    console.error(`arena: ${err.message}\n\n${USAGE}`);
    process.exitCode = 1;
  }
}

module.exports = { runArena, playHouse, untilNoTimeout, formatSummary, renderTurn, main };
