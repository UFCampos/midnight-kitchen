'use strict';
// Random house generator.
//
// Layout = recursive division: start with one big room, split it with a wall that has a
// doorway, recurse into both halves. That gives a connected "house" of rooms. Then:
//   1. extra doorways are punched into straight walls, so there are loops to run around,
//   2. mouse holes are placed in wall tiles that touch exactly one floor tile (the entrance),
//   3. tables are scattered in small clusters.
// Walls sit on even coordinates and doorways on odd ones, which is what keeps every split
// from blocking an earlier doorway.

const { HOUSE_KINDS, sampleParams, sampleLayout } = require('./params');
const { DIR_NAMES, DIRS, Grid, bfsDistances } = require('./grid');

const MAX_ATTEMPTS = 50;

/**
 * @param {import('./rng').Rng} rng
 * @param {string} [houseKind] one of HOUSE_KINDS; random when missing
 * @returns {{ map: object, params: import('./params').HouseParams, kind: string }}
 */
function generateHouse(rng, houseKind) {
  const kind = houseKind || rng.pick(HOUSE_KINDS);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const layout = sampleLayout(rng, kind);
    const map = buildMap(generateRows(rng, layout));
    if (validateMap(map).ok && map.holes.length >= 2) {
      return { map, params: sampleParams(rng, kind), kind };
    }
  }
  throw new Error(`could not generate a valid ${kind} in ${MAX_ATTEMPTS} attempts`);
}

/** Builds the character grid (array of char arrays turned into strings at the end). */
function generateRows(rng, layout) {
  const { width, height } = layout;
  const cells = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      row.push(border ? '#' : '.');
    }
    cells.push(row);
  }
  divide(cells, rng, layout, 1, 1, width - 2, height - 2);
  addExtraDoors(cells, rng, layout.extraDoorChance);
  placeHoles(cells, rng, layout.holes);
  placeTables(cells, rng, layout.tableDensity);
  return cells.map((row) => row.join(''));
}

/** Recursive division of the open region [x0..x1] x [y0..y1] (all odd bounds). */
function divide(cells, rng, layout, x0, y0, x1, y1) {
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const { roomMin } = layout;
  const canSplitX = w >= 2 * roomMin + 1; // a vertical wall needs roomMin floor on each side
  const canSplitY = h >= 2 * roomMin + 1;
  if (!canSplitX && !canSplitY) return;
  // Leave some medium rooms unsplit: houses have halls, not just closets.
  if (w <= 3 * roomMin && h <= 3 * roomMin && rng.chance(layout.roomStopChance)) return;

  const splitX = canSplitX && (!canSplitY || w > h || (w === h && rng.chance(0.5)));
  if (splitX) {
    const wx = randomWithParity(rng, x0 + roomMin, x1 - roomMin, 0);
    if (wx === null) return;
    for (let y = y0; y <= y1; y++) cells[y][wx] = '#';
    cells[randomWithParity(rng, y0, y1, 1)][wx] = '.';
    divide(cells, rng, layout, x0, y0, wx - 1, y1);
    divide(cells, rng, layout, wx + 1, y0, x1, y1);
  } else {
    const wy = randomWithParity(rng, y0 + roomMin, y1 - roomMin, 0);
    if (wy === null) return;
    for (let x = x0; x <= x1; x++) cells[wy][x] = '#';
    cells[wy][randomWithParity(rng, x0, x1, 1)] = '.';
    divide(cells, rng, layout, x0, y0, x1, wy - 1);
    divide(cells, rng, layout, x0, wy + 1, x1, y1);
  }
}

/** Random integer in [lo, hi] with value % 2 === parity, or null if there is none. */
function randomWithParity(rng, lo, hi, parity) {
  const options = [];
  for (let v = lo; v <= hi; v++) if (v % 2 === parity) options.push(v);
  return options.length ? rng.pick(options) : null;
}

/** Turns some straight interior wall tiles (floor on two opposite sides) into doorways. */
function addExtraDoors(cells, rng, chance) {
  const height = cells.length;
  const width = cells[0].length;
  const open = (x, y) => cells[y][x] !== '#';
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (cells[y][x] !== '#') continue;
      const horizontalPass = open(x - 1, y) && open(x + 1, y) && !open(x, y - 1) && !open(x, y + 1);
      const verticalPass = open(x, y - 1) && open(x, y + 1) && !open(x - 1, y) && !open(x + 1, y);
      if ((horizontalPass || verticalPass) && rng.chance(chance)) cells[y][x] = '.';
    }
  }
}

/**
 * Holes go in wall tiles with exactly one floor neighbour (the entrance). Holes are kept
 * apart from each other so they spread around the house; the spacing relaxes if needed.
 */
