// Mimics the site's upload check: load the bot like the site does (a sandbox
// with no require / process), then play a few dozen turns in each role on a few
// small houses with synthetic but type-correct observations. Fails (exit code 1)
// on a crash, an invalid action, or a time limit broken.
//
// Usage: node scripts/check.js src/bot.js
//
// The "world" here is deliberately simple (random cat / mouse, scripted events):
// it exercises every observation shape, it does not judge play quality.
// That is the simulator's job (sim/).

'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const RULES = {
  maxTurns: 400, catchPoints: 3, cheesePoints: 3, hidingTaxEvery: 15,
  botTimeMs: 50, gameTimeMs: 5000, initTimeMs: 500, debugMaxChars: 200, debugMaxTiles: 50,
};
const TURNS_PER_ROLE = 40;
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const VERBOSE = process.argv.includes('--verbose'); // print every action

// ------------------------------------------------------------------ loading

/** Evaluate the bot file in a fresh sandbox, like the site: no require, no process, seeded Math.random. */
function loadCreateBot(file, seed = 1) {
  const code = fs.readFileSync(file, 'utf8');
  const lines = [];
  const context = vm.createContext({
    console: { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) },
  });
  vm.runInContext(`Math.random = (${mulberry32.toString()})(${seed});`, context);
  vm.runInContext(code, context, { filename: file, timeout: 1000 });
  if (typeof context.createBot !== 'function') throw new Error('the file does not define a global function createBot(setup)');
  return context.createBot;
}

function mulberry32(a) {
  return function random() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ validation

/** Returns an error string, or '' if the action is valid for this role. */
function actionError(action, role, setup, inHole) {
  const moves = ['N', 'S', 'E', 'W', 'STAY'];
  if (typeof action === 'string') return moves.includes(action) ? '' : `bad move string ${JSON.stringify(action)}`;
  if (!action || typeof action !== 'object') return `action is not a string or object: ${JSON.stringify(action)}`;
  if (!moves.includes(action.move)) return `bad move ${JSON.stringify(action.move)}`;
  if (action.sprint !== undefined && typeof action.sprint !== 'boolean') return 'sprint must be boolean';
  if (action.look !== undefined && !['N', 'S', 'E', 'W'].includes(action.look)) return `bad look ${action.look}`;
  if (action.drop !== undefined && typeof action.drop !== 'boolean') return 'drop must be boolean';
  if (action.tunnel !== undefined) {
    if (role !== 'mouse') return 'the cat cannot tunnel';
    if (!Number.isInteger(action.tunnel) || !setup.map.holes[action.tunnel]) return `bad tunnel ${action.tunnel}`;
    if (inHole === null) return 'tunnel asked outside a hole';
  }
  if (role === 'cat' && action.drop) return 'the cat cannot drop';
  if (action.debug !== undefined) {
    if (typeof action.debug !== 'string') return 'debug must be a string';
    if (action.debug.length > setup.rules.debugMaxChars) return `debug longer than ${setup.rules.debugMaxChars}`;
  }
  if (action.debugTiles !== undefined) {
    if (!Array.isArray(action.debugTiles)) return 'debugTiles must be an array';
    if (action.debugTiles.length > setup.rules.debugMaxTiles) return `more than ${setup.rules.debugMaxTiles} debugTiles`;
    for (const t of action.debugTiles) {
      if (!Array.isArray(t) || t.length !== 3 || !t.every(Number.isFinite)) return `bad debug tile ${JSON.stringify(t)}`;
    }
  }
  // The bot's own safety net: valid for the site, but it means our code threw.
  if (typeof action.debug === 'string' && /^(error, staying|setup failed)/.test(action.debug)) return `internal error: ${action.debug}`;
  return '';
}

// ------------------------------------------------------------------ houses

/** Turns a picture into a map: 'H' tiles become holes, their entrance is the one walkable neighbour. */
function mapFromRows(rows) {
  const holes = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== 'H') return;
    for (const [dx, dy] of Object.values(DIRS)) {
      const c = (rows[y + dy] || '')[x + dx];
      if (c === '.' || c === 'T') { holes.push({ x, y, entrance: { x: x + dx, y: y + dy } }); break; }
    }
  }));
  return { width: rows[0].length, height: rows.length, rows, holes };
}

/** A 41x31 mansion: pillars every other tile (always connected), tables, holes along the border. */
function bigHouse() {
  const W = 41;
  const H = 31;
  const rows = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) {
      const border = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      if (border) row += y === 0 && x % 8 === 4 ? 'H' : y === H - 1 && x % 10 === 5 ? 'H' : '#';
      else if (x % 4 === 2 && y % 4 === 2) row += '#';
      else if ((x * 7 + y * 3) % 23 === 0) row += 'T';
      else row += '.';
    }
    rows.push(row);
  }
  return mapFromRows(rows);
}

