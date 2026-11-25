// Plays legs, matches and arenas in the browser: the web counterpart of sim/arena.js.
//
// Same engine (runLegAsync), same houses and seeds (sim/match.mjs) as the CLI; the only
// difference is that each bot runs in its own Web Worker (worker-bot.js) instead of node:vm.
// Given the same bot files and seed, a game here is the same game as in the CLI, as long as no
// call is slow enough to time out (timing is the one thing that depends on the machine).

import { DEFAULT_RULES, runLegAsync } from '../../sim/engine.mjs';
import { ArenaTally, botSeed, makeHouse, matchPoints } from '../../sim/match.mjs';
import { WorkerBot } from './worker-bot.js';
import { makeReplay } from './replay.js';

/** Thrown (and caught by the callers' UI) when the user stops a run. */
export class Cancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'Cancelled';
  }
}

/**
 * Plays one leg. `cat` and `mouse` are bot files: { name, source }.
 * @param {{ house: object, legNumber: number, cat: object, mouse: object, record?: boolean,
 *           signal?: AbortSignal, onTurn?: (turn: number) => void }} options
 */
export async function playLeg({ house, legNumber, cat, mouse, record = true, signal, onTurn }) {
  const catBot = new WorkerBot({ ...cat, seed: botSeed(house, legNumber, 'cat') });
  const mouseBot = new WorkerBot({ ...mouse, seed: botSeed(house, legNumber, 'mouse') });
  try {
    return await runLegAsync({
      map: house.map,
      params: house.params,
      seed: house.legSeed,
      catBot,
      mouseBot,
      record,
      onTurn: (turn) => {
        if (signal && signal.aborted) throw new Cancelled();
        if (onTurn) onTurn(turn);
      },
    });
  } finally {
    catBot.dispose();
    mouseBot.dispose();
  }
}

/**
 * Plays house `index` of seed `seed` and returns a replay.
 * @param {{ seed: number, index?: number, kind?: string, legs: { cat: object, mouse: object }[],
 *           signal?: AbortSignal, onProgress?: (fraction: number) => void }} options
 *   legs: one or two entries; entry i is played as leg i + 1 (which picks the bots' seeds).
 */
export async function playReplay({ seed, index = 0, kind, legs, signal, onProgress }) {
  const house = makeHouse(seed, index, kind);
  const played = [];
  for (const [i, { cat, mouse }] of legs.entries()) {
    const result = await playLeg({
      house,
      legNumber: i + 1,
      cat,
      mouse,
      signal,
      onTurn: (turn) => onProgress && onProgress((i + turn / DEFAULT_RULES.maxTurns) / legs.length),
    });
    played.push({ leg: i + 1, cat: { name: cat.name }, mouse: { name: mouse.name }, result });
  }
  return makeReplay({ house, seed, rules: DEFAULT_RULES, legs: played });
}

/** Both legs of an arena house, as the CLI plays them: leg 1 = A cat, leg 2 = B cat. */
export function arenaLegs(a, b) {
  return [{ cat: a, mouse: b }, { cat: b, mouse: a }];
}

/** How many legs to play at once: each leg keeps two workers busy. */
export function defaultConcurrency() {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  return Math.max(1, Math.min(4, Math.floor(cores / 2)));
}

/**
 * Bot A vs bot B over `houses` houses, both legs each, like `node sim/arena.js`.
 * Legs run in parallel; houses are added to the tally in index order, so the summary does
 * not depend on which leg finished first.
 * @param {{ a: object, b: object, houses: number, seed: number, kind?: string, signal?: AbortSignal,
 *           concurrency?: number, onHouse?: (row: object, summary: object, done: number) => void }} options
 *   onHouse is called once per house in index order, with its row for the houses table.
 * @returns {Promise<object>} the final summary (ArenaTally.summary() plus run info)
 */
export async function runArena({ a, b, houses, seed, kind, signal, concurrency = defaultConcurrency(), onHouse }) {
  const started = performance.now();
  const tally = new ArenaTally();
  const jobs = [];
  for (let index = 0; index < houses; index++) {
    const house = makeHouse(seed, index, kind);
    arenaLegs(a, b).forEach((bots, i) => jobs.push({ house, legNumber: i + 1, ...bots }));
  }

  const results = new Array(houses).fill(null).map(() => []);
  let nextJob = 0;
  let nextToTally = 0;

  // Adds every house whose two legs are done, as long as all houses before it are done too.
  const flush = () => {
    while (nextToTally < houses && results[nextToTally].filter(Boolean).length === 2) {
      const house = jobs[nextToTally * 2].house;
      const legs = results[nextToTally];
      tally.addHouse(house, legs);
      const { aPoints, bPoints } = matchPoints(legs[0], legs[1]);
      const row = { index: house.index, kind: house.kind, size: `${house.map.width}x${house.map.height}`, aPoints, bPoints };
      nextToTally++;
      if (onHouse) onHouse(row, tally.summary(), nextToTally);
    }
  };

  const worker = async () => {
    while (nextJob < jobs.length) {
      if (signal && signal.aborted) throw new Cancelled();
      const job = jobs[nextJob++];
      const result = await playLeg({ ...job, record: false, signal });
      results[job.house.index][job.legNumber - 1] = result;
      flush();
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

  return {
    ...tally.summary(),
    a: a.name, b: b.name, seed, kind: kind || 'all',
    seconds: (performance.now() - started) / 1000,
  };
}
