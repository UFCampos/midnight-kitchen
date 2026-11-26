// Tests for the pure logic behind the web simulator: the async engine driver used with Web
// Workers, the shared arena tally, and the replay frame reconstruction used by the viewer.
// Run: npm test

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { runLeg, runLegAsync } = require('../sim/engine.mjs');
const { makeHouse, botSeed, ArenaTally } = require('../sim/match.mjs');
const { loadBot } = require('../sim/loadBot');
const { runArena } = require('../sim/arena');
const { makeReplay, replayProblem, LegView } = require('../web/js/replay.js');

const BOTS = path.join(__dirname, '../sim/bots');
const GREEDY = path.join(BOTS, 'greedy.js');
const RANDOM = path.join(BOTS, 'random.js');

// Time limits nobody hits, so a busy machine cannot turn a slow call into a STAY.
const RELAXED = { botTimeMs: 1e6, gameTimeMs: 1e9 };

const load = (file, seed) => loadBot(file, { seed, hardTimeout: false });

/** Wraps a synchronous createBot as an AsyncBot (what a Web Worker bot looks like to the engine). */
function asAsync(create) {
  let act = null;
  return {
    async init(setup) {
      try {
        act = create(setup);
        return { ms: 0, error: null };
      } catch (err) {
        return { ms: 0, error: err.message };
      }
    },
    async act(obs) {
      let raw;
      let error = null;
      try {
        raw = act(obs);
      } catch (err) {
        error = err.message;
      }
      return { raw, ms: 0, error, logs: act.drainLogs() };
    },
  };
}

/** A createBot that also keeps every observation its bot received. */
function recording(create) {
  const seen = [];
  const wrapped = (setup) => {
    const inner = create(setup);
    const act = (obs) => {
      seen.push(JSON.parse(JSON.stringify(obs)));
      return inner(obs);
    };
    act.drainLogs = inner.drainLogs;
    return act;
  };
  wrapped.seen = seen;
  return wrapped;
}

const legOptions = (house) => ({ map: house.map, params: house.params, seed: house.legSeed, rules: RELAXED });
const withoutTiming = (turns) => turns.map((t) => JSON.stringify(t));

test('runLegAsync plays exactly the same game as runLeg', async () => {
  for (const index of [0, 1, 2]) {
    const house = makeHouse(3, index);
    const seeds = { cat: botSeed(house, 1, 'cat'), mouse: botSeed(house, 1, 'mouse') };
    const sync = runLeg({ ...legOptions(house), catCreate: load(GREEDY, seeds.cat), mouseCreate: load(RANDOM, seeds.mouse) });
    const async = await runLegAsync({
      ...legOptions(house),
      catBot: asAsync(load(GREEDY, seeds.cat)),
      mouseBot: asAsync(load(RANDOM, seeds.mouse)),
    });
    assert.deepEqual(async.score, sync.score, `house ${index}`);
    assert.deepEqual(async.start, sync.start);
    assert.deepEqual(withoutTiming(async.turns), withoutTiming(sync.turns));
  }
});

test('runLegAsync: errors, abandoned calls and failed createBot follow the same rules', async () => {
  const house = makeHouse(1, 0);
  const rules = { botTimeMs: 50, gameTimeMs: 200 };
  const stuck = { // replies like a worker the web simulator had to terminate
    init: async () => ({ ms: 1, error: null }),
    act: async (obs, budgetMs) => ({ raw: undefined, ms: budgetMs + 10, timedOut: true, error: null }),
  };
  const broken = { init: async () => ({ ms: 1, error: 'boom' }), act: async () => assert.fail('never called') };
  const r = await runLegAsync({ ...legOptions(house), rules, maxTurns: 5, catBot: stuck, mouseBot: broken });
  assert.deepEqual(r.turns.map((t) => t.catStatus), ['timeout', 'outOfTime', 'outOfTime', 'outOfTime', 'outOfTime']);
  assert.ok(r.turns.every((t) => t.mouseStatus === 'noBot'));
  assert.equal(r.stats.timeouts.cat, 1);
  assert.equal(r.stats.outOfTime.cat, true);
  assert.deepEqual(r.stats.errorMessages, ['mouse createBot: boom']);
});