const HOUSES = {
  cottage: mapFromRows([
    '###H#######',
    '#.........#',
    '#..T...#..#',
    'H..#...#..#',
    '#..#.T....H',
    '#.........#',
    '#####H#####',
  ]),
  corridor: mapFromRows([
    '#H##########H#',
    '#............#',
    '#.##########.#',
    '#............#',
    '######H#######',
  ]),
  mansion: bigHouse(),
};

// ------------------------------------------------------------------ tiny world

function walkable(map, x, y) {
  const c = (map.rows[y] || '')[x];
  return c === '.' || c === 'T';
}
function floorTiles(map) {
  const out = [];
  map.rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '.' || c === 'T') out.push([x, y]); }));
  return out;
}
function near(a, b, r) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= r; }
function tilesAround(map, p, r) { return floorTiles(map).filter((t) => near(t, p, r)); }
function randomStep(map, p, rand) {
  const d = Object.values(DIRS)[Math.floor(rand() * 4)];
  return walkable(map, p[0] + d[0], p[1] + d[1]) ? [p[0] + d[0], p[1] + d[1]] : p;
}

/** Events the check injects on fixed turns, so every event shape reaches the bot. */
function scriptedEvents(turn, map, cheese) {
  const c = cheese[0] || [1, 1];
  switch (turn % 12) {
    case 3: return [{ type: 'caught', x: c[0], y: c[1], respawnHole: turn % map.holes.length }];
    case 5: return [{ type: 'pickup', x: c[0], y: c[1] }];
    case 7: return [{ type: 'dropped', x: c[0], y: c[1] }];
    case 9: return [{ type: 'delivered', hole: (turn + 1) % map.holes.length }, { type: 'cheeseSpawned' }];
    case 11: return [{ type: 'hidingTax' }];
    default: return [];
  }
}

function playCat(createBot, map, rand) {
  const floor = floorTiles(map);
  const setup = { role: 'cat', map, rules: RULES };
  const t0 = performance.now();
  const act = createBot(setup);
  const initMs = performance.now() - t0;

  const cat = { x: floor[0][0], y: floor[0][1], facing: 'N', stamina: 10 };
  let mouse = floor[floor.length - 1];
  const trail = [];
  const cheese = [floor[Math.floor(floor.length / 2)], floor[Math.floor(floor.length / 3)]];
  const times = [];
  for (let turn = 1; turn <= TURNS_PER_ROLE; turn++) {
    mouse = randomStep(map, mouse, rand);
    trail.unshift([mouse[0], mouse[1], turn]);
    const seen = near(mouse, [cat.x, cat.y], 4) && turn % 5 !== 0;
    const obs = {
      turn, maxTurns: RULES.maxTurns, role: 'cat', score: { cat: 0, mouse: 0 },
      you: { ...cat },
      mouse: seen ? { x: mouse[0], y: mouse[1], carrying: turn % 2 === 0 } : null,
      visible: tilesAround(map, [cat.x, cat.y], 4),
      scent: trail.filter((t) => near(t, [cat.x, cat.y], 3) && turn - t[2] < 10).map((t) => [t[0], t[1], 1 - (turn - t[2]) / 10]),
      cheese,
      events: scriptedEvents(turn, map, cheese),
    };
    const s = performance.now();
    const action = act(obs);
    times.push(performance.now() - s);
    if (process.env.CHECK_VERBOSE) console.log('  cat', turn, JSON.stringify(action.debug));
    if (VERBOSE) console.log(`  cat   t${turn} at ${cat.x},${cat.y} mouse ${obs.mouse ? mouse : "-"} ${JSON.stringify(action)}`);
    const err = actionError(action, 'cat', setup, null);
    if (err) throw new Error(`cat turn ${turn}: ${err}`);

    // Apply the move (sprint = 2 tiles if both free and stamina allows).
    const move = typeof action === 'string' ? action : action.move;
    if (move !== 'STAY') {
      const [dx, dy] = DIRS[move];
      const steps = action.sprint && cat.stamina >= 3 ? 2 : 1;
      for (let k = 0; k < steps && walkable(map, cat.x + dx, cat.y + dy); k++) { cat.x += dx; cat.y += dy; }
      cat.facing = move;
      cat.stamina = steps === 2 ? cat.stamina - 3 : Math.min(10, cat.stamina + 1);
    }
    if (action.look) cat.facing = action.look;
  }
  return { initMs, times };
}

