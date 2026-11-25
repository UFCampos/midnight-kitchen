// Camper reference bot: a model of Timothy's cat on meow.tel (replays/cottage-timothy-cat_vs_us-mouse.jsonl,
// docs/REPLAY_ANALYSIS.md). The cat walks to one central tile and stays there all game, turning to
// look N and S in turn; it wins by hiding tax against a mouse that is afraid of it.
// The mouse half is the greedy mouse (same as sim/bots/greedy.js).
//
// Camp tile: the floor tile closest to the farthest hole entrance (ties: smallest total distance
// to the entrances). On the replayed cottage this picks 10,4, exactly where Timothy stood.

const STEPS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const DIR_NAMES = ['N', 'S', 'E', 'W'];
const POUNCE_DISTANCE = 2; // the camper only leaves its tile for a mouse this close
const DANGER_DISTANCE = 4; // greedy mouse: hides / flees when the cat is about this close
const TUNNEL_SAVING = 8; // greedy mouse: tunnels when it saves at least this many steps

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

  /** BFS to the nearest target (targets may be holes). Returns the first step or null. */
  function firstStep(sx, sy, targets) {
    const targetKeys = new Set(targets.map((t) => key(t[0], t[1])));
    if (targetKeys.has(key(sx, sy))) return { dir: 'STAY', dist: 0 };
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
        if (isTarget) {
          // Walk back to the first step.
          let first = nk;
          let dist = 1;
          while (parent.get(first) !== key(sx, sy)) { first = parent.get(first); dist++; }
          const fx = first % W;
          const fy = (first - fx) / W;
          return { dir: DIR_NAMES.find((dd) => sx + STEPS[dd][0] === fx && sy + STEPS[dd][1] === fy), dist };
        }
        queue.push(nk);
      }
    }
    return null;
  }

  /** Steps from every floor tile to (x, y). */
  function distanceFrom(x0, y0) {
    const dist = new Map([[key(x0, y0), 0]]);
    const queue = [[x0, y0]];
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      for (const d of DIR_NAMES) {
        const nx = x + STEPS[d][0];
        const ny = y + STEPS[d][1];
        if (!isFloor(nx, ny) || dist.has(key(nx, ny))) continue;
        dist.set(key(nx, ny), dist.get(key(x, y)) + 1);
        queue.push([nx, ny]);
      }
    }
    return dist;
  }

  return setup.role === 'cat' ? createCamperCat() : createMouse();

  // ------------------------------------------------------------ camper cat
  function createCamperCat() {
    const fromEntrance = map.holes.map((h) => distanceFrom(h.entrance.x, h.entrance.y));
    let camp = null;
    let bestMax = Infinity;
    let bestSum = Infinity;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isFloor(x, y)) continue;
        const ds = fromEntrance.map((d) => (d.has(key(x, y)) ? d.get(key(x, y)) : 1e9));
        const max = Math.max(...ds);
        const sum = ds.reduce((a, b) => a + b, 0);
        if (max < bestMax || (max === bestMax && sum < bestSum)) { camp = [x, y]; bestMax = max; bestSum = sum; }
      }
    }
    let lookNorth = true;

    return function act(obs) {
      const me = obs.you;
      if (obs.mouse && Math.abs(obs.mouse.x - me.x) + Math.abs(obs.mouse.y - me.y) <= POUNCE_DISTANCE) {
        const step = firstStep(me.x, me.y, [[obs.mouse.x, obs.mouse.y]]);
        if (step && step.dir !== 'STAY') return { move: step.dir, debug: 'pouncing' };
      }
      if (!camp || (me.x === camp[0] && me.y === camp[1])) {
        lookNorth = !lookNorth;
        return { move: 'STAY', look: lookNorth ? 'N' : 'S', debug: 'camping' };
      }
      const step = firstStep(me.x, me.y, [camp]);
      return { move: step ? step.dir : 'STAY', debug: 'going to camp ' + camp[0] + ',' + camp[1] };
    };
  }

  // ---------------------------------------------------------- greedy mouse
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
        return { move: step ? step.dir : 'STAY', debug: me.carrying ? 'carrying home' : 'fleeing / no cheese' };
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
