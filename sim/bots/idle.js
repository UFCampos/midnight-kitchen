// Idle reference bot: the site's starter behaviour. Both roles stay put forever.
// Useful as the weakest possible opponent and as a sanity check for the arena.

function createBot(setup) {
  const role = setup.role;
  return function act(obs) {
    return { move: 'STAY', debug: 'turn ' + obs.turn + ': the ' + role + ' waits' };
  };
}

if (typeof module !== 'undefined') module.exports = { createBot };
