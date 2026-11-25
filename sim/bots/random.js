// Random reference bot: picks a random legal-looking move every turn.
// The cat sometimes sprints or looks around; the mouse sometimes tunnels or drops cheese.
// Mostly useful to fuzz the engine with every kind of action.

function createBot(setup) {
  const map = setup.map;
  const STEPS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  const DIRS = Object.keys(STEPS);

  function tile(x, y) {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return '#';
    return map.rows[y][x];
  }

  function canEnter(x, y) {
    const t = tile(x, y);
    return t === '.' || t === 'T' || (setup.role === 'mouse' && t === 'H');
  }

  function randomMove(x, y) {
    const options = DIRS.filter((d) => canEnter(x + STEPS[d][0], y + STEPS[d][1]));
    return options.length ? options[Math.floor(Math.random() * options.length)] : 'STAY';
  }

  if (setup.role === 'cat') {
    return function act(obs) {
      const action = { move: randomMove(obs.you.x, obs.you.y) };
      if (Math.random() < 0.1) action.sprint = true;
      if (Math.random() < 0.05) action.look = DIRS[Math.floor(Math.random() * 4)];
      return action;
    };
  }

  return function act(obs) {
    const you = obs.you;
    if (you.inHole !== null && Math.random() < 0.05) {
      return { move: 'STAY', tunnel: Math.floor(Math.random() * map.holes.length) };
    }
    if (you.carrying && Math.random() < 0.02) return { move: 'STAY', drop: true };
    return randomMove(you.x, you.y);
  };
}

if (typeof module !== 'undefined') module.exports = { createBot };
