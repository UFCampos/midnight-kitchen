'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRng, hashSeed } = require('../sim/rng.mjs');
const { HOUSE_KINDS, LAYOUT_RANGES } = require('../sim/params.mjs');
const { generateHouse, buildMap, validateMap } = require('../sim/mapgen.mjs');
const { runLeg, normalizeAction, DEFAULT_RULES } = require('../sim/engine.mjs');
const { loadBot } = require('../sim/loadBot');
const { runArena, untilNoTimeout } = require('../sim/arena');

// ------------------------------------------------------------------ helpers

// Hole 0 at (1,0) with entrance (1,1); hole 1 at (7,4) with entrance (7,3).
const ROOM = buildMap([
  '#H#######',
  '#.......#',
  '#.......#',
  '#.......#',
  '#######H#',
]);

/** Fixed, deterministic parameters so each test controls exactly one mechanic. */
function testParams(overrides = {}) {
  return {
    catViewRange: 5, catNearRange: 1.5, mouseViewRange: 4, tableSpotChance: 0,
    scentKeep: 0.9, smellRange: 3, bellRange: 100, bellNoise: 0, sprintBellBonus: 2,
    staminaMax: 10, sprintCost: 3, staminaRegen: 1, heavyChance: 0,
    tunnelTurnsPerTile: 0.5, cheeseCount: 1, cheeseRespawnDelay: 5,
    ...overrides,
  };
}

/** A bot that plays a fixed list of actions (then STAY) and keeps every observation. */
function scripted(actions) {
  const seen = [];
  const create = () => (obs) => {
    seen.push(obs);
    return actions[obs.turn - 1] ?? 'STAY';
  };
  create.seen = seen;
  return create;
}

function play({ cat = [], mouse = [], start, params, maxTurns, map = ROOM, rules }) {
  const catBot = scripted(cat);
  const mouseBot = scripted(mouse);
  const result = runLeg({
    map, params: testParams(params), catCreate: catBot, mouseCreate: mouseBot,
    seed: 1, maxTurns: maxTurns ?? Math.max(cat.length, mouse.length, 1), rules,
    start: { cheese: [], ...start },
  });
  return { ...result, catObs: catBot.seen, mouseObs: mouseBot.seen };
}

const eventsOf = (result, turn) => result.turns[turn - 1].events;
const typesOf = (result, turn) => eventsOf(result, turn).map((e) => e.type);

// ------------------------------------------------------------------ rng

test('rng: same seed, same stream; hashSeed separates parts', () => {
  const a = createRng(42);
  const b = createRng(42);
  for (let i = 0; i < 5; i++) assert.equal(a.next(), b.next());
  assert.notEqual(hashSeed(1, 23), hashSeed(12, 3));
  const r = createRng(7);
  for (let i = 0; i < 200; i++) {
    const v = r.int(2, 4);
    assert.ok(v >= 2 && v <= 4 && Number.isInteger(v));
  }
});

// ------------------------------------------------------------------ mapgen

test('mapgen: every kind gives valid, connected houses with one-entrance holes', () => {
  for (const kind of HOUSE_KINDS) {
    const layout = LAYOUT_RANGES[kind];
    for (let seed = 0; seed < 25; seed++) {
      const { map, params, kind: got } = generateHouse(createRng(hashSeed(kind, seed)), kind);
      assert.equal(got, kind);
      const check = validateMap(map);
      assert.ok(check.ok, `${kind} seed ${seed}: ${check.errors.join('; ')}`);
      assert.ok(map.holes.length >= 2);
      assert.ok(map.width >= layout.width.min && map.width <= (layout.width.max | 1));
      assert.ok(map.height >= layout.height.min && map.height <= (layout.height.max | 1));
      assert.ok(params.cheeseCount >= 1);
      for (const hole of map.holes) {
        assert.equal(map.rows[hole.y][hole.x], 'H');
        assert.ok('.T'.includes(map.rows[hole.entrance.y][hole.entrance.x]));
      }
    }
  }
});

test('mapgen: validateMap catches broken maps', () => {
  const split = buildMap(['#####', '#.#.#', '#####']);
  assert.ok(!validateMap(split).ok, 'disconnected floor');
  const twoEntrances = buildMap(['#####', '#...#', '#.H.#', '#...#', '#####']);
  assert.ok(!validateMap(twoEntrances).ok, 'hole with several floor neighbours');
  assert.ok(validateMap(ROOM).ok);
});

