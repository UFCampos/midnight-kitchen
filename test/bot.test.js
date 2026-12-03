// Unit tests of key bot decisions, with hand-made observations.
// Run: npm test

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBot } = require('../src/bot.js');
const { actionError, mapFromRows } = require('../scripts/check.js');

const RULES = {
  maxTurns: 400, catchPoints: 3, cheesePoints: 3, hidingTaxEvery: 15,
  botTimeMs: 50, gameTimeMs: 5000, initTimeMs: 500, debugMaxChars: 200, debugMaxTiles: 50,
};

// An open room. Hole 0 is at (4,0), its entrance is (4,1).
const ROOM = mapFromRows([
  '####H####',
  '#.......#',
  '#.......#',
  '#.......#',
  '#.......#',
  '#.......#',
  '#########',
]);

const STEP = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], STAY: [0, 0] };
const moveOf = (action) => (typeof action === 'string' ? action : action.move);
const after = ([x, y], action) => [x + STEP[moveOf(action)][0], y + STEP[moveOf(action)][1]];
const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

function catObs(overrides) {
  return {
    turn: 1, maxTurns: 400, role: 'cat', score: { cat: 0, mouse: 0 },
    you: { x: 1, y: 1, facing: 'N', stamina: 10 },
    mouse: null, visible: [], scent: [], cheese: [], events: [],
    ...overrides,
  };
}

function mouseObs(overrides, you) {
  return {
    turn: 1, maxTurns: 400, role: 'mouse', score: { cat: 0, mouse: 0 },
    you: { x: 1, y: 1, carrying: false, inHole: null, tunneling: null, heavy: false, ...you },
    cat: null, bell: null, bellLoud: false, visible: [], cheese: [], events: [],
    ...overrides,
  };
}

const catBot = () => createBot({ role: 'cat', map: ROOM, rules: RULES });
const mouseBot = () => createBot({ role: 'mouse', map: ROOM, rules: RULES });

// ---------------------------------------------------------------- cat

test('cat moves toward a visible mouse', () => {
  const cat = [1, 5];
  const mouse = [6, 2];
  const action = catBot()(catObs({
    you: { x: cat[0], y: cat[1], facing: 'N', stamina: 10 },
    mouse: { x: mouse[0], y: mouse[1], carrying: false },
  }));
  assert.ok(manhattan(after(cat, action), mouse) < manhattan(cat, mouse), `moved ${moveOf(action)}`);
});

test('cat sprints to catch a mouse 2 tiles away in a straight line', () => {
  const action = catBot()(catObs({
    you: { x: 2, y: 3, facing: 'E', stamina: 10 },
    mouse: { x: 4, y: 3, carrying: false },
  }));
  assert.equal(moveOf(action), 'E');
  assert.equal(action.sprint, true);
});

test('cat cuts off a carrier knowing it is slow (live: 0.64 tiles per turn)', () => {
  // The carrier at (1,4) walks 6 tiles to the entrance (4,1); the tired cat at (7,5) needs 7 steps.
  // At 1 tile a turn the mouse would be first; a carrier is slower, so the cat can be there before it.
  const action = catBot()(catObs({
    you: { x: 7, y: 5, facing: 'W', stamina: 0 },
    mouse: { x: 1, y: 4, carrying: true },
  }));
  assert.match(action.debug, /^intercept .*-> 4,1/);
});

test('cat sprints after a carrier it cannot cut off, from up to 5 steps', () => {
  // The carrier at (3,1) is one step from its entrance: too late to cut it off, but worth the sprint
  // from 5 steps (v4 only sprinted within 3).
  const action = catBot()(catObs({
    you: { x: 6, y: 3, facing: 'W', stamina: 10 },
    mouse: { x: 3, y: 1, carrying: true },
  }));
  assert.equal(moveOf(action), 'W');
  assert.equal(action.sprint, true, action.debug);
});

test('cat sprints to cut off a carrier out of sight when only a sprint gets there first', () => {
  // The mouse picked up cheese at (4,5): 4 tiles from the entrance (4,1), about 5 turns for a carrier.
  // The cat at (7,4) needs 6 steps: walking is too late, one sprint makes it (v5 walked).
  const action = catBot()(catObs({
    turn: 2,
    you: { x: 7, y: 4, facing: 'W', stamina: 10 },
    events: [{ type: 'pickup', x: 4, y: 5 }],
  }));
  assert.match(action.debug, /^cutting off carrier at 4,1/);
  assert.equal(moveOf(action), 'W');
  assert.equal(action.sprint, true, action.debug);
});

