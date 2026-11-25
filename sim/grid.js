'use strict';
// Grid helpers shared by the map generator and the engine: tile queries, line of sight, BFS.

const DIR_NAMES = ['N', 'S', 'E', 'W'];
const DIRS = { N: { dx: 0, dy: -1 }, S: { dx: 0, dy: 1 }, E: { dx: 1, dy: 0 }, W: { dx: -1, dy: 0 } };

class Grid {
  /** @param {{ width: number, height: number, rows: string[], holes: { x: number, y: number }[] }} map */
  constructor(map) {
    this.width = map.width;
    this.height = map.height;
    this.rows = map.rows;
    this.holeIndex = new Map(); // tile key -> hole number
    (map.holes || []).forEach((hole, i) => this.holeIndex.set(this.key(hole.x, hole.y), i));
  }

  key(x, y) {
    return y * this.width + x;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** The tile character; anything outside the map counts as wall. */
  tile(x, y) {
    return this.inBounds(x, y) ? this.rows[y][x] : '#';
  }

  /** Floor and tables: where the cat can walk (and what the mouse crosses between holes). */
  isFloor(x, y) {
    const t = this.tile(x, y);
    return t === '.' || t === 'T';
  }

  isMouseWalkable(x, y) {
    return this.isFloor(x, y) || this.tile(x, y) === 'H';
  }

  /** Walls and holes block sight; floor and tables don't. */
  isTransparent(x, y) {
    return this.isFloor(x, y);
  }

  /** @returns {number | null} */
  holeAt(x, y) {
    const hole = this.holeIndex.get(this.key(x, y));
    return hole === undefined ? null : hole;
  }
}

/**
 * Bresenham line from (x0, y0) to (x1, y1). Sight is blocked if any tile strictly between
 * the two ends is not transparent. The end tile itself is always "seen" (so the wall that
 * stops your view is visible too).
 */
function hasLineOfSight(grid, x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if ((x !== x0 || y !== y0) && !grid.isTransparent(x, y)) return false;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/**
 * Breadth-first distances from (sx, sy) over tiles where passable(x, y) is true.
 * @returns {Int32Array} distance per tile key, -1 when unreachable
 */
function bfsDistances(grid, sx, sy, passable) {
  const dist = new Int32Array(grid.width * grid.height).fill(-1);
  const queue = [grid.key(sx, sy)];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head];
    const x = k % grid.width;
    const y = (k - x) / grid.width;
    for (const name of DIR_NAMES) {
      const nx = x + DIRS[name].dx;
      const ny = y + DIRS[name].dy;
      if (!grid.inBounds(nx, ny)) continue;
      const nk = grid.key(nx, ny);
      if (dist[nk] !== -1 || !passable(nx, ny)) continue;
      dist[nk] = dist[k] + 1;
      queue.push(nk);
    }
  }
  return dist;
}

module.exports = { DIR_NAMES, DIRS, Grid, hasLineOfSight, bfsDistances };