// ------------------------------------------------------------------ catching

test('catch: cat and mouse end on the same tile', () => {
  const r = play({ start: { cat: { x: 3, y: 2 }, mouse: { x: 5, y: 2 } }, cat: ['E'], mouse: ['W'] });
  assert.deepEqual(typesOf(r, 1), ['caught']);
  assert.equal(eventsOf(r, 1)[0].x, 4);
  assert.equal(r.score.cat, DEFAULT_RULES.catchPoints);
  assert.notEqual(r.turns[0].mouse.inHole, null, 'mouse respawns inside a hole');
});

test('catch: cat and mouse swap tiles', () => {
  const r = play({ start: { cat: { x: 3, y: 2 }, mouse: { x: 4, y: 2 } }, cat: ['E'], mouse: ['W'] });
  assert.deepEqual(typesOf(r, 1), ['caught']);
});

test('catch: no catch when they only become adjacent', () => {
  const r = play({ start: { cat: { x: 2, y: 2 }, mouse: { x: 4, y: 2 } }, cat: ['E'], mouse: ['STAY'] });
  assert.deepEqual(typesOf(r, 1), []);
  assert.equal(r.score.cat, 0);
});

test('sprint: moves two tiles, costs stamina, catches on the tile it crosses', () => {
  const r = play({
    start: { cat: { x: 2, y: 2 }, mouse: { x: 3, y: 2 } },
    cat: [{ move: 'E', sprint: true }],
    mouse: ['STAY'],
  });
  assert.deepEqual(typesOf(r, 1), ['caught']);
  assert.deepEqual([r.turns[0].cat.x, r.turns[0].cat.y], [4, 2]);
  assert.equal(r.turns[0].cat.stamina, 10 - 3);
});

test('sprint: without enough stamina it is a 1-tile move, and stamina regenerates', () => {
  const r = play({
    start: { cat: { x: 1, y: 2 }, mouse: { hole: 1 } },
    params: { staminaMax: 4, sprintCost: 3, staminaRegen: 0.5 },
    cat: [{ move: 'E', sprint: true }, { move: 'E', sprint: true }, 'STAY', 'STAY'],
  });
  assert.equal(r.turns[0].cat.x, 3);
  assert.equal(r.turns[0].cat.stamina, 1);
  assert.equal(r.turns[1].cat.x, 4, 'only 1 stamina left: normal move');
  assert.equal(r.turns[1].cat.stamina, 1.5);
  assert.equal(r.turns[3].cat.stamina, 2.5);
  assert.equal(r.mouseObs[1].bellLoud, true, 'the mouse hears the sprint next turn');
  assert.equal(r.mouseObs[2].bellLoud, false);
});

test('cat cannot enter holes; facing follows moves and look', () => {
  const r = play({
    start: { cat: { x: 1, y: 1 }, mouse: { hole: 1 } },
    cat: ['N', { move: 'STAY', look: 'E' }, { move: 'S', look: 'W' }],
  });
  assert.deepEqual([r.turns[0].cat.x, r.turns[0].cat.y, r.turns[0].cat.facing], [1, 1, 'N']);
  assert.equal(r.turns[1].cat.facing, 'E');
  assert.deepEqual([r.turns[2].cat.y, r.turns[2].cat.facing], [2, 'W']);
});

// ------------------------------------------------------------------ cheese

test('pickup, drop (whole turn), no re-pick until stepping off and back on', () => {
  const r = play({
    start: { cat: { x: 7, y: 1 }, mouse: { x: 2, y: 2 }, cheese: [[3, 2]] },
    cat: [],
    mouse: ['E', { move: 'W', drop: true }, 'STAY', 'W', 'E'],
  });
  assert.deepEqual(typesOf(r, 1), ['pickup']);
  assert.equal(r.turns[0].mouse.carrying, true);
  assert.deepEqual(eventsOf(r, 2), [{ type: 'dropped', x: 3, y: 2 }]);
  assert.equal(r.turns[1].mouse.x, 3, 'a drop uses the whole turn');
  assert.deepEqual(r.turns[1].cheese, [[3, 2]]);
  assert.deepEqual(typesOf(r, 3), [], 'standing on the dropped cheese does not pick it up');
  assert.deepEqual(typesOf(r, 5), ['pickup']);
  assert.deepEqual(r.catObs[2].events, [{ type: 'dropped', x: 3, y: 2 }], 'the cat hears the drop');
});

