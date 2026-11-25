// Entry point of the web simulator: wires the tabs, bot pickers, file loading (buttons and
// drag-and-drop), the match viewer and the arena together.
//
// Nothing is persisted: bot files and replays live in this tab's memory only.

import { HOUSE_KINDS } from '../../sim/params.mjs';
import { BotLibrary } from './bots.js';
import { Viewer } from './viewer.js';
import { Cancelled, arenaLegs, playReplay, runArena } from './runner.js';
import { replayProblem } from './replay.js';
import { parseTurnLog } from './turnlog.js';
import { addHouseRow, showSummary, startReport } from './arena-ui.js';
import { $, downloadJson, el, toast } from './dom.js';

const library = new BotLibrary();
const viewer = new Viewer();
let running = null; // { controller: AbortController, kind: 'match' | 'arena' } while something plays
let lastArena = null; // settings of the last arena run, to open its houses in the viewer

// ------------------------------------------------------------------ tabs

function showTab(name) {
  for (const button of document.querySelectorAll('[data-tab]')) {
    const on = button.dataset.tab === name;
    button.setAttribute('aria-selected', String(on));
    $(`#tab-${button.dataset.tab}`).hidden = !on;
  }
  if (name === 'match') viewer.layout();
}

// ------------------------------------------------------------------ pickers

/** Default choices: the reference greedy bot on both sides, so Play works right away. */
const DEFAULT_PICKS = { 'match-cat': 'greedy', 'match-mouse': 'greedy', 'arena-a': 'greedy', 'arena-b': 'random' };

function fillBotSelects() {
  for (const select of document.querySelectorAll('[data-bot-select]')) {
    const previous = select.value || DEFAULT_PICKS[select.id];
    const builtIn = library.bots.filter((b) => b.builtIn);
    const mine = library.bots.filter((b) => !b.builtIn);
    const option = (b) => el('option', { value: b.id, title: b.description }, b.name);
    const groups = [el('optgroup', { label: 'Built-in' }, ...builtIn.map(option))];
    if (mine.length) groups.unshift(el('optgroup', { label: 'Your files (this session)' }, ...mine.map(option)));
    select.replaceChildren(...groups);
    if (library.get(previous)) select.value = previous;
  }
}

function fillKindSelects() {
  for (const select of document.querySelectorAll('[data-kind-select]')) {
    select.replaceChildren(el('option', { value: '' }, 'Any (random per house)'), ...HOUSE_KINDS.map((k) => el('option', { value: k }, k)));
  }
}

// ------------------------------------------------------------------ files

let uploadTarget = null; // the select a picked .js file should be chosen in

function pickFile(target) {
  uploadTarget = target;
  const input = $('#file-input');
  input.value = '';
  input.click();
}

/** A dropped or picked file: a bot (.js), a replay (.json) or a meow.tel turn log (.jsonl). */
async function openFile(file, target = null) {
  try {
    const text = await file.text();
    if (/\.m?js$/i.test(file.name)) {
      const bot = library.add(file.name, text);
      const select = target ? $(`#${target}`) : null;
      if (select) select.value = bot.id;
      toast(`Loaded bot ${file.name}${select ? '' : ' (pick it in any bot list)'}`);
    } else if (/\.jsonl$/i.test(file.name) || !isJson(text)) {
      showReplay(parseTurnLog(text, file.name));
      toast(`Opened turn log ${file.name}`);
    } else {
      const replay = JSON.parse(text);
      const problem = replayProblem(replay);
      if (problem) throw new Error(`${file.name}: ${problem}`);
      showReplay(replay);
      toast(`Opened replay ${file.name}`);
    }
  } catch (err) {
    toast(err.message, { error: true });
  }
}

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function setupDragAndDrop() {
  const overlay = $('#drop-overlay');
  let depth = 0; // dragenter/leave fire for every child element
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    overlay.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    // Dropped on a bot picker: choose the file there. Elsewhere: just add it to the lists.
    const picker = e.target.closest && e.target.closest('.bot-picker');
    const select = picker && picker.querySelector('select');
    for (const file of e.dataTransfer.files) openFile(file, select ? select.id : null);
  });
}

// ------------------------------------------------------------------ match

function showReplay(replay) {
  viewer.load(replay);
  showTab('match');
  const h = replay.house;
  $('#replay-info').textContent = replay.source === 'meowtel'
    ? `Real game from meow.tel (${h.kind}, ${h.map.width}x${h.map.height}). Sight is approximate; no scent or bell in real logs.`
    : `${h.kind}, ${h.map.width}x${h.map.height}, ${h.map.holes.length} holes · seed ${h.seed}, house #${h.index}`;
}

async function playMatch() {
  if (running) return stop();
  const seed = readInt('#match-seed', 1);
  const kind = $('#match-kind').value || undefined;
  try {
    const cat = await library.file($('#match-cat').value);
    const mouse = await library.file($('#match-mouse').value);
    const legs = [{ cat, mouse }];
    if ($('#match-both-legs').checked) legs.push({ cat: mouse, mouse: cat });
    await run('match', '#match-play', '#match-progress', async (signal, progress) => {
      showReplay(await playReplay({ seed, kind, legs, signal, onProgress: progress }));
    });
  } catch (err) {
    toast(err.message, { error: true });
  }
}

/** Plays house `index` of the last arena run (both legs) and opens it in the viewer. */
async function openArenaHouse(index) {
  if (running) return toast('Wait for the current run to finish, or stop it.', { error: true });
  const { a, b, seed, kind } = lastArena;
  await run('match', '#match-play', '#match-progress', async (signal, progress) => {
    showTab('match');
    showReplay(await playReplay({ seed, index, kind, legs: arenaLegs(a, b), signal, onProgress: progress }));
  });
}

