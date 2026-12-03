// Hidden house parameters and house layouts.
//
// The real game never tells the bots these numbers and they change per house. Every value
// below is a GUESS until calibrated against downloaded turn logs of real matches; that is why
// they all live in this one file as plain [min, max] ranges. See docs/SIM_ASSUMPTIONS.md for
// what each one means in the engine.

const HOUSE_KINDS = ['cottage', 'kitchen', 'mansion', 'ranch', 'pantry'];

// A range is { min, max, int }. Helpers keep the tables below short.
const int = (min, max) => ({ min, max, int: true });
const real = (min, max) => ({ min, max, int: false });

/**
 * @typedef {Object} HouseParams
 * @property {number} catViewRange        how far the cat's forward cone reaches (tiles)
 * @property {number} catNearRange        radius the cat sees all around itself (Euclidean)
 * @property {number} mouseViewRange      radius the mouse sees all around itself (Euclidean)
 * @property {number} tableSpotChance     chance per turn the cat spots a visible mouse on a table tile
 * @property {number} scentKeep           share of its strength a scent mark keeps each turn (1 when fresh)
 * @property {number} smellRange          radius around the cat where scent is reported (Euclidean)
 * @property {number} bellRange           max distance the mouse hears the bell (Euclidean)
 * @property {number} bellNoise           bell reading = true distance + uniform(-bellNoise, +bellNoise)
 * @property {number} sprintBellBonus     extra bell range on the turn after a sprint
 * @property {number} staminaMax          cat starts with this, and can't regenerate past it
 * @property {number} sprintCost          stamina spent per sprint (derived: round(staminaMax / 5), see sampleParams)
 * @property {number} staminaRegen        stamina regained on every turn without a sprint
 * @property {number} heavyChance         chance per turn that a carrying mouse can't move
 * @property {number} tunnelTurnsPerTile  tunnel duration = ceil(distance between holes * this)
 * @property {number} cheeseCount         cheeses in the house (constant for the game)
 * @property {number} cheeseRespawnDelay  turns between a delivery/loss and the new cheese
 */

/** Ranges shared by every kind of house. */
const BASE_RANGES = {
  catViewRange: int(5, 9),         // live: 5-9 in every kind (rules.catVisionRange)
  catNearRange: real(1.5, 1.5),     // live: the cat also sees its 8 neighbours (radius 1.42-2), nothing farther behind
  mouseViewRange: int(4, 6),       // live: 4-6 (rules.mouseVisionRange)
  tableSpotChance: real(0.25, 0.45), // live: a mouse on a table in sight was seen 83 of 240 turns (0.35)
  scentKeep: real(0.83, 0.89),       // multiplicative; live fit 0.85-0.88 (replaying our cat, docs/SIM_FIDELITY.md)
  smellRange: real(2, 2),           // live fit: 2 (Euclidean, walls don't block)
  // Heard up to this Euclidean distance (v13 recalibration). Live v12 (113 mouse legs, 37k turns with the cat out of
  // sight): heard on every turn up to 8 tiles, on 96% at 8-10, 64% at 10-12, 31% at 12-14, 10% at 14-16, never
  // beyond 16. This range gives 94/71/29/3% in the sim (v12 vs v12, 30 houses). Readings of 17-26 do happen: that is
  // the noise on a cat 11-13 away (the old range, 20-30, came from those readings).
  bellRange: real(9, 15),
  bellNoise: real(2.5, 3),          // sd of Gaussian noise; live: unbiased, sd 2.75 at every distance
  sprintBellBonus: real(0, 2),      // live, the turn after a sprint: 69/42/15% at 10-16 tiles (about one tile more)
  staminaMax: int(22, 40),         // live: 22-40 (rules.catStaminaMax)
  staminaRegen: real(1, 1),        // real: exactly 1 per turn without a sprint
  heavyChance: real(0.15, 0.35),    // live: 0.18-0.33 per house (both legs of a house agree)
  tunnelTurnsPerTile: real(0.17, 0.33), // per tile of Manhattan distance; live: 0.17-0.33
  cheeseCount: int(3, 6),          // live: 3-6 at the start
  cheeseRespawnDelay: int(5, 12),   // live: one value per house, 5-12
};

/** Per-kind tweaks on top of BASE_RANGES. */
// None today: the live houses showed the same ranges for every kind (layouts differ, see LAYOUT_RANGES).
const KIND_RANGES = {};

/**
 * Layout knobs used by mapgen.js. Width and height are forced odd (walls sit on even
 * coordinates in the recursive-division generator).
 *  - roomMin:        smallest room side when splitting
 *  - roomStopChance: chance to stop splitting a region that is already "room sized" (open halls)
 *  - extraDoorChance: chance that a straight wall tile becomes a doorway (creates loops)
 *  - holes:          number of mouse holes
 *  - tableDensity:   share of floor tiles that become tables
 */
const LAYOUT_RANGES = {
  // live sizes (one per kind in 32 houses): cottage 19x13, kitchen 25x17, pantry 25x17, mansion 29x19, ranch 31x15
  cottage: { width: int(19, 19), height: int(13, 13), roomMin: int(3, 4), roomStopChance: real(0.2, 0.4), extraDoorChance: real(0.04, 0.1), holes: int(4, 4), tableDensity: real(0.05, 0.07) },
  // real kitchen: 25x17, 4 holes, a few big rooms, ~5% tables
  kitchen: { width: int(25, 25), height: int(17, 17), roomMin: int(4, 5), roomStopChance: real(0.3, 0.5), extraDoorChance: real(0.06, 0.12), holes: int(4, 4), tableDensity: real(0.04, 0.06) },
  mansion: { width: int(29, 29), height: int(19, 19), roomMin: int(3, 5), roomStopChance: real(0.1, 0.3), extraDoorChance: real(0.03, 0.07), holes: int(3, 3), tableDensity: real(0.04, 0.06) },
  ranch: { width: int(31, 31), height: int(15, 15), roomMin: int(3, 5), roomStopChance: real(0.2, 0.5), extraDoorChance: real(0.05, 0.1), holes: int(8, 8), tableDensity: real(0.02, 0.04) },
  pantry: { width: int(25, 25), height: int(17, 17), roomMin: int(3, 4), roomStopChance: real(0.2, 0.4), extraDoorChance: real(0.05, 0.1), holes: int(4, 4), tableDensity: real(0.08, 0.11) },
};

function sampleRange(rng, range) {
  return range.int ? rng.int(range.min, range.max) : rng.float(range.min, range.max);
}

function sampleTable(rng, table) {
  const out = {};
  for (const [name, range] of Object.entries(table)) out[name] = sampleRange(rng, range);
  return out;
}

function checkKind(kind) {
  if (!HOUSE_KINDS.includes(kind)) {
    throw new Error(`unknown house kind "${kind}" (expected one of ${HOUSE_KINDS.join(', ')})`);
  }
}

/** @returns {HouseParams} */
function sampleParams(rng, houseKind) {
  checkKind(houseKind);
  const params = sampleTable(rng, { ...BASE_RANGES, ...KIND_RANGES[houseKind] });
  // Real logs: sprint cost 5 with max 23, 6 with max 30.
  params.sprintCost = Math.round(params.staminaMax / 5);
  return params;
}

function sampleLayout(rng, houseKind) {
  checkKind(houseKind);
  const layout = sampleTable(rng, LAYOUT_RANGES[houseKind]);
  layout.width |= 1; // force odd
  layout.height |= 1;
  return layout;
}

export { HOUSE_KINDS, BASE_RANGES, KIND_RANGES, LAYOUT_RANGES, sampleParams, sampleLayout };
