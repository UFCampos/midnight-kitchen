// Turns a meow.tel turn log (.jsonl, downloaded from a real match) into a replay the viewer
// can show next to simulator games.
//
// The log format: line 1 is a header { house, houseType, you, players, result, rules, map };
// every later line is one turn { turn, cat, mouse, cheese, events, score, actions?, debug?,
// debugTiles?, logs?, errors? } with positions at the END of that turn (turn 0 = the start).
// Only your own bot's debug output is in it. The hidden house numbers are not: see the note
// on real games in replay.js.
//
// Pure module: no DOM, runs in the browser and in Node.

import { REPLAY_FORMAT, REPLAY_VERSION } from './replay.js';

const STAY = { move: 'STAY' };

/**
 * @param {string} text  the .jsonl file
 * @param {string} [fileName]
 * @returns {object} a replay (replay.js) with source 'meowtel'
 * @throws {Error} with a readable message when the file is not a usable turn log
 */
export function parseTurnLog(text, fileName = 'turn log') {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) throw new Error(`${fileName}: not a turn log (fewer than 2 lines)`);
  const [header, ...turnLines] = lines.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`${fileName}: line ${i + 1} is not JSON`);
    }
  });
  const map = header.map;
  if (!map || !Array.isArray(map.rows) || !Array.isArray(map.holes)) throw new Error(`${fileName}: the header has no map`);

  const holeAt = new Map(map.holes.map((h, i) => [`${h.x},${h.y}`, i]));
  const states = turnLines.filter((t) => Number.isInteger(t.turn)).sort((a, b) => a.turn - b.turn);
  const start = states.find((t) => t.turn === 0);
  if (!start) throw new Error(`${fileName}: no turn 0 (starting position)`);
  const turns = states.filter((t) => t.turn > 0).map((t) => toRecord(t, holeAt));
  if (turns.length === 0) throw new Error(`${fileName}: no turns`);

  const players = header.players || {};
  const result = header.result || {};
  return {
    format: REPLAY_FORMAT,
    version: REPLAY_VERSION,
    createdAt: new Date().toISOString(),
    source: 'meowtel',
    meta: { file: fileName, houseId: header.house ?? null, you: header.you ?? null },
    house: { seed: null, index: null, kind: header.houseType || 'unknown', map, params: null },
    rules: header.rules || {},
    legs: [{
      leg: 1,
      cat: { name: players.cat || 'cat' },
      mouse: { name: players.mouse || 'mouse' },
      score: (result.score) || turns[turns.length - 1].score,
      stats: result.stats || null,
      start: { cat: start.cat, mouse: toMouse(start.mouse, holeAt), cheese: start.cheese || [] },
      turns,
    }],
  };
}

/** The log's mouse ({ tunnel: { to, left } }, no hole number) in the engine's shape. */
function toMouse(m, holeAt) {
  const tunneling = m.tunnel ? { to: m.tunnel.to, turnsLeft: m.tunnel.left } : null;
  const inHole = tunneling ? null : holeAt.get(`${m.x},${m.y}`) ?? null;
  return { x: m.x, y: m.y, carrying: Boolean(m.carrying), inHole, tunneling };
}

/** One log line as an engine turn record (fields the log doesn't have are null). */
function toRecord(t, holeAt) {
  const pick = (obj, role) => (obj && obj[role] !== undefined ? obj[role] : null);
  const actions = t.actions || {};
  const errors = t.errors || {};
  return {
    turn: t.turn,
    cat: t.cat,
    mouse: toMouse(t.mouse, holeAt),
    cheese: t.cheese || [],
    score: t.score,
    // Events say who heard them ("to"); in a log of your own game that is always both.
    events: (t.events || []).map(({ to, ...event }) => event),
    catAction: actions.cat || STAY,
    mouseAction: actions.mouse || STAY,
    catStatus: pick(errors, 'cat') ? 'error' : 'ok',
    mouseStatus: pick(errors, 'mouse') ? 'error' : 'ok',
    catError: pick(errors, 'cat'),
    mouseError: pick(errors, 'mouse'),
    catDebug: pick(t.debug, 'cat'),
    mouseDebug: pick(t.debug, 'mouse'),
    catDebugTiles: pick(t.debugTiles, 'cat'),
    mouseDebugTiles: pick(t.debugTiles, 'mouse'),
    catLogs: pick(t.logs, 'cat'),
    mouseLogs: pick(t.logs, 'mouse'),
    catSawMouse: null,
    mouseSawCat: null,
    bell: null,
    bellLoud: false,
    heavy: null,
  };
}