test('delivery scores, and new cheese appears after the respawn delay', () => {
  const r = play({
    start: { cat: { x: 7, y: 1 }, mouse: { x: 1, y: 2 }, cheese: [[1, 1]] },
    mouse: ['N', 'N'],
    maxTurns: 8,
  });
  assert.deepEqual(typesOf(r, 1), ['pickup']);
  assert.deepEqual(eventsOf(r, 2), [{ type: 'delivered', hole: 0 }]);
  assert.equal(r.score.mouse, DEFAULT_RULES.cheesePoints);
  assert.deepEqual(typesOf(r, 7), ['cheeseSpawned'], 'delivered on turn 2 + delay 5');
  assert.equal(r.turns[6].cheese.length, 1);
});

test('caught while carrying: the cheese is lost and respawns later', () => {
  const r = play({
    start: { cat: { x: 5, y: 2 }, mouse: { x: 2, y: 2 }, cheese: [[3, 2]] },
    cat: ['STAY', 'W'],
    mouse: ['E', 'E'],
    maxTurns: 8,
  });
  assert.deepEqual(typesOf(r, 1), ['pickup']);
  assert.deepEqual(typesOf(r, 2), ['caught']);
  assert.equal(r.turns[1].cheese.length, 0);
  assert.equal(r.turns[1].mouse.carrying, false);
  assert.deepEqual(typesOf(r, 7), ['cheeseSpawned'], 'lost on turn 2 + delay 5');
});

test('heavy: a carrying mouse sometimes cannot move', () => {
  const r = play({
    start: { cat: { x: 7, y: 1 }, mouse: { x: 2, y: 2 }, cheese: [[3, 2]] },
    params: { heavyChance: 1 },
    mouse: ['E', 'E'],
  });
  assert.equal(r.mouseObs[0].you.heavy, false, 'not carrying yet');
  assert.equal(r.mouseObs[1].you.heavy, true);
  assert.equal(r.turns[1].mouse.x, 3, 'the move did nothing');
});

// ------------------------------------------------------------------ holes and tunnels

test('hiding tax: every 15 turns in holes gives the cat a point', () => {
  const r = play({ start: { cat: { x: 4, y: 2 }, mouse: { hole: 0 } }, maxTurns: 31 });
  assert.equal(r.score.cat, 2);
  assert.deepEqual(typesOf(r, 15), ['hidingTax']);
  assert.deepEqual(typesOf(r, 30), ['hidingTax']);
  assert.deepEqual(r.catObs[15].events, [{ type: 'hidingTax' }], 'delivered on the next turn');
  assert.equal(r.stats.hidingTax, 2);
});

test('tunnel: takes ceil(Manhattan distance * turnsPerTile) turns, invisible and silent meanwhile', () => {
  // Holes (1,0) and (7,4): Manhattan distance 10, * 0.5 -> 5 turns.
  const r = play({
    start: { cat: { x: 4, y: 2 }, mouse: { hole: 0 } },
    mouse: [{ move: 'STAY', tunnel: 1 }],
    maxTurns: 7,
  });
  const obs = r.mouseObs;
  assert.deepEqual(obs[1].you.tunneling, { to: 1, turnsLeft: 5 });
  assert.equal(obs[1].you.inHole, null);
  assert.deepEqual(obs[1].visible, []);
  assert.equal(obs[1].bell, null);
  assert.deepEqual(obs[4].you.tunneling, { to: 1, turnsLeft: 2 });
  assert.deepEqual(obs[5].you.tunneling, { to: 1, turnsLeft: 1 });
  assert.equal(obs[6].you.tunneling, null);
  assert.equal(obs[6].you.inHole, 1);
  assert.deepEqual([obs[6].you.x, obs[6].you.y], [7, 4]);
  assert.equal(r.catObs.some((o) => o.mouse !== null), false, 'never seen while hidden');
});

