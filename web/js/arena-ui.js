// The arena tab: runs bot A vs bot B over N houses (runner.js) and shows the same numbers as
// `node sim/arena.js`, updated live as houses finish.

import { $, el } from './dom.js';

const signed = (v, digits = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
const fixed = (v, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '–');

/** Resets the report for a new run. */
export function startReport({ a, b, houses }) {
  $('#arena-empty').hidden = true;
  $('#arena-report').hidden = false;
  $('#arena-headline').replaceChildren(el('p', { class: 'hint' }, `Playing ${houses} houses: ${a} vs ${b}…`));
  $('#arena-stats').replaceChildren();
  $('#arena-kinds').replaceChildren();
  $('#arena-errors').replaceChildren();
  $('#arena-houses-table').replaceChildren(el('thead', {}, el('tr', {},
    ...['House', 'Kind', 'Size', 'A points', 'B points', 'A − B'].map((h) => el('th', {}, h)))), el('tbody'));
}

/**
 * Adds a finished house to the table. `onOpen(index)` is called when the user clicks it.
 * @param {{ index: number, kind: string, size: string, aPoints: number, bPoints: number }} row
 */
export function addHouseRow(row, onOpen) {
  const diff = row.aPoints - row.bPoints;
  const open = () => onOpen(row.index);
  const tr = el('tr', {
    tabindex: '0',
    title: 'Open this house in the viewer (both legs)',
    onclick: open,
    onkeydown: (e) => {
      if (e.key === 'Enter') open();
    },
  },
  el('td', {}, `#${row.index}`), el('td', {}, row.kind), el('td', {}, row.size),
  el('td', {}, String(row.aPoints)), el('td', {}, String(row.bPoints)),
  el('td', { class: diff > 0 ? 'pos' : diff < 0 ? 'neg' : '' }, signed(diff, 0)));
  $('#arena-houses-table tbody').append(tr);
}

/** Shows a summary (ArenaTally.summary(), plus a, b, seconds when the run is over). */
export function showSummary(s, { a, b, total, seconds }) {
  const stat = (label, value, cls = '') => el('div', { class: 'stat' }, el('span', { class: 'label' }, label), el('span', { class: `value ${cls}` }, value));
  const diffClass = s.diff.mean > 0 ? 'pos' : s.diff.mean < 0 ? 'neg' : '';
  $('#arena-headline').replaceChildren(
    stat('A wins / draws / losses', `${s.wins} / ${s.draws} / ${s.losses}`),
    stat('Mean diff (A − B) ± 95% CI', `${signed(s.diff.mean)} ± ${fixed(s.diff.ci95)}`, diffClass),
    stat('Houses', `${s.houses}${s.houses < total ? ` / ${total}` : ''}`),
    el('div', { class: 'who' }, el('div', {}, `A = ${a}`), el('div', {}, `B = ${b}`),
      el('div', {}, seconds !== undefined ? `${fixed(seconds, 1)} s` : 'running…')),
  );

  const legs = s.houses; // each side plays each role once per house
  const rows = [
    ['match points / house', fixed(s.sideA.meanPoints), fixed(s.sideB.meanPoints)],
    ['catches / leg (as cat)', fixed(s.sideA.catches / legs), fixed(s.sideB.catches / legs)],
    ['deliveries / leg (as mouse)', fixed(s.sideA.deliveries / legs), fixed(s.sideB.deliveries / legs)],
    ['hiding tax paid / leg', fixed(s.sideA.hidingTaxPaid / legs), fixed(s.sideB.hidingTaxPaid / legs)],
    ['ms / turn', fixed(s.sideA.msPerTurn, 3), fixed(s.sideB.msPerTurn, 3)],
    ['errors', s.sideA.errors, s.sideB.errors],
    ['timeouts', s.sideA.timeouts, s.sideB.timeouts],
    ['invalid actions', s.sideA.invalid, s.sideB.invalid],
    ['legs out of time', s.sideA.outOfTime, s.sideB.outOfTime],
  ];
  $('#arena-stats').replaceChildren(
    el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'A'), el('th', {}, 'B'))),
    el('tbody', {}, ...rows.map(([label, va, vb]) => el('tr', {}, el('td', {}, label), el('td', {}, String(va)), el('td', {}, String(vb))))),
  );

  $('#arena-kinds').replaceChildren(
    el('thead', {}, el('tr', {}, el('th', {}, 'Kind'), el('th', {}, 'Houses'), el('th', {}, 'Mean diff ± 95% CI'))),
    el('tbody', {}, ...Object.entries(s.kinds).map(([kind, k]) => el('tr', {},
      el('td', {}, kind), el('td', {}, String(k.houses)),
      el('td', { class: k.mean > 0 ? 'pos' : k.mean < 0 ? 'neg' : '' }, `${signed(k.mean)} ± ${fixed(k.ci95)}`)))),
  );

  $('#arena-errors').replaceChildren(...(s.errorSamples.length
    ? [el('h3', {}, 'First errors'), el('ul', { class: 'error-list' }, ...s.errorSamples.map((e) => el('li', {}, e)))]
    : []));
}
