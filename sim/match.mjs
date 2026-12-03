// Matches and arena statistics, shared by the CLI arena (sim/arena.js) and the web arena.
//
// A match on house i = two legs on the same house: leg 1 = A cat vs B mouse, leg 2 = B cat
// vs A mouse, both with the same engine seed. Match score = cat points + mouse points, like
// the real ladder. Everything here is pure (no bots, no I/O): how houses and seeds are
// derived, and how leg results add up to the summary the arena prints.

import { createRng, hashSeed } from './rng.mjs';
import { generateHouse } from './mapgen.mjs';

/**
 * Everything needed to replay house i of an arena run: kind, map, hidden params, seeds.
 * @param {number} seed   the arena's base seed
 * @param {number} index  house number within the run
 * @param {string} [kind] force a house kind (random per house when missing)
 */
function makeHouse(seed, index, kind) {
  const house = generateHouse(createRng(hashSeed(seed, index, 'house')), kind);
  return { index, ...house, legSeed: hashSeed(seed, index, 'leg') };
}

/** Seed for a bot's Math.random in one leg: differs per house, leg and role. */
function botSeed(house, legNumber, role) {
  return hashSeed(house.legSeed, legNumber, role);
}

/** Match points of both sides from the two legs (leg 1: A is the cat, leg 2: A is the mouse). */
function matchPoints(leg1, leg2) {
  return { aPoints: leg1.score.cat + leg2.score.mouse, bPoints: leg1.score.mouse + leg2.score.cat };
}

// ------------------------------------------------------------------ stats

function emptySide() {
  return {
    points: 0, catches: 0, deliveries: 0, hidingTaxPaid: 0,
    ms: 0, turns: 0, errors: 0, timeouts: 0, invalid: 0, outOfTime: 0,
  };
}

/** Adds one leg to a side's totals. `role` is the role that side played in this leg. */
function addLeg(side, leg, role) {
  const s = leg.stats;
  if (role === 'cat') side.catches += s.catches;
  else {
    side.deliveries += s.deliveries;
    side.hidingTaxPaid += s.hidingTax;
  }
  side.ms += s[`${role}Ms`];
  side.turns += s.turnsPlayed;
  side.errors += s.errors[role];
  side.timeouts += s.timeouts[role];
  side.invalid += s.invalid[role];
  side.outOfTime += s.outOfTime[role] ? 1 : 0;
}

/** Mean and half-width of the 95% confidence interval (normal approximation). */
function meanAndCi(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean, ci95: 0 };
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  return { mean, ci95: 1.96 * Math.sqrt(variance / n) };
}

/**
 * Accumulates played houses into the arena summary. Add houses in index order so the
 * summary (and its first error samples) is the same however the houses were scheduled.
 */
class ArenaTally {
  constructor() {
    this.a = emptySide();
    this.b = emptySide();
    this.diffs = [];
    this.byKind = {};
    this.errorSamples = [];
    this.timeoutSamples = [];
    this.replays = 0;          // runs of a leg played again after a timeout (sim/arena.js, untilNoTimeout)
    this.replaySamples = [];   // the timeouts of those runs
    this.wins = 0;
    this.draws = 0;
    this.losses = 0;
  }

  /** @param {{ index: number, kind: string }} house  @param {object[]} legs  [leg1, leg2] results */
  addHouse(house, [leg1, leg2]) {
    const { a, b } = this;
    addLeg(a, leg1, 'cat');
    addLeg(b, leg1, 'mouse');
    addLeg(b, leg2, 'cat');
    addLeg(a, leg2, 'mouse');
    const { aPoints, bPoints } = matchPoints(leg1, leg2);
    a.points += aPoints;
    b.points += bPoints;

    const diff = aPoints - bPoints;
    this.diffs.push(diff);
    if (diff > 0) this.wins++;
    else if (diff < 0) this.losses++;
    else this.draws++;
    const kind = (this.byKind[house.kind] ||= { houses: 0, diffs: [] });
    kind.houses++;
    kind.diffs.push(diff);
    for (const msg of [...leg1.stats.errorMessages, ...leg2.stats.errorMessages]) {
      if (this.errorSamples.length < 5) this.errorSamples.push(`house ${house.index}: ${msg}`);
    }
    // Leg 1: A is the cat; leg 2: A is the mouse.
    const sample = (i, t) => `house ${house.index} leg ${i + 1}: ${(i === 0) === (t.role === 'cat') ? 'A' : 'B'} (${t.role}) turn ${t.turn}, ${t.ms} ms`;
    [leg1, leg2].forEach((leg, i) => {
      for (const t of leg.stats.timeoutCalls || []) {
        if (this.timeoutSamples.length < 10) this.timeoutSamples.push(sample(i, t));
      }
      for (const calls of leg.replayedTimeouts || []) {
        this.replays++;
        for (const t of calls) if (this.replaySamples.length < 10) this.replaySamples.push(sample(i, t));
      }
    });
  }

  get houses() {
    return this.diffs.length;
  }

  /** W/D/L, mean diff with 95% CI, per-side averages and the per-kind breakdown. */
  summary() {
    const houses = this.houses;
    const finish = (side) => ({
      ...side,
      meanPoints: side.points / houses,
      msPerTurn: side.turns ? side.ms / side.turns : 0,
    });
    const kinds = {};
    for (const [kind, k] of Object.entries(this.byKind)) kinds[kind] = { houses: k.houses, ...meanAndCi(k.diffs) };
    return {
      houses,
      wins: this.wins,
      draws: this.draws,
      losses: this.losses,
      diff: meanAndCi(this.diffs),
      sideA: finish(this.a),
      sideB: finish(this.b),
      timeoutSamples: this.timeoutSamples,
      replays: this.replays,
      replaySamples: this.replaySamples,
      kinds,
      errorSamples: this.errorSamples,
    };
  }
}

export { makeHouse, botSeed, matchPoints, meanAndCi, ArenaTally };