test('cat gives up a carrier it cannot catch up with and goes back to guarding the cheese', () => {
  // Picked up at (4,3), two tiles from the entrance (4,1): the cat at (7,5) is about 4 turns late
  // even sprinting, more than LATE_SPRINT_TURNS. v7 walked on to the hole; v8 guards the other cheese.
  const action = catBot()(catObs({
    turn: 2,
    you: { x: 7, y: 5, facing: 'W', stamina: 10 },
    cheese: [[1, 5]],
    events: [{ type: 'pickup', x: 4, y: 3 }],
  }));
  assert.match(action.debug, /^guarding/);
  assert.notEqual(action.sprint, true, action.debug);
});

test('cat ignores an old, weak scent and guards the cheese instead', () => {
  // Strength 0.3 means the mouse was there about 14 turns ago: v7 followed it (SCENT_MIN 0.15).
  const action = catBot()(catObs({
    you: { x: 2, y: 3, facing: 'E', stamina: 10 },
    scent: [[3, 3, 0.3]],
    cheese: [[6, 5]],
  }));
  assert.match(action.debug, /^guarding/);
});

test('cat goes back to guarding 8 turns after its last news of the mouse', () => {
  // A delivery at hole 0 is news: the cat hunts there for BELIEF_FRESH_TURNS (6; v7: 12), then guards.
  const bot = catBot();
  let action = null;
  for (let turn = 1; turn <= 9; turn++) {
    action = bot(catObs({
      turn,
      you: { x: 6, y: 4, facing: 'W', stamina: 10 },
      cheese: [[6, 5]],
      events: turn === 1 ? [{ type: 'delivered', hole: 0 }] : [],
    }));
  }
  assert.match(action.debug, /^guarding/);
});

test('cat does not sprint without stamina', () => {
  const action = catBot()(catObs({
    you: { x: 2, y: 3, facing: 'E', stamina: 0 },
    mouse: { x: 4, y: 3, carrying: false },
  }));
  assert.equal(moveOf(action), 'E');
  assert.notEqual(action.sprint, true);
});

test('cat goes to the respawn hole after a catch', () => {
  const action = catBot()(catObs({
    you: { x: 4, y: 5, facing: 'S', stamina: 10 },
    events: [{ type: 'caught', x: 4, y: 5, respawnHole: 0 }],
  }));
  assert.equal(moveOf(action), 'N');
});

// ---------------------------------------------------------------- mouse

test('mouse flees from an adjacent cat', () => {
  const me = [4, 3];
  const cat = [3, 3];
  const action = mouseBot()(mouseObs({ cat: { x: cat[0], y: cat[1], facing: 'E', stamina: 10 }, bell: 1 }, { x: me[0], y: me[1] }));
  assert.notEqual(moveOf(action), 'STAY');
  assert.ok(manhattan(after(me, action), cat) >= 2, `moved ${moveOf(action)}`);
});

test('mouse next to a cat steps diagonally, out of its reach, not along its sprint line', () => {
  // Cat at (1,1), we are at (2,1) under the wall; the way to the hole goes E along the row. (3,1)
  // is two straight tiles from the cat (a sprint), (2,2) is diagonal: the cat cannot get there this
  // turn. v6 counted every tile within 2 steps as unsafe, found nothing safe and went E.
  const action = mouseBot()(mouseObs({ cat: { x: 1, y: 1, facing: 'E', stamina: 10 }, bell: 1 }, { x: 2, y: 1 }));
  assert.equal(moveOf(action), 'S', action.debug);
});

test('mouse carrying next to a cat does not drop the cheese (a drop takes the turn): it steps away', () => {
  // Live, 34 of 144 catches of our mouse were drops with the cat able to reach us that turn.
  const me = [4, 4];
  const cat = [4, 3];
  const action = mouseBot()(mouseObs({ cat: { x: cat[0], y: cat[1], facing: 'S', stamina: 10 }, bell: 1 }, { x: me[0], y: me[1], carrying: true }));
  assert.notEqual(action.drop, true, action.debug);
  assert.notEqual(moveOf(action), 'STAY', action.debug);
  assert.ok(manhattan(after(me, action), cat) >= 2, `moved ${moveOf(action)}`);
});