function exportReplay() {
  const replay = viewer.replay;
  if (!replay) return;
  const h = replay.house;
  const name = replay.source === 'meowtel' ? `meowtel-${h.kind}-${replay.meta.houseId || 'game'}` : `${h.kind}-seed${h.seed}-house${h.index}`;
  downloadJson(`midnight-kitchen-${name}.json`, replay);
}

// ------------------------------------------------------------------ arena

async function startArena() {
  if (running) return stop();
  const houses = Math.min(1000, Math.max(1, readInt('#arena-houses', 20)));
  const seed = readInt('#arena-seed', 1);
  const kind = $('#arena-kind').value || undefined;
  try {
    const a = await library.file($('#arena-a').value);
    const b = await library.file($('#arena-b').value);
    lastArena = { a, b, seed, kind };
    startReport({ a: a.name, b: b.name, houses });
    $('#arena-status').textContent = '';
    await run('arena', '#arena-run', '#arena-progress', async (signal, progress) => {
      const final = await runArena({
        a, b, houses, seed, kind, signal,
        onHouse: (row, summary, done) => {
          addHouseRow(row, openArenaHouse);
          showSummary(summary, { a: a.name, b: b.name, total: houses });
          progress(done / houses);
        },
      });
      showSummary(final, { a: a.name, b: b.name, total: houses, seconds: final.seconds });
      $('#arena-status').textContent = `Done: ${houses} houses in ${final.seconds.toFixed(1)} s.`;
    });
  } catch (err) {
    toast(err.message, { error: true });
  }
}

// ------------------------------------------------------------------ running

/**
 * Runs `task(signal, progress)` with the button turned into a Stop button and a progress bar.
 * Only one match or arena runs at a time.
 */
async function run(kind, buttonSel, progressSel, task) {
  const button = $(buttonSel);
  const label = button.textContent;
  const bar = $(progressSel);
  const fill = bar.firstElementChild;
  running = { controller: new AbortController(), kind };
  button.textContent = 'Stop';
  button.classList.add('stop');
  bar.hidden = false;
  fill.style.width = '0%';
  try {
    await task(running.controller.signal, (fraction) => {
      fill.style.width = `${Math.round(fraction * 100)}%`;
    });
  } catch (err) {
    if (err instanceof Cancelled) toast('Stopped.');
    else toast(err.message, { error: true });
  } finally {
    running = null;
    button.textContent = label;
    button.classList.remove('stop');
    bar.hidden = true;
  }
}

function stop() {
  if (running) running.controller.abort();
}

function readInt(selector, fallback) {
  const n = Number($(selector).value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

// ------------------------------------------------------------------ keyboard

function onKey(e) {
  if ($('#tab-match').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (tag === 'SELECT' || tag === 'TEXTAREA') return;
  const jump = e.shiftKey ? 10 : 1;
  const actions = {
    ' ': () => viewer.togglePlay(),
    ArrowRight: () => viewer.step(jump),
    ArrowLeft: () => viewer.step(-jump),
    Home: () => viewer.setTurn(1),
    End: () => viewer.current && viewer.setTurn(viewer.current.lastFrame),
    ']': () => viewer.jumpEvent(1),
    '[': () => viewer.jumpEvent(-1),
    v: () => viewer.cycleView(),
    V: () => viewer.cycleView(),
  };
  const action = actions[e.key];
  if (!action) return;
  e.preventDefault();
  action();
}

// ------------------------------------------------------------------ start

async function main() {
  for (const button of document.querySelectorAll('[data-tab]')) button.addEventListener('click', () => showTab(button.dataset.tab));
  for (const link of document.querySelectorAll('[data-tab-link]')) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      showTab(link.dataset.tabLink);
    });
  }
  for (const button of document.querySelectorAll('[data-upload-for]')) button.addEventListener('click', () => pickFile(button.dataset.uploadFor));
  $('#file-input').addEventListener('change', (e) => {
    for (const file of e.target.files) openFile(file, uploadTarget);
    uploadTarget = null;
  });
  $('#replay-import').addEventListener('click', () => pickFile(null));
  $('#replay-export').addEventListener('click', exportReplay);
  $('#match-play').addEventListener('click', playMatch);
  $('#match-dice').addEventListener('click', () => {
    $('#match-seed').value = String(Math.floor(Math.random() * 1e6));
  });
  $('#arena-run').addEventListener('click', startArena);
  document.addEventListener('keydown', onKey);
  setupDragAndDrop();

  fillKindSelects();
  library.addEventListener('change', fillBotSelects);
  try {
    await library.load();
  } catch (err) {
    toast(`${err.message}. Serve the repository with \`npm run web\`.`, { error: true, ms: 10000 });
    return;
  }
  await applyUrlParams(new URLSearchParams(location.search));
}

/**
 * A match can be linked to: ?cat=greedy&mouse=random&seed=3&kind=pantry&legs=2&turn=120&view=cat
 * (built-in bot ids only). With cat and mouse given, the match is played right away.
 * ?tab=arena|about opens that tab.
 */
async function applyUrlParams(params) {
  if (params.has('tab')) showTab(params.get('tab'));
  const cat = params.get('cat');
  const mouse = params.get('mouse');
  if (!cat || !mouse || !library.get(cat) || !library.get(mouse)) return;
  $('#match-cat').value = cat;
  $('#match-mouse').value = mouse;
  if (params.has('seed')) $('#match-seed').value = params.get('seed');
  if (params.has('kind')) $('#match-kind').value = params.get('kind');
  $('#match-both-legs').checked = params.get('legs') === '2';
  await playMatch();
  if (params.has('view')) viewer.setView(params.get('view'));
  if (params.has('turn')) viewer.setTurn(Number(params.get('turn')));
}

main();
