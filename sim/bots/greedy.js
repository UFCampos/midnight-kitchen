// Greedy reference bot: a plausible stand-in for the house bot "Timothy".
// No prediction, no parameter learning, just the obvious move every turn.
//
// Cat:   chase the mouse when seen (sprint when it is close and straight ahead), otherwise go
//        to where it was last seen / heard of, otherwise follow the strongest scent,
//        otherwise patrol the cheeses one after another.
// Mouse: hide when the cat is close; otherwise walk to the nearest cheese, carry it to the
//        nearest hole; tunnel to the hole closest to the cheese when that saves a long walk.

const STEPS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const DIR_NAMES = ['N', 'S', 'E', 'W'];
const DANGER_DISTANCE = 4; // mouse hides / flees when the cat is about this close
const TUNNEL_SAVING = 8; // mouse tunnels when it saves at least this many steps
const MEMORY_TURNS = 12; // cat forgets a last-known position after this long

function createBot(setup) {
  const map = setup.map;
  const W = map.width;
  const H = map.height;
  const key = (x, y) => y * W + x;

  function tile(x, y) {
    return x < 0 || y < 0 || x >= W || y >= H ? '#' : map.rows[y][x];
  }
  function isFloor(x, y) {
    const t = tile(x, y);
    return t === '.' || t === 'T';
  }

  /**
   * BFS from (sx, sy) to the nearest target tile. Floor is walkable; other tiles only when
   * they are a target (so a mouse can path *into* a hole). Returns the first step or null.
   */
  function firstStep(sx, sy, targets) {
    const targetKeys = new Set(targets.map((t) => key(t[0], t[1])));
    if (targetKeys.has(key(sx, sy))) return { dir: 'STAY', dist: 0, path: [] };
    const parent = new Map([[key(sx, sy), -1]]);
    const queue = [key(sx, sy)];
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head];
      const x = k % W;
      const y = (k - x) / W;
      for (const d of DIR_NAMES) {
        const nx = x + STEPS[d][0];
        const ny = y + STEPS[d][1];
        const nk = key(nx, ny);
        if (parent.has(nk)) continue;
        const isTarget = targetKeys.has(nk);
        if (!isTarget && !isFloor(nx, ny)) continue;
        parent.set(nk, k);
        if (isTarget) return unwind(parent, nk, key(sx, sy));
        queue.push(nk);
      }
    }
    return null;
  }

  function unwind(parent, end, start) {
    const path = [];
    for (let k = end; k !== start; k = parent.get(k)) path.unshift([k % W, Math.floor(k / W)]);
    const [fx, fy] = path[0];
    const [sx, sy] = [start % W, Math.floor(start / W)];
    const dir = DIR_NAMES.find((d) => sx + STEPS[d][0] === fx && sy + STEPS[d][1] === fy);
    return { dir, dist: path.length, path };
  }

  return setup.role === 'cat' ? createCat() : createMouse();

  // ------------------------------------------------------------------ cat
  function createCat() {
    let lastKnown = null; // { x, y, turn }
    let patrolIndex = 0;

    return function act(obs) {
      const me = obs.you;
      for (const e of obs.events) {
        if (e.type === 'caught') {
          const hole = map.holes[e.respawnHole];
          lastKnown = { x: hole.entrance.x, y: hole.entrance.y, turn: obs.turn };
        } else if (e.type === 'pickup' || e.type === 'dropped') {
          lastKnown = { x: e.x, y: e.y, turn: obs.turn };
        }
      }

      if (obs.mouse) {
        lastKnown = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
        const step = firstStep(me.x, me.y, [[obs.mouse.x, obs.mouse.y]]);
        if (step && step.dir !== 'STAY') {
          const straight = step.path.length >= 2 && sameDirection(me, step.path[0], step.path[1]);
          return {
            move: step.dir,
            sprint: step.dist <= 3 && straight,
            debug: 'chasing mouse at ' + obs.mouse.x + ',' + obs.mouse.y,
            debugTiles: step.path.map((t) => [t[0], t[1], 1]),
          };
        }
      }

      if (lastKnown && (lastKnown.x !== me.x || lastKnown.y !== me.y) && obs.turn - lastKnown.turn <= MEMORY_TURNS) {
        const step = firstStep(me.x, me.y, [[lastKnown.x, lastKnown.y]]);
        if (step) return { move: step.dir, debug: 'going to last known ' + lastKnown.x + ',' + lastKnown.y };
      }
      lastKnown = null;

      const scent = obs.scent.filter((s) => s[0] !== me.x || s[1] !== me.y);
      if (scent.length) {
        const best = scent.reduce((a, b) => (b[2] > a[2] ? b : a));
        const step = firstStep(me.x, me.y, [[best[0], best[1]]]);
        if (step) return { move: step.dir, debug: 'following scent ' + best[2] };
      }

      const spots = obs.cheese.length ? obs.cheese : map.holes.map((h) => [h.entrance.x, h.entrance.y]);
      const spot = spots[patrolIndex % spots.length];
      const step = firstStep(me.x, me.y, [spot]);
      if (!step || step.dist <= 1) patrolIndex++;
      return { move: step ? step.dir : 'STAY', debug: 'patrolling ' + spot[0] + ',' + spot[1] };
    };
  }

  function sameDirection(from, a, b) {
    return a[0] - from.x === b[0] - a[0] && a[1] - from.y === b[1] - a[1];
  }

  // ---------------------------------------------------------------- mouse
  function createMouse() {
    const holeTiles = map.holes.map((h) => [h.x, h.y]);

    return function act(obs) {
      const me = obs.you;
      if (me.tunneling) return { move: 'STAY', debug: 'in the tunnel' };

      let catDistance = Infinity;
      if (obs.cat) catDistance = Math.abs(obs.cat.x - me.x) + Math.abs(obs.cat.y - me.y);
      else if (obs.bell !== null) catDistance = obs.bell;
      const danger = catDistance <= DANGER_DISTANCE;

      if (me.inHole !== null) {
        if (danger) return { move: 'STAY', debug: 'hiding, cat at ~' + catDistance };
        if (!obs.cheese.length) return { move: 'STAY', debug: 'no cheese, waiting' };
        const here = firstStep(me.x, me.y, obs.cheese);
        const best = bestHoleForCheese(obs.cheese);
        if (best && best.hole !== me.inHole && (!here || here.dist - best.dist >= TUNNEL_SAVING)) {
          return { move: 'STAY', tunnel: best.hole, debug: 'tunnel to hole ' + best.hole };
        }
        return { move: here ? here.dir : 'STAY', debug: 'leaving hole for cheese' };
      }

      if (me.carrying || danger || !obs.cheese.length) {
        const step = firstStep(me.x, me.y, holeTiles);
        const why = me.carrying ? 'carrying home' : danger ? 'fleeing, cat at ~' + catDistance : 'no cheese';
        return { move: step ? step.dir : 'STAY', debug: why };
      }

      const step = firstStep(me.x, me.y, obs.cheese);
      return { move: step ? step.dir : 'STAY', debug: 'going for cheese' };
    };
  }

  /** The hole whose entrance is closest (walking) to any cheese. */
  function bestHoleForCheese(cheese) {
    let best = null;
    map.holes.forEach((h, i) => {
      const step = firstStep(h.entrance.x, h.entrance.y, cheese);
      if (step && (!best || step.dist < best.dist)) best = { hole: i, dist: step.dist + 1 };
    });
    return best;
  }
}

if (typeof module !== 'undefined') module.exports = { createBot };
