// The match viewer: playback (play / step / scrub / jump to events), the point-of-view toggle,
// the overlay layers and the side panels. Everything it shows comes from LegView frames
// (replay.js); drawing the board is render.js's job.

import { LegView, describeEvent } from './replay.js';
import { BoardRenderer } from './render.js';
import { $, el, formatNumber } from './dom.js';

const TIMELINE_SKIP = new Set(['cheeseSpawned']); // too frequent to be useful as markers
const EVENT_COLORS = { caught: 'var(--danger)', delivered: 'var(--accent)', hidingTax: 'var(--tax)', pickup: '#d9a441', dropped: '#d9a441', cheeseSpawned: 'var(--faint)' };

export class Viewer {
  constructor() {
    this.renderer = new BoardRenderer($('#board'));
    this.replay = null;
    this.legs = [];
    this.legIndex = 0;
    this.turn = 1;
    this.view = 'god';
    this.layers = {};
    this.playing = false;
    this.speed = 12; // turns per second
    this.lastTick = 0;
    this.timer = null; // the one pending playback tick

    for (const box of document.querySelectorAll('[data-layer]')) {
      this.layers[box.dataset.layer] = box.checked;
      box.addEventListener('change', () => {
        this.layers[box.dataset.layer] = box.checked;
        this.render();
      });
    }
    for (const button of document.querySelectorAll('[data-view]')) {
      button.addEventListener('click', () => this.setView(button.dataset.view));
    }
    $('#btn-play').addEventListener('click', () => this.togglePlay());
    $('#btn-back').addEventListener('click', () => this.step(-1));
    $('#btn-forward').addEventListener('click', () => this.step(1));
    $('#btn-first').addEventListener('click', () => this.setTurn(1));
    $('#btn-last').addEventListener('click', () => this.setTurn(this.current ? this.current.lastFrame : 1));
    $('#btn-prev-event').addEventListener('click', () => this.jumpEvent(-1));
    $('#btn-next-event').addEventListener('click', () => this.jumpEvent(1));
    $('#scrubber').addEventListener('input', (e) => {
      this.pause();
      this.setTurn(Number(e.target.value));
    });
    const speed = $('#speed');
    const showSpeed = () => {
      this.speed = Number(speed.value);
      $('#speed-out').textContent = `${this.speed}/s`;
    };
    speed.addEventListener('input', showSpeed);
    showSpeed();

    new ResizeObserver(() => this.layout()).observe($('#board-wrap'));
    this.setControlsEnabled(false);
  }

  get current() {
    return this.legs[this.legIndex] || null;
  }

  /** Shows a replay (replay.js), starting at turn 1 of its first leg. */
  load(replay) {
    this.pause();
    this.replay = replay;
    this.legs = replay.legs.map((_, i) => new LegView(replay, i));
    this.renderLegTabs();
    this.renderParams();
    $('#board-empty').hidden = true;
    this.setControlsEnabled(true);
    this.setLeg(0);
  }

  setLeg(index) {
    this.legIndex = index;
    for (const [i, tab] of [...$('#leg-tabs').children].entries()) tab.setAttribute('aria-selected', String(i === index));
    const leg = this.current;
    $('#scrubber').max = String(leg.lastFrame);
    $('#score-cat-name').textContent = leg.leg.cat.name;
    $('#score-mouse-name').textContent = leg.leg.mouse.name;
    $('#score-cat-name').title = leg.leg.cat.name;
    $('#score-mouse-name').title = leg.leg.mouse.name;
    this.renderTimeline();
    this.renderEventList();
    this.layout();
    this.setTurn(1);
  }

  setView(view) {
    this.view = view;
    for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-checked', String(b.dataset.view === view));
    this.render();
  }

  cycleView() {
    const views = ['god', 'cat', 'mouse'];
    this.setView(views[(views.indexOf(this.view) + 1) % views.length]);
  }

  setTurn(turn) {
    if (!this.current) return;
    this.turn = Math.min(Math.max(1, turn), this.current.lastFrame);
    this.render();
  }

  step(delta) {
    this.pause();
    this.setTurn(this.turn + delta);
  }

  /** Frames right after an event happened, i.e. where its result is on the board. */
  eventFrames() {
    const leg = this.current;
    const frames = leg.events.filter((e) => !TIMELINE_SKIP.has(e.type)).map((e) => Math.min(e.turn + 1, leg.lastFrame));
    return [...new Set(frames)].sort((a, b) => a - b);
  }

