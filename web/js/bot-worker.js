// Web Worker that runs ONE bot for ONE leg: the browser counterpart of sim/loadBot.js.
//
// Like the node:vm sandbox, the bot file is evaluated as a plain script that must define a
// global `createBot`, with:
//   - a seeded Math.random (mulberry32, same seeds as the CLI),
//   - console.log captured per turn (max 20 lines, like the replays),
//   - no network, timers, storage or messaging globals (best effort: this keeps honest bots
//     honest and mirrors the site's rules; it is not a security boundary),
//   - data crossing as JSON-compatible copies only.
// A fresh worker is created for every leg, so nothing leaks from one leg to the next.
//
// Protocol (main thread <-> worker):
//   -> { type: 'init', source, name, seed, setup }   <- { type: 'ready', ms, error }
//   -> { type: 'act', obs }                          <- { type: 'reply', raw, ms, error, logs }

import { mulberry32 } from '../../sim/rng.mjs';

const MAX_LOG_LINES = 20; // per turn, like the site's replays
const MAX_BUFFERED_LOGS = 1000;

// Globals a bot has no business touching. The site and the CLI sandbox don't offer them either.
const BLOCKED_GLOBALS = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts',
  'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker',
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask', 'requestAnimationFrame',
  'postMessage', 'close', 'onmessage', 'onerror',
];

// Keep what the harness itself needs before the bot can see or replace it.
const send = self.postMessage.bind(self);
const now = performance.now.bind(performance);

let act = null;
let logs = [];

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg.type === 'init') send(init(msg));
  else if (msg.type === 'act') send(step(msg.obs));
});

function init({ source, name, seed, setup }) {
  Math.random = mulberry32(seed);
  installConsole();
  blockGlobals();
  const t0 = now();
  try {
    const createBot = evaluate(source, name);
    if (typeof createBot !== 'function') throw new TypeError('the file does not define createBot');
    act = createBot(setup);
    if (typeof act !== 'function') throw new TypeError('createBot did not return a function');
    return { type: 'ready', ms: now() - t0, error: null };
  } catch (err) {
    act = null;
    return { type: 'ready', ms: now() - t0, error: describeError(err) };
  }
}

/**
 * Runs the bot file as a classic script in the worker's global scope (indirect eval) and
 * returns its createBot. The trailing expression also finds createBot when the file is in
 * strict mode, where top-level declarations stay local to the eval.
 */
function evaluate(source, name) {
  const fileName = String(name || 'bot.js').replace(/[^\w.-]/g, '_');
  // eslint-disable-next-line no-eval
  return (0, eval)(`${source}\n;typeof createBot === 'function' ? createBot : undefined;\n//# sourceURL=${fileName}`);
}

function step(obs) {
  let raw;
  let error = null;
  const t0 = now();
  try {
    const action = act(obs);
    // JSON round trip, like the CLI: functions and other host objects never cross over.
    raw = action === undefined ? undefined : JSON.parse(JSON.stringify(action));
  } catch (err) {
    error = describeError(err);
  }
  const ms = now() - t0;
  return { type: 'reply', raw, ms, error, logs: drainLogs() };
}

function installConsole() {
  const show = (value) => {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };
  const log = (...args) => {
    if (logs.length < MAX_BUFFERED_LOGS) logs.push(args.map(show).join(' '));
  };
  self.console = { log, info: log, warn: log, error: log, debug: log };
}

function drainLogs() {
  const lines = logs;
  logs = [];
  if (lines.length <= MAX_LOG_LINES) return lines;
  return [...lines.slice(0, MAX_LOG_LINES), `... ${lines.length - MAX_LOG_LINES} more lines dropped`];
}

function blockGlobals() {
  for (const name of BLOCKED_GLOBALS) {
    try {
      Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false });
    } catch {
      // Some engines refuse to redefine a few of these; the rest still applies.
    }
  }
}

function describeError(err) {
  if (err && typeof err.message === 'string') return err.message;
  try {
    return String(err);
  } catch {
    return 'unprintable error';
  }
}
