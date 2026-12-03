'use strict';
// Loads a bot file the way the site runs it: one script, a global `createBot`, nothing else.
//
// Each createBot(setup) call gets a fresh node:vm context with:
//   - no require / process / module / timers (a guarded `module.exports` line is harmless),
//   - eval and new Function disabled,
//   - a seeded Math.random (mulberry32, same as the rest of the simulator),
//   - console.log captured per turn (max 20 lines, like the replays),
//   - with `fixedClock`, a Date.now() that advances 1 ms per call instead of the real time.
// Data crosses the boundary as JSON strings only, so the bot never holds a host object
// (no `obs.constructor.constructor('return process')()` escapes) and cannot mutate engine state.
// With `hardTimeout`, node:vm's `timeout` interrupts runaway code (an infinite loop) and the
// engine turns that into a STAY. It costs ~0.1 ms per call (a watchdog thread per call), so the
// arena only enables it with --strict; otherwise slow turns are still detected by the engine's
// own clock and played as STAY, but a bot that never returns would hang the run.

const fs = require('node:fs');
const vm = require('node:vm');
const { mulberry32 } = require('./rng.mjs');

const MAX_LOG_LINES = 20;

/** Runs inside the sandbox before the bot's own code. */
function preludeSource(seed, fixedClock) {
  return `
Math.random = (${mulberry32.toString()})(${seed >>> 0});
${fixedClock ? 'Date.now = (function () { var ms = 0; return function () { return ++ms; }; })();' : ''}
var __logs = [];
var __act = null;
var console = (function () {
  function show(value) {
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value); } catch (e) { return String(value); }
  }
  function log() {
    if (__logs.length < 1000) __logs.push(Array.prototype.map.call(arguments, show).join(' '));
  }
  return { log: log, info: log, warn: log, error: log, debug: log };
})();
function __create(setupJson) {
  if (typeof createBot !== 'function') throw new TypeError('the file does not define createBot');
  __act = createBot(JSON.parse(setupJson));
  if (typeof __act !== 'function') throw new TypeError('createBot did not return a function');
}
function __step(obsJson) {
  var action = __act(JSON.parse(obsJson));
  return action === undefined ? undefined : JSON.stringify(action);
}
function __drainLogs() {
  var lines = __logs;
  __logs = [];
  return JSON.stringify(lines);
}
`;
}

// Compiled once, run in every context. `__input` is set on the context before each call.
const CREATE = new vm.Script('__create(__input)', { filename: 'sim:create' });
const STEP = new vm.Script('__step(__input)', { filename: 'sim:step' });
const DRAIN = new vm.Script('__drainLogs()', { filename: 'sim:drain' });

/**
 * @param {string} filePath  path to a site-compatible bot file
 * @param {{ seed?: number, hardTimeout?: boolean, fixedClock?: boolean }} [options]
 *   seed: for the bot's Math.random; hardTimeout: interrupt calls that exceed the time limit;
 *   fixedClock: the bot reads a deterministic clock, so its decisions cannot depend on how busy the machine is
 *   (bots that budget their own time, like ours, think less after a slow call). For paired comparisons
 *   (scripts/paired-eval.js): the engine still times every call with the real clock, outside the sandbox.
 * @returns {(setup: object) => ((obs: object) => any) & { drainLogs: () => string[] }}
 */
function loadBot(filePath, { seed = 1, hardTimeout = true, fixedClock = false } = {}) {
  const source = fs.readFileSync(filePath, 'utf8');
  const botScript = new vm.Script(source, { filename: filePath });

  return function createBot(setup) {
    const context = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
    const initTimeout = { timeout: setup.rules.initTimeMs };
    vm.runInContext(preludeSource(seed, fixedClock), context, { filename: 'sim:prelude' });
    botScript.runInContext(context, initTimeout);
    context.__input = JSON.stringify(setup);
    CREATE.runInContext(context, initTimeout);

    const stepTimeout = hardTimeout ? { timeout: setup.rules.botTimeMs } : {};
    function act(obs) {
      context.__input = JSON.stringify(obs);
      const out = STEP.runInContext(context, stepTimeout);
      return out === undefined ? undefined : JSON.parse(out);
    }
    act.drainLogs = () => {
      const lines = JSON.parse(DRAIN.runInContext(context));
      if (lines.length <= MAX_LOG_LINES) return lines;
      return [...lines.slice(0, MAX_LOG_LINES), `... ${lines.length - MAX_LOG_LINES} more lines dropped`];
    };
    return act;
  };
}

module.exports = { loadBot, MAX_LOG_LINES };
