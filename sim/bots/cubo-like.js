// Cubo-like reference bot: the agustin-like cat with a mouse that dodges a close cat in the open, the way the
// mice our v5 cat saw but never caught do (cubo1991: 248 turns in sight, 0 catches; also lessslie, GianGrav,
// MCacciavillani, Byte-Entropy, Lucas-Meowtel, Julianabonet15, Orlando3486). Measured on 766 live turns with
// our cat 1-3 steps away: they always had a tile out of the cat's reach next turn (one step, or a straight
// sprint if it has the stamina), took one 97% of the time, and the one farthest from the cat 94% of the time.
// So: with a seen cat within DODGE_RANGE, take the safe tile farthest from it (a hole beats everything);
// a carrier first drops the cheese (their carrying turns with the cat 3 steps away: 10 of 14 were drops),
// since a heavy turn would pin it in the cat's reach. Otherwise it plays like the agustin-like mouse,
// without its early run home (it lets the cat come close).
//
// Agustin-like reference bot: models of the strongest live players (docs/SIM_FIDELITY.md, "Opponent models").
//
// Cat (Agustin-Meowtel, Imanol-Meowtel, Bruno-Meowtel): an active camper. It stands on the tile closest to
// all the cheese and hole entrances (where 72% of their live posts were, among the best 10% of tiles),
// sweeping `look` between the two directions with the most cheese and entrances. A mouse it sees, it
// shadows one tile behind and catches by sprinting through it onto the tile it is moving to (how 22 of our
// live v3 catches happened). It rushes to where a `pickup` or `dropped` event happened and to where it last
// saw the mouse, and then walks back to its post.
//
// Mouse (the best live mice against our cat: Timothy, Bruno, Euka-e, joserodrim2): out most of the game,
// it takes the cheese with the shortest round trip home and never drops. When the cat gets close it slips
// into the nearest hole and tunnels to the hole farthest from it, so the cat waits at the wrong door while it
// takes the cheese on the other side (Timothy's mouse, 36-8 against our cat). It trusts what it sees and
// only a very low bell reading (live noise: sd 2.75 tiles).

const STEPS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const DIR_NAMES = ['N', 'E', 'S', 'W'];
const FAR = 1e9;

// ---- cat
const CHASE_ANY_SEEN = true;   // chase every mouse it sees (Timothy's cat only chases one 3 steps away)
const RUSH_TO_EVENTS = true;   // go to pickup / dropped events and to the last sighting
const MEMORY_TURNS = 10;       // how long an event or a sighting is worth going to
const SPRINT_CHASE_DIST = 6;   // sprint after a seen mouse this close (cat steps), in a straight line
const SPRINT_RUSH_DIST = 4;    // sprint toward an event spot farther than this
// Door camping (Bruno-Meowtel, APaggiHitta: within 4 tiles of the hole our mouse hid in on 75-84% of
// its hidden turns): once the cat knows which hole the mouse is in (a delivered or caught event names
// it, or the mouse was seen on its entrance just before it vanished), it camps by that door.
const DOOR_CAMP = false;       // this player camps the door of the hole the mouse is in
const DOOR_DIST = 3;           // camp this many steps from the entrance, on the way to the cheese
const DOOR_CAMP_TURNS = 100;   // forget the hole after this long without news

// ---- mouse
const FLEE_SEEN = 0;           // never run home early: this mouse dodges instead (see DODGE_RANGE)
const DODGE_RANGE = 3;         // a seen cat this many steps away (or closer): dodge it
const DROP_RANGE = 3;          // carrying with a seen cat this close: drop the cheese first
const CARRY_SLOWDOWN = 1.3;    // a carrier loses some turns to heavy turns (live: about 1 in 4)
const FLEE_BELL = 3;           // or a bell this low (it is noisy: only trust low readings)
// Calibrated on our v4 cat's 85 live legs (replays/auto): with these two numbers the model hides 99 turns
// a leg (live 86), tunnels 9.8 times (live 7.7) and picks up with our cat a median 15 steps away (live 14).
const CAT_MEMORY = 3;          // turns a sighting still counts when choosing where to tunnel
const AVOID_RADIUS = 3;        // walk around tiles this close to a seen cat
const CHEESE_NEAR_CAT = 6;     // skip a cheese this close (cat steps) to a cat it can see
const TUNNEL_SAVING = 12;      // tunnel when the other hole saves this many steps more than the trip takes
const TUNNEL_TURNS_PER_TILE = 0.25; // trip turns per tile of Manhattan distance between holes (live: 0.17-0.33)

