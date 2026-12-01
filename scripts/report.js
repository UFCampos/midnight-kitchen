#!/usr/bin/env node
// Plain-text report of how one live version did, from the data `meowtel.js pull` saved.
//
//   node scripts/report.js [--version N] [--title "..."] [--discord]
//
// --version: the site's version number (each upload is one; default: the newest one seen).
// --discord: also post it to the webhook in env DISCORD_WEBHOOK_URL or `.discord-webhook` (git-ignored).
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'replays/auto');
const DISCORD_LIMIT = 1900; // Discord rejects messages over 2000 characters

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else { args[key] = next; i++; }
  }
  return args;
}

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const fmt = (x) => x.toFixed(1);

/** Builds the report text. Exported so the automation can reuse it. */
function buildReport({ version, title } = {}) {
  const history = readJson(path.join(DATA, 'history.json'), []);
  const legs = readJson(path.join(DATA, 'index.json'), []);
  if (!history.length) throw new Error('No history yet: run `node scripts/meowtel.js pull` first.');

  const v = Number(version ?? Math.max(...history.map((m) => m.version)));
  const matches = history.filter((m) => m.version === v).sort((a, b) => a.playedAt - b.playedAt);
  if (!matches.length) throw new Error(`No matches for version ${v}.`);

  // Match level: W/D/L, points, Elo.
  const wins = matches.filter((m) => m.myPoints > m.theirPoints).length;
  const draws = matches.filter((m) => m.myPoints === m.theirPoints).length;
  const losses = matches.length - wins - draws;
  const eloStart = matches[0].eloAfter - matches[0].eloChange;
  const eloEnd = matches.at(-1).eloAfter;

  // Role level, from the replays we still have for this version.
  const ours = (leg) => (leg.you === 'cat' ? leg.score.cat : leg.score.mouse);
  const theirs = (leg) => (leg.you === 'cat' ? leg.score.mouse : leg.score.cat);
  const vLegs = legs.filter((l) => l.version === v && l.score);
  const role = (r) => vLegs.filter((l) => l.you === r);
  const roleLine = (r) => {
    const ls = role(r);
    return ls.length ? `${fmt(avg(ls.map(ours)))} - ${fmt(avg(ls.map(theirs)))} per leg (${ls.length} legs)` : 'no replays';
  };

  // Worst and best opponents by point difference.
  const byDiff = [...matches].sort((a, b) => (a.myPoints - a.theirPoints) - (b.myPoints - b.theirPoints));
  const line = (m) => `  ${m.opponent.padEnd(22)} ${String(m.myPoints).padStart(3)} - ${m.theirPoints}`;

  const hours = (matches.at(-1).playedAt - matches[0].playedAt) / 3.6e6;
  const text = [
    title ?? `Midnight Kitchen report: site version ${v}`,
    `${matches.length} matches over ${fmt(hours)} h`,
    `W/D/L        ${wins} / ${draws} / ${losses}  (${Math.round((100 * wins) / matches.length)}% wins)`,
    `Points/match ${fmt(avg(matches.map((m) => m.myPoints)))} - ${fmt(avg(matches.map((m) => m.theirPoints)))}`,
    `Elo          ${eloStart} -> ${eloEnd} (${eloEnd - eloStart >= 0 ? '+' : ''}${eloEnd - eloStart})`,
    `As cat       ${roleLine('cat')}`,
    `As mouse     ${roleLine('mouse')}`,
    'Worst matches:',
    ...byDiff.slice(0, 5).map(line),
    'Best matches:',
    ...byDiff.slice(-3).reverse().map(line),
  ].join('\n');
  return { version: v, text, matches: matches.length };
}

function readWebhook() {
  if (process.env.DISCORD_WEBHOOK_URL) return process.env.DISCORD_WEBHOOK_URL.trim();
  const file = path.join(ROOT, '.discord-webhook');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  throw new Error('No webhook: set DISCORD_WEBHOOK_URL or create .discord-webhook.');
}

/** Posts plain text to Discord, inside a code block so the columns line up. */
async function postDiscord(text) {
  const body = '```\n' + text.slice(0, DISCORD_LIMIT) + '\n```';
  const res = await fetch(readWebhook(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: body, allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) throw new Error(`Discord webhook: HTTP ${res.status} ${await res.text()}`);
}

const RANKING_TOP = 5;    // leaders shown in the ranking section
const RANKING_AROUND = 2; // rows shown above and below our own row

/**
 * Current leaderboard from the site: the top rows plus the rows around ours.
 * Needs the session cookie (same as `meowtel.js`), so it is fetched live, not from saved data.
 */
async function buildRanking() {
  const { api } = require('./meowtel.js');
  const [{ leaderboard }, { standing }] = await Promise.all([api('/api/leaderboard'), api('/api/my-bot')]);
  const row = (r) => {
    const lr = r.lastRound ? `${r.lastRound.wins}/${r.lastRound.draws}/${r.lastRound.losses}` : '-';
    const mark = r.rank === standing.rank ? '>' : ' ';
    return `${mark}${String(r.rank).padStart(3)}. ${String(r.name).slice(0, 22).padEnd(22)} ${String(r.elo).padStart(5)}  ${lr}`;
  };
  const near = leaderboard.filter((r) => r.rank > RANKING_TOP && Math.abs(r.rank - standing.rank) <= RANKING_AROUND);
  const sign = standing.eloChange >= 0 ? '+' : '';
  return [
    `Ranking: #${standing.rank} of ${standing.of}, Elo ${standing.elo} (${sign}${standing.eloChange})`,
    '   #  name                      Elo  last round W/D/L',
    ...leaderboard.filter((r) => r.rank <= RANKING_TOP).map(row),
    ...(near.length && near[0].rank > RANKING_TOP + 1 ? ['  ...'] : []),
    ...near.map(row),
  ].join('\n');
}

module.exports = { buildReport, buildRanking, postDiscord };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  (async () => {
    let { text } = buildReport({ version: args.version, title: typeof args.title === 'string' ? args.title : undefined });
    // The ranking needs the site session; if that fails, still send the report and say why.
    try { text = `${await buildRanking()}\n\n${text}`; }
    catch (e) { text += `\n\n(ranking unavailable: ${e.message})`; }
    console.log(text);
    if (args.discord) { await postDiscord(text); console.log('\n(posted to Discord)'); }
  })().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
}
