// The bot library: the built-in bots listed in web/bots/index.json (the site's starter bot and
// the simulator's reference opponents) plus bot files the user loads during this session.
//
// Loaded files live only in memory: nothing is stored (no localStorage, cookies or IndexedDB)
// and nothing is sent anywhere. Reloading the page forgets them, on purpose.

const INDEX_URL = new URL('../bots/index.json', import.meta.url);

/** @typedef {{ id: string, name: string, description: string, builtIn: boolean, source?: string, url?: string }} BotEntry */

export class BotLibrary extends EventTarget {
  constructor() {
    super();
    /** @type {BotEntry[]} */
    this.bots = [];
  }

  /** Loads the list of built-in bots. */
  async load() {
    const res = await fetch(INDEX_URL);
    if (!res.ok) throw new Error(`could not load the built-in bots (${res.status})`);
    const builtIns = await res.json();
    this.bots = builtIns.map((b) => ({ ...b, builtIn: true, url: new URL(b.url, INDEX_URL).href }));
    this.changed();
  }

  get(id) {
    return this.bots.find((b) => b.id === id) || null;
  }

  /**
   * Adds (or replaces, by file name) a bot file loaded by the user. Returns its entry.
   * A quick check catches files that cannot be a bot before a match fails on them.
   */
  add(fileName, source) {
    if (!/\bcreateBot\b/.test(source)) throw new Error(`${fileName} does not define createBot`);
    const id = `file:${fileName}`;
    const entry = { id, name: fileName, description: 'Your file (this session only)', builtIn: false, source };
    this.bots = [...this.bots.filter((b) => b.id !== id), entry];
    this.changed();
    return entry;
  }

  /** The bot's file, ready for a worker: { name, source }. */
  async file(id) {
    const bot = this.get(id);
    if (!bot) throw new Error('pick a bot first');
    if (bot.source === undefined) {
      const res = await fetch(bot.url);
      if (!res.ok) throw new Error(`could not load ${bot.name} (${res.status})`);
      bot.source = await res.text();
    }
    return { name: bot.name, source: bot.source };
  }

  changed() {
    this.dispatchEvent(new Event('change'));
  }
}