test('mouse in a hole can only leave through the entrance and is safe there', () => {
  const r = play({
    start: { cat: { x: 1, y: 2 }, mouse: { hole: 0 } },
    cat: ['N', 'STAY'],
    mouse: ['E', 'STAY'],
  });
  assert.equal(r.turns[0].mouse.inHole, 0, 'E from the hole is a wall');
  assert.equal(r.score.cat, 0, 'cat next to the hole cannot catch');
});

// ------------------------------------------------------------------ senses

test('vision: walls block the cat; table mouse spotted only with tableSpotChance', () => {
  const walls = buildMap(['#H#######', '#...#...#', '#...#...#', '#########']);
  const r = play({
    map: walls,
    start: { cat: { x: 2, y: 2, facing: 'E' }, mouse: { x: 6, y: 1 } },
  });
  const seen = new Set(r.catObs[0].visible.map(([x, y]) => `${x},${y}`));
  assert.ok(seen.has('4,2'), 'the wall itself is visible');
  assert.ok(!seen.has('6,2'), 'behind the wall is not');
  assert.equal(r.catObs[0].mouse, null);

  const table = buildMap(['#H#####', '#...T.#', '#.....#', '#######']);
  const hidden = play({ map: table, start: { cat: { x: 2, y: 1, facing: 'E' }, mouse: { x: 4, y: 1 } }, maxTurns: 5 });
  assert.ok(hidden.catObs.every((o) => o.mouse === null));
  const spotted = play({
    map: table, params: { tableSpotChance: 1 },
    start: { cat: { x: 2, y: 1, facing: 'E' }, mouse: { x: 4, y: 1 } },
  });
  assert.deepEqual(spotted.catObs[0].mouse, { x: 4, y: 1, carrying: false });
});

test('vision: the cat sees to its sides (as measured live), not behind beyond its neighbours', () => {
  const open = buildMap(['#H#######', '#.......#', '#.......#', '#.......#', '#.......#', '#########']);
  // Facing E at (3,4): (3,1) is due north, 3 tiles away (forward offset 0): seen.
  const side = play({ map: open, start: { cat: { x: 3, y: 4, facing: 'E' }, mouse: { x: 3, y: 1 } } });
  assert.deepEqual(side.catObs[0].mouse, { x: 3, y: 1, carrying: false });
  // (1,4) is 2 tiles straight behind: not seen. (2,3) is a diagonal neighbour behind: seen.
  const behind = play({ map: open, start: { cat: { x: 3, y: 4, facing: 'E' }, mouse: { x: 1, y: 4 } } });
  assert.equal(behind.catObs[0].mouse, null);
  const neighbour = play({ map: open, start: { cat: { x: 3, y: 4, facing: 'E' }, mouse: { x: 2, y: 3 } } });
  assert.deepEqual(neighbour.catObs[0].mouse, { x: 2, y: 3, carrying: false });
});

test('scent: strength 1 where the mouse just was, fading by scentKeep each turn', () => {
  const r = play({
    start: { cat: { x: 1, y: 2 }, mouse: { x: 3, y: 2 } },
    mouse: ['E', 'E'],
    maxTurns: 3,
  });
  const at = (obs, x, y) => (obs.scent.find((s) => s[0] === x && s[1] === y) || [])[2];
  assert.equal(at(r.catObs[1], 4, 2), 1);
  assert.equal(at(r.catObs[2], 4, 2), 0.9);
  assert.equal(at(r.catObs[2], 5, 2), undefined, 'out of smell range');
});

test('bell: distance with noise 0, null beyond range', () => {
  const near = play({ start: { cat: { x: 1, y: 1 }, mouse: { x: 4, y: 3 } } });
  assert.equal(near.mouseObs[0].bell, 3.6);
  const far = play({ params: { bellRange: 2 }, start: { cat: { x: 1, y: 1 }, mouse: { x: 4, y: 3 } } });
  assert.equal(far.mouseObs[0].bell, null);
});

// ------------------------------------------------------------------ observation shapes

const isTile = (t) => Array.isArray(t) && t.length === 2 && t.every(Number.isInteger);
const keys = (o) => Object.keys(o).sort();
const nullableInt = (v) => v === null || Number.isInteger(v);

