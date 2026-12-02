'use strict';
// Replays one arena leg (same seed, house and leg as sim/arena.js) several times and times every act call of both
// bots, to tell a slow bot from a pause of the whole process: a call that is slow in the bot is slow on every run,
// a pause lands somewhere else each time (and slows both bots' calls on that turn). Use it on the timeouts an
// arena run lists under "First timeouts".
//
// usage: node scripts/replay-leg-timing.js <botA> <botB> <seed> <house> <leg> [runs=3] [strict=1]

const path = require('node:path');
const REPO = path.join(__dirname, '..');
const { runLeg } = require(REPO + '/sim/engine.mjs');
const { makeHouse, botSeed } = require(REPO + '/sim/match.mjs');
const { loadBot } = require(REPO + '/sim/loadBot.js');
const [aFile, bFile, seedArg, houseArg, legArg, runsArg = '3', strictArg = '1'] = process.argv.slice(2);
const house = makeHouse(Number(seedArg), Number(houseArg), undefined);
const leg = Number(legArg);
const catFile = leg === 1 ? aFile : bFile;
const mouseFile = leg === 1 ? bFile : aFile;
for (let run = 1; run <= Number(runsArg); run++) {
  const calls = [];
  const timed = (file, role) => {
    const create = loadBot(path.resolve(file), { seed: botSeed(house, leg, role), hardTimeout: strictArg === '1' });
    return (setup) => {
      const act = create(setup);
      const w = (obs) => { const t = process.hrtime.bigint(); const out = act(obs); calls.push({ role, turn: obs.turn, ms: Number(process.hrtime.bigint() - t) / 1e6 }); return out; };
      w.drainLogs = act.drainLogs;
      return w;
    };
  };
  const r = runLeg({ map: house.map, params: house.params, seed: house.legSeed, catCreate: timed(catFile, 'cat'), mouseCreate: timed(mouseFile, 'mouse') });
  calls.sort((x, y) => y.ms - x.ms);
  console.log(`run ${run}: house ${houseArg} (${house.kind} ${house.map.width}x${house.map.height}) leg ${leg}, timeouts cat ${r.stats.timeouts.cat} mouse ${r.stats.timeouts.mouse}; slowest: ${calls.slice(0, 4).map((c) => `${c.role} t${c.turn} ${c.ms.toFixed(1)}ms`).join(', ')}`);
}