function placeHoles(cells, rng, wanted) {
  const height = cells.length;
  const width = cells[0].length;
  const floorNeighbours = (x, y) => DIR_NAMES
    .map((d) => [x + DIRS[d].dx, y + DIRS[d].dy])
    .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < width && ny < height && cells[ny][nx] === '.');

  const candidates = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (cells[y][x] !== '#') continue;
      const around = floorNeighbours(x, y);
      if (around.length === 1) candidates.push({ x, y, entrance: around[0] });
    }
  }
  rng.shuffle(candidates);

  const chosen = [];
  let spacing = Math.max(4, Math.floor((width + height) / 4));
  while (chosen.length < wanted && spacing >= 2) {
    for (const c of candidates) {
      if (chosen.length >= wanted) break;
      const tooClose = chosen.some((h) => Math.abs(h.x - c.x) + Math.abs(h.y - c.y) < spacing
        || (h.entrance[0] === c.entrance[0] && h.entrance[1] === c.entrance[1]));
      if (!tooClose) chosen.push(c);
    }
    spacing -= 1;
  }
  for (const hole of chosen) cells[hole.y][hole.x] = 'H';
}

/** Scatters tables in clusters of 1-4 tiles, never on a hole entrance. */
function placeTables(cells, rng, density) {
  const height = cells.length;
  const width = cells[0].length;
  const isEntrance = (x, y) => DIR_NAMES.some((d) => {
    const nx = x + DIRS[d].dx;
    const ny = y + DIRS[d].dy;
    return nx >= 0 && ny >= 0 && nx < width && ny < height && cells[ny][nx] === 'H';
  });
  const floor = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) if (cells[y][x] === '.' && !isEntrance(x, y)) floor.push([x, y]);
  }
  let toPlace = Math.round(floor.length * density);
  for (let tries = 0; toPlace > 0 && tries < floor.length * 4; tries++) {
    let [x, y] = rng.pick(floor);
    const clusterSize = rng.int(1, 4);
    for (let i = 0; i < clusterSize && toPlace > 0; i++) {
      if (cells[y][x] === '.' && !isEntrance(x, y)) {
        cells[y][x] = 'T';
        toPlace--;
      }
      const d = DIRS[rng.pick(DIR_NAMES)];
      if (cells[y + d.dy] && cells[y + d.dy][x + d.dx] === '.') { x += d.dx; y += d.dy; }
    }
  }
}

/**
 * Builds a GameMap (exactly the shape of setup.map) from rows. Holes are numbered in
 * reading order; each entrance is the hole's floor/table neighbour.
 * Also handy for hand-written test maps.
 */
function buildMap(rows) {
  const grid = new Grid({ width: rows[0].length, height: rows.length, rows, holes: [] });
  const holes = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (grid.tile(x, y) !== 'H') continue;
      const entrance = DIR_NAMES
        .map((d) => ({ x: x + DIRS[d].dx, y: y + DIRS[d].dy }))
        .find((p) => grid.isFloor(p.x, p.y));
      holes.push({ x, y, entrance: entrance || null });
    }
  }
  return { width: grid.width, height: grid.height, rows: rows.slice(), holes };
}

/**
 * Checks the guarantees the engine and the bots rely on.
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validateMap(map) {
  const errors = [];
  if (map.rows.length !== map.height) errors.push('rows.length != height');
  if (map.rows.some((row) => row.length !== map.width)) errors.push('a row has the wrong width');
  if (map.rows.some((row) => /[^#.TH]/.test(row))) errors.push('unknown tile character');
  if (errors.length) return { ok: false, errors };

  const grid = new Grid(map);
  const floor = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (grid.isFloor(x, y)) floor.push([x, y]);
      const edge = x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1;
      if (edge && grid.isFloor(x, y)) errors.push(`floor on the border at ${x},${y}`);
    }
  }
  if (floor.length === 0) return { ok: false, errors: [...errors, 'no floor'] };

  // Connected floor: one BFS from any floor tile must reach all of them.
  const dist = bfsDistances(grid, floor[0][0], floor[0][1], (x, y) => grid.isFloor(x, y));
  const unreached = floor.filter(([x, y]) => dist[grid.key(x, y)] === -1);
  if (unreached.length) errors.push(`${unreached.length} floor tiles unreachable, e.g. ${unreached[0]}`);

  // Holes: exactly one floor neighbour, which is the declared entrance; no two holes touching.
  map.holes.forEach((hole, i) => {
    if (grid.tile(hole.x, hole.y) !== 'H') errors.push(`hole ${i} is not on an H tile`);
    const around = DIR_NAMES.map((d) => ({ x: hole.x + DIRS[d].dx, y: hole.y + DIRS[d].dy }));
    const floorAround = around.filter((p) => grid.isFloor(p.x, p.y));
    if (floorAround.length !== 1) errors.push(`hole ${i} has ${floorAround.length} floor neighbours`);
    else if (!hole.entrance || floorAround[0].x !== hole.entrance.x || floorAround[0].y !== hole.entrance.y) {
      errors.push(`hole ${i} entrance mismatch`);
    }
    if (around.some((p) => grid.tile(p.x, p.y) === 'H')) errors.push(`hole ${i} touches another hole`);
  });
  const hTiles = map.rows.join('').split('').filter((c) => c === 'H').length;
  if (hTiles !== map.holes.length) errors.push('H tiles and holes[] disagree');

  return { ok: errors.length === 0, errors };
}

module.exports = { generateHouse, buildMap, validateMap };