function checkCatObs(obs) {
  assert.deepEqual(keys(obs), ['cheese', 'events', 'maxTurns', 'mouse', 'role', 'scent', 'score', 'turn', 'visible', 'you']);
  assert.equal(obs.role, 'cat');
  assert.deepEqual(keys(obs.you), ['facing', 'stamina', 'x', 'y']);
  assert.ok('NSEW'.includes(obs.you.facing) && typeof obs.you.stamina === 'number');
  if (obs.mouse !== null) assert.deepEqual(keys(obs.mouse), ['carrying', 'x', 'y']);
  assert.ok(obs.visible.every(isTile) && obs.cheese.every(isTile));
  assert.ok(obs.scent.every((s) => s.length === 3 && s[2] > 0 && s[2] <= 1));
}

function checkMouseObs(obs) {
  assert.deepEqual(keys(obs), ['bell', 'bellLoud', 'cat', 'cheese', 'events', 'maxTurns', 'role', 'score', 'turn', 'visible', 'you']);
  assert.equal(obs.role, 'mouse');
  assert.deepEqual(keys(obs.you), ['carrying', 'heavy', 'inHole', 'tunneling', 'x', 'y']);
  assert.ok(nullableInt(obs.you.inHole));
  if (obs.you.tunneling !== null) assert.deepEqual(keys(obs.you.tunneling), ['to', 'turnsLeft']);
  if (obs.cat !== null) assert.deepEqual(keys(obs.cat), ['facing', 'stamina', 'x', 'y']);
  assert.ok(obs.bell === null || typeof obs.bell === 'number');
  assert.equal(typeof obs.bellLoud, 'boolean');
  assert.ok(obs.visible.every(isTile) && obs.cheese.every(isTile));
}

const EVENT_KEYS = {
  caught: ['respawnHole', 'type', 'x', 'y'], pickup: ['type', 'x', 'y'], dropped: ['type', 'x', 'y'],
  delivered: ['hole', 'type'], cheeseSpawned: ['type'], hidingTax: ['type'],
};

test('observations match the RULES.md types on random houses', () => {
  const greedy = loadBot(path.join(__dirname, '../sim/bots/greedy.js'), { seed: 3 });
  const random = loadBot(path.join(__dirname, '../sim/bots/random.js'), { seed: 4 });
  const seenEvents = new Set();
  const checking = (inner, check) => (setup) => {
    assert.deepEqual(keys(setup), ['map', 'role', 'rules']);
    // Like the real site: the public rules plus this house's size, view ranges and cat stamina.
    const houseRules = ['width', 'height', 'catVisionRange', 'mouseVisionRange', 'catStaminaMax'];
    assert.deepEqual(keys(setup.rules), [...keys(DEFAULT_RULES), ...houseRules].sort());
    const act = inner(setup);
    return (obs) => {
      check(obs);
      assert.equal(obs.score.cat + obs.score.mouse >= 0, true);
      for (const e of obs.events) {
        assert.deepEqual(keys(e), EVENT_KEYS[e.type]);
        seenEvents.add(e.type);
      }
      return act(obs);
    };
  };
  for (let i = 0; i < 6; i++) {
    const { map, params } = generateHouse(createRng(100 + i));
    const [catBot, mouseBot] = i % 2 ? [greedy, random] : [random, greedy];
    const r = runLeg({
      map, params, seed: i, catCreate: checking(catBot, checkCatObs), mouseCreate: checking(mouseBot, checkMouseObs),
    });
    assert.equal(r.stats.errors.cat + r.stats.errors.mouse, 0, r.stats.errorMessages.join('\n'));
  }
  for (const type of ['caught', 'pickup', 'delivered', 'cheeseSpawned', 'hidingTax']) {
    assert.ok(seenEvents.has(type), `saw a ${type} event`);
  }
});

// ------------------------------------------------------------------ bot handling

test('normalizeAction: strings, objects, garbage', () => {
  const rules = DEFAULT_RULES;
  assert.deepEqual(normalizeAction('N', 'cat', rules).action, { move: 'N' });
  assert.equal(normalizeAction('north', 'cat', rules).valid, false);
  assert.equal(normalizeAction(null, 'mouse', rules).valid, false);
  assert.equal(normalizeAction({ move: 'X' }, 'mouse', rules).valid, false);
  const cat = normalizeAction({ move: 'E', sprint: true, look: 'S', drop: true, debug: 'x'.repeat(500) }, 'cat', rules);
  assert.deepEqual(cat.action, { move: 'E', sprint: true, look: 'S' });
  assert.equal(cat.debug.length, rules.debugMaxChars);
  const mouse = normalizeAction({ move: 'STAY', tunnel: 2, sprint: true, debugTiles: [[1, 2, 0.5], 'bad'] }, 'mouse', rules);
  assert.deepEqual(mouse.action, { move: 'STAY', tunnel: 2 });
  assert.deepEqual(mouse.debugTiles, [[1, 2, 0.5]]);
});