test('mouse waits on the door tile, not inside the hole, while the cat is far (no hiding tax there)', () => {
  // The only cheese is next to the cat at (7,5): nothing to fetch. The cat needs 4+ turns to reach
  // the door (4,1), so we wait there instead of paying a cat point every 15 turns inside.
  const action = mouseBot()(mouseObs(
    { cat: { x: 7, y: 5, facing: 'W', stamina: 10 }, bell: 6, cheese: [[7, 4]] },
    { x: 4, y: 0, inHole: 0 },
  ));
  assert.equal(moveOf(action), 'S', action.debug);
  assert.match(action.debug, /waiting at the door of hole 0/);
});

test('mouse chased off its door does not step back out while the cat paces at the edge of the safe distance', () => {
  // Live v9 vs BSantiagoBurke (0-10, 162 hidden turns): the cat paced between two tiles at exactly
  // DOOR_SAFE_TURNS from our door and we went in and out every turn. Turn 1: the cat at (7,2) needs 2 turns
  // to the door (4,1), so we go in. Turn 2: it is at (7,4), 3 turns away: v9 stepped back out; now we wait.
  const bot = mouseBot();
  const first = bot(mouseObs({ turn: 1, cat: { x: 7, y: 2, facing: 'W', stamina: 10 }, bell: 3, cheese: [[7, 5]] }, { x: 4, y: 1 }));
  assert.equal(moveOf(first), 'N', first.debug);
  const second = bot(mouseObs({ turn: 2, cat: { x: 7, y: 4, facing: 'W', stamina: 10 }, bell: 5, cheese: [[7, 5]] }, { x: 4, y: 0, inHole: 0 }));
  assert.equal(moveOf(second), 'STAY', second.debug);
});

test('mouse not chased in still steps out onto a door the cat needs DOOR_SAFE_TURNS to reach', () => {
  // The extra margin only follows a chase: from a quiet hole the same cat position is fine to wait outside.
  const action = mouseBot()(mouseObs({ cat: { x: 7, y: 4, facing: 'W', stamina: 10 }, bell: 5, cheese: [[7, 5]] }, { x: 4, y: 0, inHole: 0 }));
  assert.equal(moveOf(action), 'S', action.debug);
});

