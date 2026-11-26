// Seeded pseudo-random numbers. Everything random in the simulator (house layout, hidden
// parameters, engine rolls, the bots' Math.random) comes from one of these streams, so the
// same seed always replays the same game.

/**
 * mulberry32: a tiny 32-bit PRNG. Fast and statistically fine for simulations.
 * Also injected verbatim into the bot sandbox (see loadBot.js), so keep it self-contained.
 * @param {number} seed
 * @returns {() => number} floats in [0, 1)
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mixes any number of values (numbers or strings) into one 32-bit seed (FNV-1a).
 * Used to derive independent streams, e.g. hashSeed(seed, houseIndex, 'engine').
 */
function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    }
    // Separator, so ('1', '23') and ('12', '3') give different seeds.
    h = Math.imul(h ^ 0xff, 0x01000193);
  }
  return h >>> 0;
}

/**
 * @typedef {Object} Rng
 * @property {() => number} next                     float in [0, 1)
 * @property {(lo: number, hi: number) => number} float   float in [lo, hi)
 * @property {(lo: number, hi: number) => number} int     integer in [lo, hi], both ends included
 * @property {(p: number) => boolean} chance          true with probability p
 * @property {() => number} normal                   standard normal (mean 0, sd 1), Box-Muller
 * @property {<T>(items: T[]) => T} pick              one random element
 * @property {<T>(items: T[]) => T[]} shuffle         shuffles in place and returns the array
 */

/** @param {number} seed @returns {Rng} */
function createRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    float: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
      return items;
    },
  };
}

export { mulberry32, hashSeed, createRng };