test('exceptions, invalid actions, slow turns and broken createBot all become STAY', () => {
  const throwing = () => () => { throw new Error('boom'); };
  const invalid = () => () => ({ move: 'UP' });
  const slow = () => () => {
    const until = performance.now() + 30;
    while (performance.now() < until) { /* busy */ }
    return 'N';
  };
  const broken = () => { throw new Error('no setup'); };
  const base = { map: ROOM, params: testParams(), seed: 1, maxTurns: 3, start: { cat: { x: 4, y: 2 }, mouse: { x: 2, y: 2 }, cheese: [] } };

  let r = runLeg({ ...base, catCreate: throwing, mouseCreate: invalid });
  assert.equal(r.stats.errors.cat, 3);
  assert.equal(r.stats.invalid.mouse, 3);
  assert.equal(r.turns[0].catStatus, 'error');
  assert.equal(r.turns[0].catError, 'boom');
  assert.deepEqual([r.turns[2].cat.x, r.turns[2].mouse.x], [4, 2]);

  r = runLeg({ ...base, rules: { botTimeMs: 10, gameTimeMs: 45 }, catCreate: slow, mouseCreate: broken });
  assert.equal(r.turns[0].catStatus, 'timeout');
  assert.equal(r.turns[2].catStatus, 'outOfTime', 'game budget spent after two slow turns');
  assert.equal(r.turns[2].cat.y, 2, 'never moved');
  assert.equal(r.turns[0].mouseStatus, 'noBot');
  assert.equal(r.stats.errors.mouse, 1);
});

test('same seed, same game', () => {
  const { map, params } = generateHouse(createRng(5), 'ranch');
  const greedy = path.join(__dirname, '../sim/bots/greedy.js');
  const random = path.join(__dirname, '../sim/bots/random.js');
  // Generous time limits: this test is about the random streams, not about a busy machine
  // turning a slow call into a timeout (STAY) in one run and not the other.
  const relaxed = { botTimeMs: 1e6, gameTimeMs: 1e9 };
  const once = () => runLeg({
    map, params, seed: 9, rules: relaxed,
    catCreate: loadBot(greedy, { seed: 1, hardTimeout: false }), mouseCreate: loadBot(random, { seed: 2, hardTimeout: false }),
  }).turns.map((t) => [t.cat, t.mouse, t.events]);
  assert.deepEqual(once(), once());
});

// ------------------------------------------------------------------ sandbox

function tempBot(source) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mk-bot-')), 'bot.js');
  fs.writeFileSync(file, source);
  return file;
}

test('loadBot: sandboxed globals, seeded Math.random, captured console.log', () => {
  const file = tempBot(`
    function createBot(setup) {
      const globals = [typeof require, typeof process, typeof module, typeof setTimeout].join(',');
      return function act(obs) {
        console.log('turn', obs.turn, { a: 1 });
        return { move: 'STAY', debug: globals + '|' + Math.random() };
      };
    }
    if (typeof module !== 'undefined') module.exports = { createBot };
  `);
  const setup = { role: 'cat', map: ROOM, rules: DEFAULT_RULES };
  const act = loadBot(file, { seed: 11 })(setup);
  const out = act({ turn: 1 });
  const [globals, random] = out.debug.split('|');
  assert.equal(globals, 'undefined,undefined,undefined,undefined');
  assert.equal(random, loadBot(file, { seed: 11 })(setup)({ turn: 1 }).debug.split('|')[1]);
  assert.notEqual(random, loadBot(file, { seed: 12 })(setup)({ turn: 1 }).debug.split('|')[1]);
  assert.deepEqual(act.drainLogs(), ['turn 1 {"a":1}']);
  assert.deepEqual(act.drainLogs(), []);
});