function playMouse(createBot, map, rand) {
  const floor = floorTiles(map);
  const setup = { role: 'mouse', map, rules: RULES };
  const t0 = performance.now();
  const act = createBot(setup);
  const initMs = performance.now() - t0;

  const holeAt = (h) => [map.holes[h].x, map.holes[h].y];
  // Start inside a tunnel, so the tunneling shape is always exercised.
  const me = { pos: holeAt(0), inHole: null, tunneling: { to: 1 % map.holes.length, turnsLeft: 2 }, carrying: false };
  let cat = floor[Math.floor(floor.length / 2)];
  let cheese = [floor[1], floor[floor.length - 2]];
  const times = [];
  for (let turn = 1; turn <= TURNS_PER_ROLE; turn++) {
    cat = randomStep(map, cat, rand);
    const dist = Math.hypot(cat[0] - me.pos[0], cat[1] - me.pos[1]);
    const inTunnel = !!me.tunneling;
    const obs = {
      turn, maxTurns: RULES.maxTurns, role: 'mouse', score: { cat: 0, mouse: 0 },
      you: {
        x: me.pos[0], y: me.pos[1], carrying: me.carrying, inHole: me.inHole,
        tunneling: me.tunneling ? { ...me.tunneling } : null, heavy: me.carrying && rand() < 0.3,
      },
      cat: !inTunnel && dist <= 3 ? { x: cat[0], y: cat[1], facing: 'W', stamina: 6 } : null,
      bell: !inTunnel && dist <= 7 ? Math.round((dist + rand() - 0.5) * 10) / 10 : null,
      bellLoud: turn % 9 === 0,
      visible: inTunnel ? [] : tilesAround(map, me.pos, 3),
      cheese,
      events: scriptedEvents(turn, map, cheese),
    };
    const s = performance.now();
    const action = act(obs);
    times.push(performance.now() - s);
    if (process.env.CHECK_VERBOSE) console.log('  mouse', turn, JSON.stringify(action.debug));
    if (VERBOSE) console.log(`  mouse t${turn} ${JSON.stringify(action)}`);
    const err = actionError(action, 'mouse', setup, me.inHole);
    if (err) throw new Error(`mouse turn ${turn}: ${err}`);

    // Apply the action to our tiny world.
    if (me.tunneling) {
      if (--me.tunneling.turnsLeft <= 0) { me.inHole = me.tunneling.to; me.pos = holeAt(me.inHole); me.tunneling = null; }
      continue;
    }
    if (typeof action === 'object' && action.tunnel !== undefined && me.inHole !== null) {
      me.tunneling = { to: action.tunnel, turnsLeft: 3 };
      me.inHole = null;
      continue;
    }
    if (typeof action === 'object' && action.drop && me.carrying && me.inHole === null) {
      me.carrying = false;
      cheese = [...cheese, me.pos];
      continue;
    }
    const move = typeof action === 'string' ? action : action.move;
    if (move === 'STAY' || obs.you.heavy) continue;
    const next = [me.pos[0] + DIRS[move][0], me.pos[1] + DIRS[move][1]];
    const hole = map.holes.findIndex((h) => h.x === next[0] && h.y === next[1]);
    if (hole >= 0) { me.pos = next; me.inHole = hole; me.carrying = false; continue; }
    if (!walkable(map, next[0], next[1])) continue;
    me.pos = next;
    me.inHole = null;
    const c = cheese.findIndex((t) => t[0] === next[0] && t[1] === next[1]);
    if (c >= 0 && !me.carrying) { me.carrying = true; cheese = cheese.filter((_, i) => i !== c); }
    if (cheese.length === 0) cheese = [floor[(turn * 7) % floor.length]];
  }
  return { initMs, times };
}

// ------------------------------------------------------------------ main

function main() {
  const file = process.argv[2] || 'src/bot.js';
  let failed = false;
  let createBot;
  try {
    createBot = loadCreateBot(file);
  } catch (err) {
    console.error(`FAIL loading ${file}: ${err.message}`);
    process.exit(1);
  }

  for (const [name, map] of Object.entries(HOUSES)) {
    for (const role of ['cat', 'mouse']) {
      const rand = mulberry32(name.length * 31 + role.length);
      try {
        const { initMs, times } = role === 'cat' ? playCat(createBot, map, rand) : playMouse(createBot, map, rand);
        const max = Math.max(...times);
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        const problems = [];
        if (initMs > RULES.initTimeMs) problems.push(`createBot took ${initMs.toFixed(1)} ms`);
        if (max > RULES.botTimeMs) problems.push(`an act took ${max.toFixed(1)} ms`);
        const status = problems.length ? 'FAIL' : 'ok  ';
        if (problems.length) failed = true;
        console.log(`${status} ${name.padEnd(9)} ${map.width}x${map.height} ${role.padEnd(5)} `
          + `init ${initMs.toFixed(2)} ms, act avg ${avg.toFixed(3)} ms, max ${max.toFixed(3)} ms ${problems.join('; ')}`);
      } catch (err) {
        failed = true;
        console.log(`FAIL ${name} ${role}: ${err.message}`);
      }
    }
  }
  console.log(failed ? 'check FAILED' : 'check passed');
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main();

module.exports = { actionError, mapFromRows, loadCreateBot };
