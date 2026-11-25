// Juker reference bot: a model of Agustin's mouse on meow.tel (replays/kitchen-us-cat_vs_agustin-mouse.jsonl,
// docs/REPLAY_ANALYSIS.md). The mouse does not run from a visible cat: it stays close and sidesteps.
// Each turn it only considers moves that end outside the cat's reach next turn (one step, or a
// straight sprint when the cat has the stamina; holes are always safe), and among those it goes
// toward its goal, keeping as far from the cat as it can. Carrying with the cat close, it drops
// the cheese (bait: the cat hears it) and comes back for it later.
// The cat half is the greedy cat (same as sim/bots/greedy.js).

const STEPS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const DIR_NAMES = ['N', 'S', 'E', 'W'];
const MEMORY_TURNS = 12; // greedy cat: forgets a last-known position after this long
const TUNNEL_SAVING = 8; // tunnel when it saves at least this many steps
const BAIT_DISTANCE = 5; // drop the carried cheese when the cat is this close (Manhattan)
const PICKUP_MARGIN = 3; // never pick up cheese with the cat this close to it (Manhattan): heavy turns would pin us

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
  const isHole = (x, y) => tile(x, y) === 'H';

  /** BFS to the nearest target (targets may be holes). Returns the first step and path, or null. */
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

  /** Steps from every floor tile to the nearest target (targets may be holes). */
  function distanceTo(targets) {
    const dist = new Map();
    const queue = [];
    for (const [x, y] of targets) { dist.set(key(x, y), 0); queue.push([x, y]); }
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

  return setup.role === 'cat' ? createCat() : createJukerMouse();

  // ------------------------------------------------------------ greedy cat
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
          return { move: step.dir, sprint: step.dist <= 3 && straight, debug: 'chasing mouse' };
        }
      }

      if (lastKnown && (lastKnown.x !== me.x || lastKnown.y !== me.y) && obs.turn - lastKnown.turn <= MEMORY_TURNS) {
        const step = firstStep(me.x, me.y, [[lastKnown.x, lastKnown.y]]);
        if (step) return { move: step.dir, debug: 'going to last known' };
      }
      lastKnown = null;

      const scent = obs.scent.filter((s) => s[0] !== me.x || s[1] !== me.y);
      if (scent.length) {
        const best = scent.reduce((a, b) => (b[2] > a[2] ? b : a));
        const step = firstStep(me.x, me.y, [[best[0], best[1]]]);
        if (step) return { move: step.dir, debug: 'following scent' };
      }

      const spots = obs.cheese.length ? obs.cheese : map.holes.map((h) => [h.entrance.x, h.entrance.y]);
      const spot = spots[patrolIndex % spots.length];
      const step = firstStep(me.x, me.y, [spot]);
      if (!step || step.dist <= 1) patrolIndex++;
      return { move: step ? step.dir : 'STAY', debug: 'patrolling' };
    };
  }

  function sameDirection(from, a, b) {
    return a[0] - from.x === b[0] - a[0] && a[1] - from.y === b[1] - a[1];
  }

  // ----------------------------------------------------------- juker mouse
  function createJukerMouse() {
    const holeTiles = map.holes.map((h) => [h.x, h.y]);
    const homeDist = distanceTo(holeTiles);
    const sprintCost = Math.round((setup.rules.catStaminaMax || 15) / 5);

    /** Keys of the tiles the cat could end on or cross next turn. */
    function catReach(cat) {
      const reach = new Set([key(cat.x, cat.y)]);
      for (const d of DIR_NAMES) {
        const x1 = cat.x + STEPS[d][0];
        const y1 = cat.y + STEPS[d][1];
        if (!isFloor(x1, y1)) continue;
        reach.add(key(x1, y1));
        const x2 = x1 + STEPS[d][0];
        const y2 = y1 + STEPS[d][1];
        if (cat.stamina >= sprintCost && isFloor(x2, y2)) reach.add(key(x2, y2));
      }
      return reach;
    }

    return function act(obs) {
      const me = obs.you;
      if (me.tunneling) return { move: 'STAY', debug: 'in the tunnel' };
      const cat = obs.cat;
      const reach = cat ? catReach(cat) : new Set();

      if (me.inHole !== null) {
        const door = map.holes[me.inHole].entrance;
        if (reach.has(key(door.x, door.y))) return { move: 'STAY', debug: 'cat at the door' };
        if (!obs.cheese.length) return { move: 'STAY', debug: 'no cheese, waiting' };
        const here = firstStep(me.x, me.y, obs.cheese);
        const best = bestHoleForCheese(obs.cheese);
        if (best && best.hole !== me.inHole && (!here || here.dist - best.dist >= TUNNEL_SAVING)) {
          return { move: 'STAY', tunnel: best.hole, debug: 'tunnel to hole ' + best.hole };
        }
        return { move: here ? here.dir : 'STAY', debug: 'leaving hole for cheese' };
      }

      const goals = me.carrying || !obs.cheese.length ? holeTiles : obs.cheese;
      if (!cat) {
        const step = firstStep(me.x, me.y, goals);
        return { move: step ? step.dir : 'STAY', debug: me.carrying ? 'carrying home' : 'going for cheese' };
      }
      const catDist = Math.abs(cat.x - me.x) + Math.abs(cat.y - me.y);
      // A carrier cannot juke: heavy turns pin it down. Drop while the cat cannot yet reach us
      // (or on a heavy turn, when we could not move anyway), unless home is one step away.
      const notHome = homeDist.get(key(me.x, me.y)) > 1;
      if (me.carrying && notHome && (me.heavy || (catDist <= BAIT_DISTANCE && !reach.has(key(me.x, me.y))))) {
        return { move: 'STAY', drop: true, debug: 'drop (bait)' };
      }

      // Safe moves first; among them closest to the goal, then farthest from the cat.
      const goalDist = distanceTo(goals);
      let best = null;
      for (const move of ['STAY', ...DIR_NAMES]) {
        const x = move === 'STAY' ? me.x : me.x + STEPS[move][0];
        const y = move === 'STAY' ? me.y : me.y + STEPS[move][1];
        if (!isFloor(x, y) && !isHole(x, y)) continue;
        const hole = isHole(x, y);
        const away = Math.abs(cat.x - x) + Math.abs(cat.y - y);
        const pickup = !me.carrying && obs.cheese.some((c) => c[0] === x && c[1] === y);
        const option = {
          move,
          away,
          safe: hole || (!reach.has(key(x, y)) && !(pickup && away <= PICKUP_MARGIN)),
          // Entering a hole without cheese only hides (pays tax): rank it last among safe moves.
          goal: hole ? (me.carrying ? 0 : 1e6) : goalDist.has(key(x, y)) ? goalDist.get(key(x, y)) : 1e9,
        };
        if (!best || isBetter(option, best)) best = option;
      }
      return { move: best.move, debug: 'juking cat at ' + cat.x + ',' + cat.y + (best.safe ? '' : ' (no safe move)') };
    };
  }

  function isBetter(a, b) {
    if (a.safe !== b.safe) return a.safe;
    if (a.safe && a.goal !== b.goal) return a.goal < b.goal;
    return a.away > b.away;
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