test('ArenaTally gives the same summary as the CLI arena', () => {
  const opts = { a: GREEDY, b: RANDOM, houses: 3, seed: 2, strict: false };
  const cli = runArena(opts);
  const tally = new ArenaTally();
  for (let i = 0; i < 3; i++) {
    const house = makeHouse(2, i);
    const leg = (cat, mouse, n) => runLeg({
      map: house.map, params: house.params, seed: house.legSeed, record: false,
      catCreate: load(cat, botSeed(house, n, 'cat')), mouseCreate: load(mouse, botSeed(house, n, 'mouse')),
    });
    tally.addHouse(house, [leg(GREEDY, RANDOM, 1), leg(RANDOM, GREEDY, 2)]);
  }
  const s = tally.summary();
  assert.deepEqual([s.wins, s.draws, s.losses, s.diff], [cli.wins, cli.draws, cli.losses, cli.diff]);
  assert.deepEqual(s.kinds, cli.kinds);
  assert.equal(s.sideA.points, cli.sideA.points);
  assert.equal(s.sideB.catches, cli.sideB.catches);
});

test('replay frames rebuild exactly what each bot observed', () => {
  const sortTiles = (tiles) => tiles.map(([x, y, v]) => [x, y, v]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const keysToTiles = (keys, width) => [...keys].map((k) => [k % width, Math.floor(k / width)]);

  for (const [index, kind] of [[0, 'pantry'], [1, 'ranch'], [2, 'cottage']]) {
    const house = makeHouse(11, index, kind);
    const cat = recording(load(GREEDY, 1));
    const mouse = recording(load(index === 1 ? RANDOM : GREEDY, 2));
    const result = runLeg({ ...legOptions(house), catCreate: cat, mouseCreate: mouse });
    // Through JSON, like an exported and re-imported replay.
    const replay = JSON.parse(JSON.stringify(makeReplay({
      house, seed: 11, rules: RELAXED, legs: [{ leg: 1, cat: { name: 'greedy' }, mouse: { name: 'x' }, result }],
    })));
    assert.equal(replayProblem(replay), null);

    const view = new LegView(replay, 0);
    const { width } = house.map;
    assert.equal(view.lastFrame, 401);
    for (let t = 1; t <= 400; t++) {
      const f = view.frame(t);
      const co = cat.seen[t - 1];
      const mo = mouse.seen[t - 1];
      const where = `${kind} turn ${t}`;
      assert.deepEqual(f.cat, co.you, where);
      assert.deepEqual(sortTiles(keysToTiles(f.catVisible, width)), sortTiles(co.visible), `${where} cat sight`);
      assert.deepEqual(sortTiles(f.smelled), sortTiles(co.scent), `${where} scent`);
      assert.deepEqual(sortTiles(keysToTiles(f.mouseVisible, width)), sortTiles(mo.visible), `${where} mouse sight`);
      const { heavy, ...mouseState } = mo.you;
      assert.deepEqual(f.mouse, mouseState, `${where} mouse`);
      assert.equal(f.record.heavy, heavy);
      assert.deepEqual(f.cheese, co.cheese);
      assert.deepEqual(f.score, co.score);
      assert.deepEqual(f.received, co.events);
      assert.equal(f.record.catSawMouse, co.mouse !== null);
      assert.equal(f.record.bell, mo.bell);
      assert.equal(f.record.bellLoud, mo.bellLoud);
    }
    const final = view.frame(view.lastFrame);
    assert.ok(final.isFinal);
    assert.deepEqual(final.score, result.score);
  }
});

test('replayProblem rejects files that are not replays', () => {
  assert.match(replayProblem(null), /JSON object/);
  assert.match(replayProblem({ format: 'other' }), /not a Midnight Kitchen replay/);
  assert.match(replayProblem({ format: 'midnight-kitchen-replay', version: 99 }), /version/);
  assert.match(replayProblem({ format: 'midnight-kitchen-replay', version: 1, house: {} }), /no map/);
});

// ------------------------------------------------------------------ meow.tel turn logs

const { parseTurnLog } = require('../web/js/turnlog.js');

/** A tiny real-format log: the mouse walks into hole 0, tunnels to hole 1 (2 turns), comes out. */
function sampleTurnLog() {
  const map = {
    width: 7, height: 3,
    rows: ['#######', 'H.....H', '#######'],
    holes: [{ x: 0, y: 1, entrance: { x: 1, y: 1 } }, { x: 6, y: 1, entrance: { x: 5, y: 1 } }],
  };
  const cat = { x: 3, y: 1, facing: 'W', stamina: 10 }; // looking down the corridor at hole 0
  const line = (turn, mouse, extra = {}) => ({ turn, cat, mouse, cheese: [[4, 1]], events: [], score: { cat: 0, mouse: 0 }, ...extra });
  const lines = [
    { house: 'abc', houseType: 'kitchen', you: 'cat', players: { cat: 'me', mouse: 'them' },
      result: { score: { cat: 0, mouse: 0 } }, rules: { maxTurns: 400, catVisionRange: 5, mouseVisionRange: 3 }, map },
    line(0, { x: 1, y: 1, carrying: false, tunnel: null }),
    line(1, { x: 0, y: 1, carrying: false, tunnel: null }, { actions: { cat: { move: 'STAY' }, mouse: { move: 'W' } }, debug: { cat: 'waiting' } }),
    line(2, { x: 0, y: 1, carrying: false, tunnel: { to: 1, left: 2 } }, { events: [{ type: 'hidingTax', to: 'both' }] }),
    line(3, { x: 0, y: 1, carrying: false, tunnel: { to: 1, left: 1 } }),
    line(4, { x: 6, y: 1, carrying: false, tunnel: null }),
  ];
  return lines.map((l) => JSON.stringify(l)).join('\n');
}

test('parseTurnLog turns a meow.tel log into a replay the viewer can show', () => {
  const replay = parseTurnLog(sampleTurnLog(), 'game.jsonl');
  assert.equal(replayProblem(replay), null);
  assert.equal(replay.source, 'meowtel');
  assert.equal(replay.house.params, null);
  const leg = replay.legs[0];
  assert.deepEqual([leg.cat.name, leg.mouse.name], ['me', 'them']);
  assert.deepEqual(leg.start.mouse, { x: 1, y: 1, carrying: false, inHole: null, tunneling: null });
  assert.equal(leg.turns[0].mouse.inHole, 0, 'standing on a hole tile = in that hole');
  assert.deepEqual(leg.turns[1].mouse.tunneling, { to: 1, turnsLeft: 2 });
  assert.deepEqual(leg.turns[1].events, [{ type: 'hidingTax' }]);
  assert.equal(leg.turns[0].catDebug, 'waiting');
  assert.deepEqual(leg.turns[1].mouseAction, { move: 'STAY' }, 'missing actions read as STAY');

  const view = new LegView(replay, 0);
  assert.equal(view.lastFrame, 5);
  assert.deepEqual(view.frame(3).scent, [], 'real logs have no scent');
  assert.ok(view.frame(3).tunnelProgress > 0 && view.frame(4).tunnelProgress > view.frame(3).tunnelProgress);
  assert.ok(view.frame(1).catSeesMouse, 'approximate sight: the mouse 2 tiles ahead of the cat is seen');
  assert.equal(view.frame(3).catSeesMouse, false, 'nobody sees a tunneling mouse');
});

test('parseTurnLog explains files it cannot read', () => {
  assert.throws(() => parseTurnLog('{"a":1}', 'x.jsonl'), /fewer than 2 lines/);
  assert.throws(() => parseTurnLog('{"a":1}\nnope', 'x.jsonl'), /line 2 is not JSON/);
  assert.throws(() => parseTurnLog('{"a":1}\n{"turn":0}', 'x.jsonl'), /no map/);
});

// ------------------------------------------------------------------ what the site serves

const fs = require('node:fs');
const { resolvePublic } = require('../scripts/serve.js');
const WEB = path.join(__dirname, '../web');

test('the dev server only serves web/ and sim/', () => {
  assert.ok(resolvePublic('/web/index.html'));
  assert.ok(resolvePublic('/sim/engine.mjs'));
  for (const url of ['/src/bot.js', '/package.json', '/web/../src/bot.js', '/sim/%2e%2e/src/bot.js', '/%E0%A4%A']) {
    assert.equal(resolvePublic(url), null, url);
  }
});

test('built-in bots: only the starter and the reference bots, never ours', () => {
  const index = JSON.parse(fs.readFileSync(path.join(WEB, 'bots/index.json'), 'utf8'));
  assert.deepEqual(index.map((b) => b.id), ['starter', 'greedy', 'random', 'camper', 'juker', 'timid', 'agustin-like', 'timothy-like', 'apaggi-like', 'idle']);
  for (const bot of index) {
    assert.ok(fs.existsSync(path.join(WEB, 'bots', bot.url)), bot.url);
    // Our bot and its frozen versions (sim/bots/v1.js, ...) are never published.
    assert.doesNotMatch(bot.url, /src\/|\/v\d+\.js$/, bot.url);
  }
  const ours = fs.readFileSync(path.join(__dirname, '../src/bot.js'), 'utf8');
  for (const name of fs.readdirSync(path.join(WEB, 'bots'))) {
    assert.notEqual(fs.readFileSync(path.join(WEB, 'bots', name), 'utf8'), ours, `web/bots/${name} is our bot`);
  }
});

test('the web simulator stores nothing in the browser', () => {
  const sources = fs.readdirSync(path.join(WEB, 'js')).map((f) => fs.readFileSync(path.join(WEB, 'js', f), 'utf8'));
  for (const source of sources) {
    // Comments may talk about storage, and bot-worker.js lists indexedDB among the globals it
    // takes away from bots: neither is a use.
    const code = source
      .replace(/BLOCKED_GLOBALS = \[[\s\S]*?\];/, '')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');
    assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  }
});