test('mouse that steps out and straight back in keeps its patience and escapes a parked cat', () => {
  // Live v10 vs cubo1991 (0-23, 346 hidden turns): 33 of 34 exits turned straight back at the door, and v10
  // reset its patience on every exit, so it was never fed up enough to tunnel away. Here the cat is parked at
  // (4,2): heard from inside hole 0, seen from its door (1,1). Hole 1 is free, far away.
  const map = mapFromRows([
    '#H###################',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '##################H##',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  const cat = { x: 4, y: 2, facing: 'W', stamina: 10 };
  let inHole = true;
  let tunnelTurn = -1;
  for (let turn = 1; turn <= 40 && tunnelTurn < 0; turn++) {
    const me = inHole ? { x: 1, y: 0, inHole: 0 } : { x: 1, y: 1 };
    const bell = Math.round(Math.hypot(cat.x - me.x, cat.y - me.y) * 10) / 10;
    const action = bot(mouseObs({ turn, cat: inHole ? null : cat, bell, cheese: [[8, 3]] }, me));
    if (action.tunnel === 1) tunnelTurn = turn;
    else if (inHole && moveOf(action) !== 'STAY') inHole = false;
    else if (!inHole && moveOf(action) === 'N') inHole = true;
  }
  assert.ok(tunnelTurn > 0 && tunnelTurn <= 20, `tunnelled at turn ${tunnelTurn}`);
});

test('mouse that tunnels away from a parked cat does not tunnel straight back once out of earshot', () => {
  // Live v11 vs MorningstarDev (0-25): the cat sat 2 tiles from the door of hole 0 for 373 turns; we tunnelled
  // to hole 1 because of it, then, the cat out of earshot, the costs sent us back to hole 0: 42 tunnels, 335
  // turns underground. Here the cat is parked at (3,2) by the door (1,1); after 6 sightings cheese near hole 1
  // takes us there, and only cheese next to hole 0 is left.
  const map = mapFromRows([
    '#H###################',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '##################H##',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  const cat = { x: 3, y: 2, facing: 'W', stamina: 10 };
  let away = -1;
  for (let turn = 1; turn <= 12 && away < 0; turn++) {
    const action = bot(mouseObs({ turn, cat, bell: 2.2, cheese: turn <= 5 ? [] : [[16, 4]] }, { x: 1, y: 0, inHole: 0 }));
    if (action.tunnel === 1) away = turn;
  }
  assert.ok(away > 0, 'tunnelled away from the parked cat');
  for (let turn = away + 7; turn <= away + 12; turn++) {
    const action = bot(mouseObs({ turn, cheese: [[1, 2]] }, { x: 18, y: 6, inHole: 1 }));
    assert.notEqual(action.tunnel, 0, `turn ${turn}: ${action.debug}`);
  }
});

test('mouse remembers a cat out of earshot where it last saw it: no tunnelling back to the door it guards', () => {
  // Live v12 vs benser22 (6-16) and Mikecostello407 (6-20): their cats guard a spot and rush the door of the hole
  // we show up in, so they are never seen twice on the same tile and v12's parked-cat memory never arms. From
  // the far hole, out of earshot, v12 tunnelled straight back: 39 and 36 tunnels, 254 and 313 hidden turns.
  // Here the cat paces between (3,2) and (3,1) by the door (1,1) of hole 0.
  const map = mapFromRows([
    '#H###################',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '##################H##',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  let away = -1;
  for (let turn = 1; turn <= 12 && away < 0; turn++) {
    const cat = { x: 3, y: turn % 2 === 0 ? 1 : 2, facing: 'W', stamina: 10 };
    const action = bot(mouseObs({ turn, cat, bell: 2.2, cheese: turn <= 5 ? [] : [[16, 4]] }, { x: 1, y: 0, inHole: 0 }));
    if (action.tunnel === 1) away = turn;
  }
  assert.ok(away > 0, 'tunnelled away from the cat at the door');
  for (let turn = away + 7; turn <= away + 12; turn++) {
    const action = bot(mouseObs({ turn, cheese: [[1, 2]] }, { x: 18, y: 6, inHole: 1 }));
    assert.notEqual(action.tunnel, 0, `turn ${turn}: ${action.debug}`);
    assert.match(action.debug, /ghost at 3,[12]/);
  }
});

test('mouse in a stand-off with a cat holding the door of its hole gives that hole up and hides in another', () => {
  // Live v13 vs Agustin-Meowtel, Imanol-Meowtel, Timothy...: the cat held the door of the hole we were heading for,
  // and we dodged beside it for 350+ turns (0-0 legs). Here the cat sits on the door (1,1) of hole 0.
  const map = mapFromRows([
    '#H###################',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '#...................#',
    '##################H##',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  const cat = { x: 1, y: 1, facing: 'E', stamina: 10 };
  let at = [2, 2];
  let gaveUp = -1;
  for (let turn = 1; turn <= 20 && gaveUp < 0; turn++) {
    const action = bot(mouseObs({ turn, cat, bell: 1.4 }, { x: at[0], y: at[1] }));
    if (/hiding in hole 1/.test(action.debug)) gaveUp = turn;
    else assert.match(action.debug, /hiding in hole 0/, `turn ${turn}: ${action.debug}`);
    const next = after(at, action);
    if (map.rows[next[1]][next[0]] === '.') at = next;
  }
  assert.ok(gaveUp > 5 && gaveUp <= 16, `gave hole 0 up at turn ${gaveUp}`);
});

test('mouse waiting on the door steps back into the hole when the cat comes close', () => {
  const action = mouseBot()(mouseObs({ cat: { x: 4, y: 3, facing: 'N', stamina: 10 }, bell: 2, cheese: [[7, 4]] }, { x: 4, y: 1 }));
  assert.equal(moveOf(action), 'N', action.debug);
});

test('mouse in cheap mode (game time budget spent) still flees an adjacent cat', () => {
  // A negative budget means "already spent": the guard puts the bot in cheap mode from turn 1.
  const bot = createBot({ role: 'mouse', map: ROOM, rules: { ...RULES, gameTimeMs: -1 } });
  const me = [4, 3];
  const cat = [3, 3];
  const action = bot(mouseObs({ cat: { x: cat[0], y: cat[1], facing: 'E', stamina: 10 }, bell: 1 }, { x: me[0], y: me[1] }));
  assert.match(action.debug, /cheap mode/);
  assert.ok(manhattan(after(me, action), cat) >= 2, `moved ${moveOf(action)}`);
});

test('mouse does not hide forever from a cat that keeps ringing nearby: it goes out, it does not tunnel', () => {
  // Two holes; the cat is heard 3 tiles away every turn (a camper never moves). After the
  // 15-turn cap the mouse must leave for the cheese, not tunnel (tunnelling counts as hidden).
  const map = mapFromRows([
    '####H####',
    '#.......#',
    '#.......#',
    '#.......#',
    '#.......#',
    '#.......#',
    '####H####',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  let left = -1;
  for (let turn = 1; turn <= 20 && left < 0; turn++) {
    const action = bot(mouseObs({ turn, bell: 3, cheese: [[4, 3]] }, { x: 4, y: 0, inHole: 0 }));
    assert.equal(action.tunnel, undefined, `turn ${turn}: ${action.debug}`);
    if (moveOf(action) !== 'STAY') left = turn;
  }
  assert.ok(left > 0 && left <= 17, `left the hole at turn ${left}`);
  // Next turn, at the door with the same bell: keep going (v2 turned straight back in).
  const next = bot(mouseObs({ turn: left + 1, bell: 3, cheese: [[4, 3]] }, { x: 4, y: 1 }));
  assert.equal(moveOf(next), 'S', next.debug);
});

test('mouse leaves alone a cheese a seen cat can reach in a few steps (live: pick up, drop, caught)', () => {
  // Cheese at (5,3) is one step away but the cat, seen at (8,3), is 3 steps from it. (1,5) is free and
  // sits on the door of hole 1, so carrying it home is safe too.
  const map = mapFromRows([
    '####H######',
    '#.........#',
    '#.........#',
    '#.........#',
    '#.........#',
    'H.........#',
    '###########',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  const action = bot(mouseObs({ cat: { x: 8, y: 3, facing: 'W', stamina: 10 }, bell: 4, cheese: [[5, 3], [1, 5]] }, { x: 4, y: 3 }));
  assert.notEqual(moveOf(action), 'E', action.debug);
  assert.match(action.debug, /going for cheese at 1,5/);
});

test('mouse does not fetch a cheese it could not carry home past a seen cat', () => {
  // The way to (1,5) is safe, but carrying it back to the only hole (4,0) passes within the reach of the
  // cat seen at (7,3): we would drop it (live v8: 5.2 drops for 10.2 pickups a leg). v8 went for it.
  const action = mouseBot()(mouseObs(
    { cat: { x: 7, y: 3, facing: 'E', stamina: 10 }, bell: 5, cheese: [[3, 3], [1, 5]] },
    { x: 2, y: 3 },
  ));
  assert.doesNotMatch(action.debug, /going for cheese/);
});

test('mouse escapes a cat parked by its door through another hole instead of hiding all game', () => {
  // Live v8: APaggiHitta and Bruno-Meowtel parked 4 steps from our door for 300+ turns; we stayed inside
  // and lost 0-24 and 0-20 on hiding tax. Here the cat is parked at (3,2) by the door (1,1) of hole 0;
  // hole 1, at the other end, is free, and the cheese at (8,3) is no cheaper from there. After
  // MAX_HIDE_TURNS of waiting we tunnel there (v8 kept stepping out next to the cat and back in).
  const map = mapFromRows([
    '#H###########H#',
    '#.............#',
    '#.............#',
    '#.............#',
    '###############',
  ]);
  const bot = createBot({ role: 'mouse', map, rules: RULES });
  let tunnelTurn = -1;
  for (let turn = 1; turn <= 20 && tunnelTurn < 0; turn++) {
    const action = bot(mouseObs({ turn, cat: { x: 3, y: 2, facing: 'W', stamina: 10 }, bell: 2.2, cheese: [[8, 3]] }, { x: 1, y: 0, inHole: 0 }));
    if (action.tunnel === 1) tunnelTurn = turn;
  }
  assert.ok(tunnelTurn > 0 && tunnelTurn <= 17, `tunnelled at turn ${tunnelTurn}`);
});

test('mouse heads to the cheese when no cat is around', () => {
  const action = mouseBot()(mouseObs({ cheese: [[6, 5]] }, { x: 1, y: 5 }));
  assert.equal(moveOf(action), 'E');
});

test('mouse carrying cheese steps into the hole', () => {
  const action = mouseBot()(mouseObs({}, { x: 4, y: 1, carrying: true }));
  assert.equal(moveOf(action), 'N');
});

test('mouse drops the cheese when only a light mouse wins the race to the hole', () => {
  // Hole at (14,1), entrance (13,1). A tired cat (no stamina: 1 tile/turn) is 2 tiles behind.
  // Light we arrive first everywhere; with ~30% heavy turns the cat catches up near the end.
  const corridor = mapFromRows(['################', '#.............H#', '################']);
  const bot = createBot({ role: 'mouse', map: corridor, rules: RULES });
  const action = bot(mouseObs({ cat: { x: 2, y: 1, facing: 'E', stamina: 0 }, bell: 2 }, { x: 4, y: 1, carrying: true }));
  assert.equal(action.drop, true, action.debug);
  assert.equal(moveOf(action), 'STAY');
});

test('mouse carrying drops the cheese when a seen cat is close to its way home', () => {
  // Cat at (3,2), right next to our way up to the hole at (4,0). A carrier cannot dodge it.
  const action = mouseBot()(mouseObs({ cat: { x: 3, y: 2, facing: 'S', stamina: 10 }, bell: 2 }, { x: 4, y: 4, carrying: true }));
  assert.equal(action.drop, true, action.debug);
});

test('mouse carrying drops the cheese on a heavy turn when the way home is unsafe', () => {
  // Cat 3 steps from the entrance, we are 4 away and carrying: unsafe even light. We cannot move
  // this turn anyway, so the drop costs nothing.
  const action = mouseBot()(mouseObs({ cat: { x: 1, y: 1, facing: 'E', stamina: 10 }, bell: 5 }, { x: 4, y: 5, carrying: true, heavy: true }));
  assert.equal(action.drop, true, action.debug);
});

test('mouse waits in its hole while the cat is at the door', () => {
  const action = mouseBot()(mouseObs(
    { cat: { x: 4, y: 2, facing: 'N', stamina: 10 }, bell: 2, cheese: [[6, 5]] },
    { x: 4, y: 0, inHole: 0 },
  ));
  assert.equal(moveOf(action), 'STAY');
  assert.equal(action.tunnel, undefined);
});

test('mouse stays put while tunneling', () => {
  const action = mouseBot()(mouseObs({ cheese: [[6, 5]] }, { x: 4, y: 0, tunneling: { to: 0, turnsLeft: 2 } }));
  assert.equal(moveOf(action), 'STAY');
});

// ---------------------------------------------------------------- robustness

test('never returns an invalid action (fuzzed observations, both roles)', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const floor = [];
  ROOM.rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '.') floor.push([x, y]); }));
  const pick = () => floor[Math.floor(rand() * floor.length)];
  const events = [
    [], [{ type: 'caught', x: 2, y: 2, respawnHole: 0 }], [{ type: 'pickup', x: 3, y: 3 }],
    [{ type: 'dropped', x: 5, y: 4 }], [{ type: 'delivered', hole: 0 }], [{ type: 'cheeseSpawned' }], [{ type: 'hidingTax' }],
  ];

  const cat = catBot();
  const mouse = mouseBot();
  for (let turn = 1; turn <= 200; turn++) {
    const [cx, cy] = pick();
    const [mx, my] = pick();
    const ev = events[turn % events.length];
    const cheese = rand() < 0.2 ? [] : [pick(), pick()];

    const a = cat(catObs({
      turn,
      you: { x: cx, y: cy, facing: 'NESW'[turn % 4], stamina: Math.floor(rand() * 10) },
      mouse: rand() < 0.4 ? { x: mx, y: my, carrying: rand() < 0.5 } : null,
      visible: floor.filter((t) => manhattan(t, [cx, cy]) <= 3),
      scent: rand() < 0.5 ? [[mx, my, rand()]] : [],
      cheese, events: ev,
    }));
    assert.equal(actionError(a, 'cat', { map: ROOM, rules: RULES }, null), '', `cat turn ${turn}: ${JSON.stringify(a)}`);

    const inHole = rand() < 0.3 ? 0 : null;
    const tunneling = inHole === null && rand() < 0.1 ? { to: 0, turnsLeft: 2 } : null;
    const carrying = inHole === null && rand() < 0.5;
    const m = mouse(mouseObs({
      turn,
      cat: rand() < 0.4 ? { x: cx, y: cy, facing: 'NESW'[turn % 4], stamina: 5 } : null,
      bell: rand() < 0.5 ? Math.round(rand() * 80) / 10 : null,
      bellLoud: rand() < 0.2,
      visible: tunneling ? [] : floor.filter((t) => manhattan(t, [mx, my]) <= 3),
      cheese, events: ev,
    }, { x: inHole === null ? mx : 4, y: inHole === null ? my : 0, carrying, inHole, tunneling, heavy: carrying && rand() < 0.3 }));
    assert.equal(actionError(m, 'mouse', { map: ROOM, rules: RULES }, inHole), '', `mouse turn ${turn}: ${JSON.stringify(m)}`);
  }
});