test('loadBot: with fixedClock the bot reads a clock that advances 1 ms per call, not the real time', () => {
  const file = tempBot(`
    function createBot(setup) {
      return function act(obs) { return { move: 'STAY', debug: [Date.now(), Date.now()].join(',') }; };
    }
  `);
  const setup = { role: 'cat', map: ROOM, rules: DEFAULT_RULES };
  const act = loadBot(file, { fixedClock: true })(setup);
  assert.equal(act({ turn: 1 }).debug, '1,2');
  assert.equal(act({ turn: 2 }).debug, '3,4');
  const [real] = loadBot(file)(setup)({ turn: 1 }).debug.split(',').map(Number);
  assert.ok(real > 1e12, 'without fixedClock Date.now() is the real time');
});

test('loadBot: escape attempts fail, infinite loops are interrupted', () => {
  const escape = tempBot(`
    function createBot() {
      return function act(obs) {
        let leaked = 'no';
        try { leaked = typeof obs.constructor.constructor('return process')(); } catch (e) { leaked = 'blocked'; }
        return { move: 'STAY', debug: leaked };
      };
    }
  `);
  // Generous limit: this part checks the sandbox, not timing (20 ms was flaky under parallel tests).
  const rules = { ...DEFAULT_RULES, botTimeMs: 1000 };
  const act = loadBot(escape)({ role: 'cat', map: ROOM, rules });
  assert.equal(act({ turn: 1 }).debug, 'blocked');

  const looping = tempBot('function createBot() { return function act() { for (;;) {} }; }');
  const r = runLeg({
    map: ROOM, params: testParams(), seed: 1, maxTurns: 2, rules: { botTimeMs: 20 },
    catCreate: loadBot(looping), mouseCreate: scripted([]),
    start: { cat: { x: 4, y: 2 }, mouse: { hole: 0 }, cheese: [] },
  });
  assert.equal(r.stats.timeouts.cat, 2);
});

// ------------------------------------------------------------------ arena

test('arena: plays both legs and reports W/D/L', () => {
  const s = runArena({
    a: path.join(__dirname, '../sim/bots/greedy.js'),
    b: path.join(__dirname, '../sim/bots/idle.js'),
    houses: 3, seed: 1, strict: false,
  });
  assert.equal(s.wins + s.draws + s.losses, 3);
  assert.ok(s.diff.mean > 0, 'greedy beats idle');
  // (An idle cat may still catch a greedy mouse that walks into it, so we don't assert 0 catches.)
  assert.equal(s.sideB.deliveries, 0, 'idle mouse never leaves its hole, so never delivers');
});

test('arena: a leg with a timeout is played again, and the first run without one counts', () => {
  const run = (timeouts) => ({
    stats: { timeouts: { cat: timeouts, mouse: 0 }, timeoutCalls: timeouts ? [{ role: 'cat', turn: 7, ms: 60 }] : [] },
  });
  // A pause of the machine: the first run times out, the next one does not.
  const runs = [run(1), run(0), run(0)];
  let played = 0;
  const leg = untilNoTimeout(() => runs[played++]);
  assert.equal(played, 2);
  assert.equal(leg, runs[1]);
  assert.deepEqual(leg.replayedTimeouts, [[{ role: 'cat', turn: 7, ms: 60 }]]);
  // A bot that is too slow times out on every run: after two replays the last run counts, timeout included.
  played = 0;
  const slow = untilNoTimeout(() => { played++; return run(1); });
  assert.equal(played, 3);
  assert.equal(slow.stats.timeouts.cat, 1);
  assert.equal(slow.replayedTimeouts.length, 2);
});

test('arena: a bot that is really too slow keeps its timeouts after the replays', () => {
  // Busy-waits past the 50 ms limit on its third act, in every run.
  const source = `function createBot() {
    let calls = 0;
    return function act() {
      if (++calls === 3) { const until = Date.now() + 80; while (Date.now() < until) { /* busy */ } }
      return { move: 'STAY' };
    };
  }`;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mk-bot-')), 'slow.js');
  fs.writeFileSync(file, source);
  const s = runArena({ a: file, b: path.join(__dirname, '../sim/bots/idle.js'), houses: 1, seed: 1, strict: true });
  assert.ok(s.sideA.timeouts >= 2, 'a timeout in each leg, still there after the replays');
  assert.equal(s.replays, 4, 'each leg played twice more');
  assert.equal(s.sideB.timeouts, 0);
});
