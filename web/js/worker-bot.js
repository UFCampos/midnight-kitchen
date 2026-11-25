// WorkerBot: a bot running in its own Web Worker, seen by the engine as an AsyncBot
// (see runLegAsync in sim/engine.mjs). One WorkerBot = one bot for one leg.
//
// Time limits: the worker measures each act call itself (like the CLI measures a vm call),
// and the engine turns slow calls into STAY. A call that never returns cannot be interrupted
// inside a worker, so a watchdog abandons it once it has used up the bot's whole game budget
// (the bot would be out of time anyway): the worker is terminated and the reply says
// timedOut, which makes the engine mark the bot out of time for the rest of the leg.

const WORKER_URL = new URL('./bot-worker.js', import.meta.url);
const STARTUP_GRACE_MS = 3000; // starting a worker and loading its modules, on top of initTimeMs
const WATCHDOG_GRACE_MS = 250; // messaging slack on top of the remaining game budget

export class WorkerBot {
  /** @param {{ source: string, name: string, seed: number }} bot */
  constructor({ source, name, seed }) {
    this.source = source;
    this.name = name;
    this.seed = seed;
    this.worker = null;
    this.pending = null; // { resolve, timer } of the one call in flight
  }

  /** Starts the worker and runs createBot(setup). Resolves { ms, error }. */
  init(setup) {
    this.worker = new Worker(WORKER_URL, { type: 'module', name: `bot ${this.name}` });
    this.worker.addEventListener('message', (event) => this.settle(event.data));
    this.worker.addEventListener('error', (event) => {
      event.preventDefault();
      this.fail(event.message || 'the bot worker crashed');
    });
    const limit = setup.rules.initTimeMs + STARTUP_GRACE_MS;
    return this.request({ type: 'init', source: this.source, name: this.name, seed: this.seed, setup }, limit, (ms) => ({
      ms, error: `createBot did not finish within ${limit} ms`,
    }));
  }

  /** Asks for one action. Resolves a BotReply (never rejects). */
  act(obs, budgetMs) {
    if (!this.worker) return Promise.resolve({ raw: undefined, ms: 0, error: 'the bot worker is gone', logs: [] });
    const limit = Math.max(0, budgetMs) + WATCHDOG_GRACE_MS;
    return this.request({ type: 'act', obs }, limit, (ms) => ({ raw: undefined, ms, timedOut: true, error: null, logs: [] }));
  }

  dispose() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
  }

  // ---- internals

  /** Sends one message and waits for the answer, or for the watchdog after `limitMs`. */
  request(message, limitMs, onWatchdog) {
    return new Promise((resolve) => {
      const started = performance.now();
      const timer = setTimeout(() => {
        this.pending = null;
        this.dispose(); // stuck: the only way to stop it
        resolve(onWatchdog(performance.now() - started));
      }, limitMs);
      this.pending = { resolve, timer };
      this.worker.postMessage(message);
    });
  }

  settle(data) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    const { type, ...reply } = data;
    pending.resolve(reply);
  }

  /** The worker itself died (e.g. its module failed to load): answer the call in flight with an error. */
  fail(message) {
    const pending = this.pending;
    this.dispose();
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.resolve({ raw: undefined, ms: 0, error: message, logs: [] });
  }
}