  jumpEvent(direction) {
    if (!this.current) return;
    this.pause();
    const frames = this.eventFrames();
    const target = direction > 0 ? frames.find((f) => f > this.turn) : frames.reverse().find((f) => f < this.turn);
    if (target !== undefined) this.setTurn(target);
  }

  // ------------------------------------------------------------ playback

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  play() {
    if (!this.current) return;
    if (this.turn >= this.current.lastFrame) this.setTurn(1);
    this.playing = true;
    this.lastTick = performance.now();
    this.updatePlayButton();
    this.scheduleTick();
  }

  pause() {
    this.playing = false;
    clearTimeout(this.timer);
    this.updatePlayButton();
  }

  /**
   * Playback runs on a timer rather than requestAnimationFrame, which some embedded or
   * background views never fire. Each tick catches up on all turns due since the last one.
   */
  scheduleTick() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(performance.now()), Math.max(16, 1000 / this.speed));
  }

  tick(now) {
    if (!this.playing) return;
    const due = Math.floor(((now - this.lastTick) / 1000) * this.speed);
    if (due > 0) {
      this.lastTick += (due / this.speed) * 1000;
      this.setTurn(this.turn + due);
      if (this.turn >= this.current.lastFrame) return this.pause();
    }
    this.scheduleTick();
  }

  updatePlayButton() {
    const button = $('#btn-play');
    button.textContent = this.playing ? '❚❚' : '▶';
    button.setAttribute('aria-label', this.playing ? 'Pause' : 'Play');
  }

  setControlsEnabled(enabled) {
    for (const id of ['btn-play', 'btn-back', 'btn-forward', 'btn-first', 'btn-last', 'btn-prev-event', 'btn-next-event', 'scrubber', 'replay-export']) {
      $(`#${id}`).disabled = !enabled;
    }
  }

  // ------------------------------------------------------------ drawing

  /** Fits the board to its box (on load and whenever the box changes size). */
  layout() {
    if (!this.current) return;
    const wrap = $('#board-wrap');
    const pad = 16;
    this.renderer.layout(this.replay.house.map, this.replay.house.params, wrap.clientWidth - pad, wrap.clientHeight - pad);
    this.render();
  }

  render() {
    const leg = this.current;
    if (!leg) return;
    const frame = leg.frame(this.turn);
    this.renderer.draw(frame, { view: this.view, layers: this.layers });
    $('#scrubber').value = String(frame.turn);
    $('#turn-label').innerHTML = frame.isFinal
      ? `<strong>final</strong> after ${leg.turns.length} turns`
      : `turn <strong>${frame.turn}</strong> / ${leg.turns.length}`;
    this.renderScore(frame);
    this.renderBot('cat', frame);
    this.renderBot('mouse', frame);
    this.highlightEvents(frame.turn);
  }

  renderScore(frame) {
    $('#score-cat').textContent = frame.score.cat;
    $('#score-mouse').textContent = frame.score.mouse;
    const { mouse, cat, record } = frame;
    const parts = [`cat stamina ${formatNumber(cat.stamina, 1)}`];
    if (mouse.tunneling) parts.push(`mouse tunneling to hole ${mouse.tunneling.to} (${mouse.tunneling.turnsLeft} left)`);
    else if (mouse.inHole !== null) parts.push(`mouse in hole ${mouse.inHole}`);
    if (mouse.carrying) parts.push('carrying cheese');
    if (record && record.heavy) parts.push('heavy this turn');
    if (record && record.bell !== null && record.bell !== undefined) parts.push(`bell ${record.bell}${record.bellLoud ? ' (loud)' : ''}`);
    $('#state-line').textContent = parts.join(' · ');
  }

  renderBot(role, frame) {
    const record = frame.record;
    const status = $(`#${role}-status`);
    const consoleBox = $(`#${role}-console`);
    if (!record) {
      $(`#${role}-action`).textContent = frame.isFinal ? 'game over' : '–';
      $(`#${role}-debug`).textContent = '';
      status.textContent = '';
      status.className = 'badge';
      consoleBox.replaceChildren();
      return;
    }
    const action = record[`${role}Action`];
    $(`#${role}-action`).textContent = formatAction(action);
    $(`#${role}-debug`).textContent = record[`${role}Debug`] || '';
    const st = record[`${role}Status`];
    const sees = role === 'cat' ? frame.catSeesMouse : frame.mouseSeesCat;
    status.textContent = st === 'ok' ? `${role === 'cat' ? 'sees the mouse' : 'sees the cat'}: ${sees ? 'yes' : 'no'}` : st;
    status.className = `badge ${st !== 'ok' ? 'bad' : sees ? 'good' : ''}`;
    const lines = [...(record[`${role}Logs`] || [])].map((line) => el('div', {}, line));
    const error = record[`${role}Error`];
    if (error) lines.push(el('div', { class: 'err' }, `error: ${error}`));
    consoleBox.replaceChildren(...lines);
  }

  renderLegTabs() {
    const tabs = this.replay.legs.map((leg, i) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': 'false',
      title: `${leg.cat.name} (cat) vs ${leg.mouse.name} (mouse), ${leg.score.cat}-${leg.score.mouse}`,
      onclick: () => {
        this.pause();
        this.setLeg(i);
      },
    }, `Leg ${leg.leg}: ${leg.score.cat}–${leg.score.mouse}`));
    $('#leg-tabs').replaceChildren(...tabs);
  }

  renderTimeline() {
    const leg = this.current;
    const span = Math.max(1, leg.lastFrame - 1);
    const marks = leg.events.filter((e) => !TIMELINE_SKIP.has(e.type)).map((e) => {
      const frame = Math.min(e.turn + 1, leg.lastFrame);
      return el('button', {
        type: 'button',
        class: `ev-${e.type}`,
        style: `left: ${((frame - 1) / span) * 100}%`,
        title: `turn ${e.turn}: ${describeEvent(e)}`,
        'aria-label': `turn ${e.turn}: ${describeEvent(e)}`,
        tabindex: '-1',
        onclick: () => {
          this.pause();
          this.setTurn(frame);
        },
      });
    });
    $('#timeline-marks').replaceChildren(...marks);
  }

  renderEventList() {
    const leg = this.current;
    const items = leg.events.map((e) => {
      const frame = Math.min(e.turn + 1, leg.lastFrame);
      const li = el('li', { 'data-frame': String(frame) }, el('button', {
        type: 'button',
        onclick: () => {
          this.pause();
          this.setTurn(frame);
        },
      },
      el('span', { class: 'dot', style: `background: ${EVENT_COLORS[e.type] || 'var(--muted)'}` }),
      el('span', { class: 't' }, `t${e.turn}`),
      el('span', {}, describeEvent(e))));
      return li;
    });
    $('#events-list').replaceChildren(...items);
    const counts = {};
    for (const e of leg.events) counts[e.type] = (counts[e.type] || 0) + 1;
    $('#events-count').textContent = `${counts.caught || 0} catches · ${counts.delivered || 0} deliveries · ${counts.hidingTax || 0} tax`;
  }

  highlightEvents(frame) {
    let first = null;
    for (const li of $('#events-list').children) {
      const on = Number(li.dataset.frame) === frame;
      li.classList.toggle('current', on);
      if (on && !first) first = li;
    }
    if (first && this.playing) first.scrollIntoView({ block: 'nearest' });
  }

  renderParams() {
    const { house, rules } = this.replay;
    const table = $('#params-table');
    if (house.params) {
      table.replaceChildren(...Object.entries(house.params).map(([key, value]) => el('tr', {}, el('td', {}, key), el('td', {}, formatNumber(value, 2)))));
      return;
    }
    // A real game: the hidden numbers are unknown; show the public ones its log gives.
    const known = Object.entries(rules).filter(([, v]) => typeof v === 'number');
    table.replaceChildren(
      el('tr', {}, el('td', { colspan: '2', class: 'muted' }, 'Real game: hidden numbers unknown. Public rules from the log:')),
      ...known.map(([key, value]) => el('tr', {}, el('td', {}, key), el('td', {}, formatNumber(value, 2)))),
    );
  }
}

function formatAction(action) {
  if (!action) return '–';
  const parts = [action.move];
  if (action.sprint) parts.push('sprint');
  if (action.look) parts.push(`look ${action.look}`);
  if (action.tunnel !== undefined) parts.push(`tunnel → ${action.tunnel}`);
  if (action.drop) parts.push('drop');
  return parts.join(' · ');
}
