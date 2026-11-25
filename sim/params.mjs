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
 * @property {number} scentDecay          scent strength lost per turn (linear, 1 -> 0)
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
  catViewRange: int(5, 8),
  catNearRange: real(1.5, 2.5),
  mouseViewRange: int(3, 5),       // real: 4 in both replayed houses (exposed as rules.mouseVisionRange)
  tableSpotChance: real(0.1, 0.35),
  scentDecay: real(0.04, 0.12),
  smellRange: real(2, 4),
  bellRange: real(6, 11),
  bellNoise: real(0.5, 1.5),
  sprintBellBonus: real(3, 6),
  staminaMax: int(20, 32),         // real: 23, 30 (exposed as rules.catStaminaMax)
  staminaRegen: real(1, 1),        // real: exactly 1 per turn without a sprint
  heavyChance: real(0.2, 0.5),
  tunnelTurnsPerTile: real(0.15, 0.4),
  cheeseCount: int(5, 6),          // real: 5 (cottage), 6 (kitchen)
  cheeseRespawnDelay: int(3, 10),
};

/** Per-kind tweaks on top of BASE_RANGES. */
const KIND_RANGES = {
  cottage: { catViewRange: int(5, 8) },  // real: 7
  kitchen: { catViewRange: int(5, 7) },  // real: 6
  mansion: { catViewRange: int(6, 10) },
  ranch: { tunnelTurnsPerTile: real(0.1, 0.3) },
  pantry: { tableSpotChance: real(0.1, 0.25) },
};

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
  cottage: { width: int(15, 21), height: int(11, 15), roomMin: int(3, 4), roomStopChance: real(0.2, 0.4), extraDoorChance: real(0.04, 0.1), holes: int(3, 5), tableDensity: real(0.03, 0.07) },
  // real kitchen: 25x17, 4 holes, a few big rooms, ~5% tables
  kitchen: { width: int(23, 27), height: int(15, 19), roomMin: int(4, 5), roomStopChance: real(0.3, 0.5), extraDoorChance: real(0.06, 0.12), holes: int(4, 4), tableDensity: real(0.04, 0.07) },
  mansion: { width: int(29, 41), height: int(21, 31), roomMin: int(3, 5), roomStopChance: real(0.1, 0.3), extraDoorChance: real(0.03, 0.07), holes: int(3, 5), tableDensity: real(0.02, 0.05) },
  ranch: { width: int(25, 37), height: int(15, 23), roomMin: int(3, 5), roomStopChance: real(0.2, 0.5), extraDoorChance: real(0.05, 0.1), holes: int(8, 14), tableDensity: real(0.02, 0.05) },
  pantry: { width: int(19, 31), height: int(13, 21), roomMin: int(3, 4), roomStopChance: real(0.2, 0.4), extraDoorChance: real(0.05, 0.1), holes: int(4, 7), tableDensity: real(0.15, 0.25) },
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