function createBot(setup) {
  const map = setup.map;
  const W = map.width;
  const H = map.height;
  const key = (x, y) => y * W + x;
  const tile = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : map.rows[y][x]);
  const isFloor = (x, y) => tile(x, y) === '.' || tile(x, y) === 'T';
  const isHole = (x, y) => tile(x, y) === 'H';
  const sprintCost = Math.round((setup.rules.catStaminaMax || 30) / 5);

  /** Walking distances from (sx, sy) over floor; holes are reachable end points when `toHoles`. */
  function distances(sx, sy, toHoles, blocked) {
    const dist = new Map([[key(sx, sy), 0]]);
    const queue = [[sx, sy]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      if (i > 0 && isHole(x, y)) continue; // a hole is an end point, not a corridor
      for (const d of DIR_NAMES) {
        const nx = x + STEPS[d][0];
        const ny = y + STEPS[d][1];
        const k = key(nx, ny);
        if (dist.has(k) || !(isFloor(nx, ny) || (toHoles && isHole(nx, ny)))) continue;
        if (blocked && blocked.has(k)) continue;
        dist.set(k, dist.get(key(x, y)) + 1);
        queue.push([nx, ny]);
      }
    }
    return dist;
  }

  /** The step from (x, y) down a distance map toward its source, preferring `facing` on ties; null if none. */
  function stepDown(dist, x, y, facing) {
    let best = null;
    for (const d of [facing, ...DIR_NAMES]) {
      if (!d || !STEPS[d]) continue;
      const v = dist.get(key(x + STEPS[d][0], y + STEPS[d][1]));
      if (v !== undefined && v < (dist.get(key(x, y)) ?? FAR) && (!best || v < best.v)) best = { dir: d, v };
    }
    return best && best.dir;
  }

  return setup.role === 'cat' ? createCat() : createMouse();

  // ------------------------------------------------------------------ cat
  function createCat() {
    const entrances = map.holes.map((h) => distances(h.entrance.x, h.entrance.y, false));
    let post = null;
    let postFor = '';
    let target = null; // { x, y, turn }: an event spot or the last sighting
    let sweep = 0;
    let lastMouse = null; // { x, y, turn }: where we saw the mouse last
    let obsTurn = 0;
    let knownHole = null; // { hole, turn }: the hole the mouse is in, as far as we know

    /** The camping tile for a door: DOOR_DIST steps from the entrance, as close as possible to `post`. */
    function doorPost(hole) {
      const e = map.holes[hole].entrance;
      const fromDoor = entrances[hole];
      const fromPost = post ? distances(post.x, post.y, false) : null;
      let best = null;
      for (let want = DOOR_DIST; want >= 1 && !best; want--) {
        for (const [k, d] of fromDoor) {
          if (d !== want) continue;
          const v = fromPost ? (fromPost.get(k) ?? FAR) : 0;
          if (!best || v < best.v) best = { x: k % W, y: Math.floor(k / W), v };
        }
      }
      return best || { x: e.x, y: e.y };
    }

    /** The tile closest to all cheese and hole entrances (sum of walking distances). */
    function choosePost(cheese) {
      const fromCheese = cheese.map(([x, y]) => distances(x, y, false));
      let best = null;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!isFloor(x, y)) continue;
          let sum = 0;
          for (const d of [...fromCheese, ...entrances]) sum += d.get(key(x, y)) ?? 50;
          if (!best || sum < best.sum) best = { x, y, sum };
        }
      }
      return best;
    }

    /** The two directions with the most cheese and entrances in front (within sight), best first. */
    function sweepDirs(x, y, cheese, range) {
      const score = { N: 0, E: 0, S: 0, W: 0 };
      const spots = [...cheese, ...map.holes.map((h) => [h.entrance.x, h.entrance.y])];
      for (const [tx, ty] of spots) {
        const dx = tx - x;
        const dy = ty - y;
        if (Math.hypot(dx, dy) > range) continue;
        for (const d of DIR_NAMES) if (dx * STEPS[d][0] + dy * STEPS[d][1] >= 0) score[d]++;
      }
      return DIR_NAMES.slice().sort((a, b) => score[b] - score[a]).slice(0, 2);
    }

    /**
     * A move that catches the mouse if it keeps going the way it last moved (or stays): the cat
     * ends on that tile, or a sprint crosses it. A plain step first, a sprint only if needed.
     */
    function pounce(me, mouse) {
      const moved = lastMouse && obsTurn - lastMouse.turn === 1 ? [mouse.x - lastMouse.x, mouse.y - lastMouse.y] : [0, 0];
      let next = { x: mouse.x + moved[0], y: mouse.y + moved[1] };
      if (!isFloor(next.x, next.y) && !isHole(next.x, next.y)) next = { x: mouse.x, y: mouse.y };
      if (isHole(next.x, next.y)) return null; // it is getting away
      const options = [];
      for (const d of DIR_NAMES) {
        const [dx, dy] = STEPS[d];
        if (!isFloor(me.x + dx, me.y + dy)) continue;
        options.push({ dir: d, sprint: false, tiles: [[me.x + dx, me.y + dy]] });
        if (me.stamina >= sprintCost && isFloor(me.x + 2 * dx, me.y + 2 * dy)) {
          options.push({ dir: d, sprint: true, tiles: [[me.x + dx, me.y + dy], [me.x + 2 * dx, me.y + 2 * dy]] });
        }
      }
      for (const o of options) {
        const end = o.tiles[o.tiles.length - 1];
        const hits = o.sprint ? o.tiles.some(([x, y]) => x === next.x && y === next.y) : end[0] === next.x && end[1] === next.y;
        if (hits) return { move: o.dir, sprint: o.sprint, debug: `pouncing on ${next.x},${next.y}` };
      }
      return null;
    }

    function moveTo(me, tx, ty, sprintIfFar, why) {
      const dist = distances(tx, ty, false);
      const dir = stepDown(dist, me.x, me.y, me.facing);
      if (!dir) return { move: 'STAY', debug: why + ' (no path)' };
      const left = dist.get(key(me.x, me.y)) ?? FAR;
      const x2 = me.x + 2 * STEPS[dir][0];
      const y2 = me.y + 2 * STEPS[dir][1];
      const straight = (dist.get(key(x2, y2)) ?? FAR) === left - 2;
      const sprint = sprintIfFar(left) && straight && me.stamina >= sprintCost;
      return { move: dir, sprint, debug: why };
    }

    return function act(obs) {
      const me = obs.you;
      obsTurn = obs.turn;
      for (const e of obs.events) {
        if (e.type === 'pickup' || e.type === 'dropped') target = { x: e.x, y: e.y, turn: obs.turn };
        if (e.type === 'caught') { target = null; knownHole = { hole: e.respawnHole, turn: obs.turn }; }
        if (e.type === 'delivered') knownHole = { hole: e.hole, turn: obs.turn };
      }
      // Seen on an entrance last turn and gone now: it went into that hole.
      if (obs.mouse) knownHole = null;
      else if (lastMouse && obs.turn - lastMouse.turn === 1) {
        const h = map.holes.findIndex((x) => x.entrance.x === lastMouse.x && x.entrance.y === lastMouse.y);
        if (h >= 0) knownHole = { hole: h, turn: obs.turn };
      }
      const cheeseKey = obs.cheese.map((c) => c.join(',')).sort().join(' ');
      if (!post || cheeseKey !== postFor) { post = choosePost(obs.cheese); postFor = cheeseKey; }

      if (obs.mouse) {
        const d = Math.abs(obs.mouse.x - me.x) + Math.abs(obs.mouse.y - me.y);
        if (RUSH_TO_EVENTS) target = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
        if (CHASE_ANY_SEEN || d <= 3) {
          const hit = d <= 3 ? pounce(me, obs.mouse) : null;
          lastMouse = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
          return hit || moveTo(me, obs.mouse.x, obs.mouse.y, (left) => left > 2 && left <= SPRINT_CHASE_DIST, 'shadowing the mouse');
        }
        lastMouse = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
      }
      if (RUSH_TO_EVENTS && target && obs.turn - target.turn <= MEMORY_TURNS && (me.x !== target.x || me.y !== target.y)) {
        return moveTo(me, target.x, target.y, (left) => left > SPRINT_RUSH_DIST, `rushing to ${target.x},${target.y}`);
      }
      target = null;
      const door = DOOR_CAMP && knownHole && obs.turn - knownHole.turn <= DOOR_CAMP_TURNS ? knownHole.hole : -1;
      const camp = door >= 0 ? doorPost(door) : post;
      if (camp && (me.x !== camp.x || me.y !== camp.y)) return moveTo(me, camp.x, camp.y, () => false, `back to post ${camp.x},${camp.y}`);
      const dirs = sweepDirs(me.x, me.y, obs.cheese, setup.rules.catVisionRange || 7);
      sweep = 1 - sweep;
      if (door >= 0) {
        // Watch the door, glancing at the best other side every other turn.
        const e = map.holes[door].entrance;
        const toDoor = Math.abs(e.x - me.x) >= Math.abs(e.y - me.y) ? (e.x > me.x ? 'E' : 'W') : (e.y > me.y ? 'S' : 'N');
        return { move: 'STAY', look: sweep ? toDoor : (dirs.find((d) => d !== toDoor) || toDoor), debug: `camping the door of hole ${door}` };
      }
      return { move: 'STAY', look: dirs[sweep] || 'N', debug: 'camping' };
    };
  }

  // ------------------------------------------------------------------ mouse
  function createMouse() {
    // walking distance from each floor tile to the nearest hole
    const holeDist = new Map();
    {
      const queue = [];
      for (const h of map.holes) { holeDist.set(key(h.x, h.y), 0); queue.push([h.x, h.y]); }
      for (let i = 0; i < queue.length; i++) {
        const [x, y] = queue[i];
        for (const d of DIR_NAMES) {
          const nx = x + STEPS[d][0];
          const ny = y + STEPS[d][1];
          if (!isFloor(nx, ny) || holeDist.has(key(nx, ny))) continue;
          holeDist.set(key(nx, ny), holeDist.get(key(x, y)) + 1);
          queue.push([nx, ny]);
        }
      }
    }
    let lastCat = null; // { x, y, turn }

    /** Tiles near a seen cat, to walk around. */
    function avoidSet(cat) {
      const out = new Set();
      if (!cat) return out;
      for (let dy = -AVOID_RADIUS; dy <= AVOID_RADIUS; dy++) {
        for (let dx = -AVOID_RADIUS; dx <= AVOID_RADIUS; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= AVOID_RADIUS) out.add(key(cat.x + dx, cat.y + dy));
        }
      }
      return out;
    }

    /** The cheese with the shortest walk from (x, y) plus the carry home. */
    function bestCheese(x, y, cheese, blocked) {
      const dist = distances(x, y, false, blocked);
      let best = null;
      for (const [cx, cy] of cheese) {
        const d = dist.get(key(cx, cy));
        if (d === undefined) continue;
        const total = d + (holeDist.get(key(cx, cy)) ?? 50);
        if (!best || total < best.total) best = { x: cx, y: cy, total };
      }
      return best;
    }

    /** One step toward the nearest of `goals`, walking around `blocked`. */
    function go(me, goals, blocked, why) {
      const dist = new Map();
      const queue = [];
      for (const [gx, gy] of goals) { dist.set(key(gx, gy), 0); queue.push([gx, gy]); }
      for (let i = 0; i < queue.length; i++) {
        const [x, y] = queue[i];
        for (const d of DIR_NAMES) {
          const nx = x + STEPS[d][0];
          const ny = y + STEPS[d][1];
          const k = key(nx, ny);
          if (dist.has(k) || !(isFloor(nx, ny) || (nx === me.x && ny === me.y)) || blocked.has(k)) continue;
          dist.set(k, dist.get(key(x, y)) + 1);
          queue.push([nx, ny]);
        }
      }
      return { move: stepDown(dist, me.x, me.y, null) || 'STAY', debug: why };
    }

    /**
     * A seen cat is close: go to the hole we reach with the most turns to spare before the cat,
     * or, if the cat can be at every hole first, step to the neighbour farthest from the cat.
     */
    function flee(me, cat, blocked) {
      const catD = distances(cat.x, cat.y, false);
      const myD = distances(me.x, me.y, true);
      const slow = me.carrying ? CARRY_SLOWDOWN : 1;
      let best = null;
      for (const h of map.holes) {
        const mine = myD.get(key(h.x, h.y)) === undefined ? undefined : myD.get(key(h.x, h.y)) * slow;
        if (mine === undefined) continue;
        // The cat sprints: about 2 tiles a turn while it has stamina.
        const spare = Math.ceil((catD.get(key(h.entrance.x, h.entrance.y)) ?? 99) / 2) + 1 - mine;
        if (!best || spare > best.spare) best = { h, spare };
      }
      if (best && best.spare >= 1) {
        const move = go(me, [[best.h.x, best.h.y]], blocked, 'cat near: running to a hole');
        if (move.move !== 'STAY') return move;
      }
      let away = { dir: 'STAY', d: catD.get(key(me.x, me.y)) ?? 0 };
      for (const d of DIR_NAMES) {
        const nx = me.x + STEPS[d][0];
        const ny = me.y + STEPS[d][1];
        if (!isFloor(nx, ny)) continue;
        const v = catD.get(key(nx, ny)) ?? 99;
        if (v > away.d) away = { dir: d, d: v };
      }
      return { move: away.dir, debug: 'cat near: stepping away' };
    }

    /** Tiles the cat can stand on next turn: its own, one step, or a straight sprint if it has the stamina. */
    function catReach(cat) {
      const sprintCost = Math.round((setup.rules.catStaminaMax || 30) / 5);
      const reach = new Set([key(cat.x, cat.y)]);
      for (const d of DIR_NAMES) {
        const [dx, dy] = STEPS[d];
        if (!isFloor(cat.x + dx, cat.y + dy)) continue;
        reach.add(key(cat.x + dx, cat.y + dy));
        if (cat.stamina >= sprintCost && isFloor(cat.x + 2 * dx, cat.y + 2 * dy)) reach.add(key(cat.x + 2 * dx, cat.y + 2 * dy));
      }
      return reach;
    }

    /**
     * The live dodgers' rule: the option (stay or a step) the cat cannot reach next turn that is
     * farthest from it; a hole is always safe and the best. Nothing safe: the farthest option.
     */
    function dodge(me, cat) {
      const reach = catReach(cat);
      const options = [['STAY', me.x, me.y], ...DIR_NAMES.map((d) => [d, me.x + STEPS[d][0], me.y + STEPS[d][1]])]
        .filter(([, x, y]) => isFloor(x, y) || isHole(x, y));
      const far = ([, x, y]) => (isHole(x, y) ? 99 : Math.abs(x - cat.x) + Math.abs(y - cat.y));
      const safe = options.filter(([, x, y]) => isHole(x, y) || !reach.has(key(x, y)));
      const pool = safe.length ? safe : options;
      let best = pool[0];
      for (const o of pool) if (far(o) > far(best)) best = o;
      return { move: best[0], debug: `dodging the cat at ${cat.x},${cat.y}${safe.length ? '' : ' (cornered)'}` };
    }

    return function act(obs) {
      const me = obs.you;
      if (me.tunneling) return { move: 'STAY', debug: 'in the tunnel' };
      const cat = obs.cat;
      if (cat) lastCat = { x: cat.x, y: cat.y, turn: obs.turn };
      const catSteps = cat ? Math.abs(cat.x - me.x) + Math.abs(cat.y - me.y) : Infinity;
      const catNear = catSteps <= FLEE_SEEN || (obs.bell !== null && obs.bell <= FLEE_BELL);
      const blocked = avoidSet(cat);
      const holeTiles = map.holes.map((h) => [h.x, h.y]);

      if (me.inHole !== null) {
        const door = map.holes[me.inHole].entrance;
        const recent = lastCat && obs.turn - lastCat.turn <= CAT_MEMORY ? lastCat : null;
        const watched = catNear || (recent && Math.abs(recent.x - door.x) + Math.abs(recent.y - door.y) <= FLEE_SEEN + 1);
        if (watched && map.holes.length > 1) {
          // Escape: the hole whose entrance is farthest (walking) from where the cat is.
          const from = recent || door;
          const d = distances(from.x, from.y, false);
          let far = null;
          map.holes.forEach((h, i) => {
            const v = d.get(key(h.entrance.x, h.entrance.y)) ?? 0;
            if (i !== me.inHole && (!far || v > far.v)) far = { i, v };
          });
          return { move: 'STAY', tunnel: far.i, debug: `cat near: tunnel to hole ${far.i}` };
        }
        if (!obs.cheese.length) return { move: 'STAY', debug: 'no cheese, waiting' };
        const options = map.holes.map((h, i) => ({ i, best: bestCheese(h.entrance.x, h.entrance.y, obs.cheese, null) }))
          .filter((o) => o.best).sort((a, b) => a.best.total - b.best.total);
        const here = options.find((o) => o.i === me.inHole);
        const from = map.holes[me.inHole];
        const trip = (i) => Math.ceil((Math.abs(map.holes[i].x - from.x) + Math.abs(map.holes[i].y - from.y)) * TUNNEL_TURNS_PER_TILE);
        if (options.length && options[0].i !== me.inHole
          && (!here || here.best.total - options[0].best.total >= trip(options[0].i) + TUNNEL_SAVING)) {
          return { move: 'STAY', tunnel: options[0].i, debug: `tunnel to hole ${options[0].i} for cheese` };
        }
        const target = bestCheese(me.x, me.y, obs.cheese, null);
        return go(me, target ? [[target.x, target.y]] : [], new Set(), 'leaving for cheese');
      }

      // A drop uses the turn: only where the cat cannot get us next turn (else dodge, even heavy).
      if (cat && me.carrying && catSteps <= DROP_RANGE && (holeDist.get(key(me.x, me.y)) ?? 99) > 1
        && !catReach(cat).has(key(me.x, me.y))) {
        return { move: 'STAY', drop: true, debug: `dropping: cat at ${cat.x},${cat.y}` };
      }
      if (cat && catSteps <= DODGE_RANGE) return dodge(me, cat);
      if (cat && catNear) return flee(me, cat, blocked);
      if (me.carrying || catNear || !obs.cheese.length) {
        const why = me.carrying ? 'carrying home' : catNear ? 'cat heard close: into a hole' : 'no cheese';
        const move = go(me, holeTiles, blocked, why);
        return move.move === 'STAY' ? go(me, holeTiles, new Set(), why) : move;
      }
      // Leave alone the cheese a cat we can see is sitting next to.
      let cheese = obs.cheese;
      if (cat) {
        const catD = distances(cat.x, cat.y, false);
        const away = cheese.filter(([x, y]) => (catD.get(key(x, y)) ?? 99) > CHEESE_NEAR_CAT);
        if (away.length) cheese = away;
      }
      const target = bestCheese(me.x, me.y, cheese, blocked) || bestCheese(me.x, me.y, cheese, null);
      if (!target) return go(me, holeTiles, new Set(), 'no reachable cheese');
      return go(me, [[target.x, target.y]], blocked, `going for cheese at ${target.x},${target.y}`);
    };
  }
}

if (typeof module !== 'undefined') module.exports = { createBot };
