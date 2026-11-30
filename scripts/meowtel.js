#!/usr/bin/env node
// meow.tel client: downloads our match replays and uploads a bot version.
//
// It talks to the same JSON API the site's own pages use, with the session cookie of a
// logged-in browser (meow.tel signs in through GitHub, so there is no API token).
//
//   node scripts/meowtel.js pull   [--max 200] [--out replays/auto]
//   node scripts/meowtel.js submit --changelog "..." [--model "Claude Opus 5.5"] [--file src/bot.js] --yes
//
// Session cookie, in this order: env MEOWTEL_COOKIE, or the file named by MEOWTEL_COOKIE_FILE,
// or `.meowtel-cookie` in the repo root (git-ignored). Value: the whole `Cookie:` header as the
// browser sends it to meow.tel (DevTools → Network → any /api request → Request Headers → cookie).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE = 'https://meow.tel';
const ROOT = path.resolve(__dirname, '..');
const CHANGELOG_MAX = 180; // the site cuts the changelog at ~200 characters
const DEFAULT_MODEL = 'Claude Opus 5.5';
const REQUEST_GAP_MS = 250; // be gentle with the server: one request at a time, small gap
const GONE_STREAK_STOP = 5;  // stop after this many matches in a row whose replays were deleted

// ------------------------------------------------------------------ args and auth

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { args._.push(a); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else { args[key] = next; i++; }
  }
  return args;
}

function readCookie() {
  if (process.env.MEOWTEL_COOKIE) return process.env.MEOWTEL_COOKIE.trim();
  const file = process.env.MEOWTEL_COOKIE_FILE || path.join(ROOT, '.meowtel-cookie');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  throw new Error('No session cookie. Set MEOWTEL_COOKIE, MEOWTEL_COOKIE_FILE, or create .meowtel-cookie (see the header of this file).');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(urlPath, options = {}) {
  const res = await fetch(BASE + urlPath, {
    ...options,
    headers: { cookie: readCookie(), accept: 'application/json', ...(options.headers || {}) },
    redirect: 'manual', // an expired session redirects to GitHub login instead of answering
  });
  if (res.status === 401 || (res.status >= 300 && res.status < 400)) {
    throw new Error(`Not logged in (HTTP ${res.status}). The session cookie expired: copy a fresh one.`);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${urlPath}: HTTP ${res.status} ${body?.error ?? ''}`.trim());
  return body;
}

// ------------------------------------------------------------------ turn log

/** Same conversion as the site's download button (meow.tel/viewer/turnlog.js), so files match. */
function turnLog(r) {
  const head = {
    about: 'Midnight Kitchen turn log. Line 1 is this header; every later line is one turn. ' +
      'x grows to the east and y to the south. "actions" is what each bot returned that turn, ' +
      '"debug" is the debug string your bot returned, "logs" its console.log lines, "errors" a crash or timeout.',
    house: r.seed,
    houseType: r.house ?? null,
    you: r.you ?? null,
    players: r.players,
    result: r.result,
    rules: r.rules,
    map: r.map,
  };
  const lines = r.frames.map((f) => {
    const { t, scent, debug, ...rest } = f;
    const text = Object.fromEntries(Object.entries(debug ?? {}).filter(([, d]) => d?.text).map(([role, d]) => [role, d.text]));
    return { turn: t, ...rest, ...(Object.keys(text).length && { debug: text }) };
  });
  return [head, ...lines].map((l) => JSON.stringify(l)).join('\n') + '\n';
}

const safe = (s) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_');

// ------------------------------------------------------------------ pull

async function pull(args) {
  const max = Number(args.max ?? 200);
  const outDir = path.resolve(ROOT, args.out ?? 'replays/auto');
  fs.mkdirSync(path.join(outDir, 'raw'), { recursive: true });

  // 1. The match list, newest first, paginated like the matches page does.
  const matches = [];
  let before = null;
  while (matches.length < max) {
    const page = await api(before ? `/api/my-history?before=${encodeURIComponent(before)}` : '/api/my-history');
    matches.push(...page.matches);
    if (!page.more || page.matches.length === 0) break;
    before = page.matches.at(-1).id;
    await sleep(REQUEST_GAP_MS);
  }
  matches.length = Math.min(matches.length, max);
  saveHistory(outDir, matches);

  // 2. Both legs of every match we don't have yet. Old replays get deleted by the site, so a 404 is normal.
  let saved = 0, skipped = 0, missing = 0, goneInARow = 0;
  const index = [];
  for (const m of matches) {
    // The site keeps only recent replays: once a run of matches is gone, older ones are gone too.
    if (goneInARow >= GONE_STREAK_STOP) break;
    let foundAny = false;
    for (const leg of legsOf(m)) {
      const rawFile = path.join(outDir, 'raw', `${safe(m.id)}-${leg}.json`);
      let replay;
      if (fs.existsSync(rawFile)) { replay = JSON.parse(fs.readFileSync(rawFile, 'utf8')); skipped++; }
      else {
        try { replay = await api(`/api/replays/${encodeURIComponent(m.id)}/${leg}`); }
        catch (e) { if (/HTTP 404/.test(e.message)) { missing++; await sleep(REQUEST_GAP_MS); continue; } throw e; }
        fs.writeFileSync(rawFile, JSON.stringify(replay));
        saved++;
        await sleep(REQUEST_GAP_MS);
      }
      const logName = `${safe(replay.seed)}-${safe(replay.players.cat)}-vs-${safe(replay.players.mouse)}.jsonl`;
      fs.writeFileSync(path.join(outDir, logName), turnLog(replay));
      foundAny = true;
      index.push({ match: m.id, version: m.version, playedAt: m.playedAt, opponent: m.opponent, leg, file: logName, you: replay.you, house: replay.house, players: replay.players, score: replay.result?.score });
    }
    goneInARow = foundAny ? 0 : goneInARow + 1;
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2));
  console.log(`${matches.length} matches: ${saved} legs downloaded, ${skipped} already here, ${missing} no longer on the site → ${path.relative(ROOT, outDir)}`);
}

/**
 * Keeps every match row the site ever listed (id, version, points, Elo), merged by id.
 * Replays get deleted after a while; these rows are small and stay useful for reports.
 */
function saveHistory(outDir, matches) {
  const file = path.join(outDir, 'history.json');
  const byId = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).map((m) => [m.id, m]) : []);
  for (const m of matches) byId.set(m.id, m);
  const all = [...byId.values()].sort((a, b) => b.playedAt - a.playedAt);
  fs.writeFileSync(file, JSON.stringify(all, null, 1));
}

/** Our standing and submissions, as shown on the home page. */
async function status() {
  const bot = await api('/api/my-bot');
  console.log(JSON.stringify(bot, null, 2));
  return bot;
}

/** Leg numbers of a match as listed by /api/my-history (falls back to both legs). */
function legsOf(m) {
  const legs = [m.catLeg, m.mouseLeg].filter((l) => l !== undefined && l !== null);
  return legs.length ? legs : [0, 1];
}

// ------------------------------------------------------------------ submit

async function submit(args) {
  const file = path.resolve(ROOT, args.file ?? 'src/bot.js');
  const changelog = String(args.changelog ?? '').trim();
  const model = String(args.model ?? DEFAULT_MODEL);
  if (!changelog) throw new Error('--changelog is required (what changed and why).');
  if (changelog.length > CHANGELOG_MAX) throw new Error(`Changelog is ${changelog.length} chars; keep it under ${CHANGELOG_MAX}.`);

  // Never upload something that fails our own checks: every upload plays for Elo.
  console.log('Running the tests and the upload check first...');
  execFileSync(process.execPath, ['--test'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/check.js'), file], { cwd: ROOT, stdio: 'inherit' });

  const source = fs.readFileSync(file, 'utf8');
  console.log(`\nAbout to upload ${path.relative(ROOT, file)} (${source.length} bytes)\n  model:     ${model}\n  changelog: ${changelog}`);
  if (args.yes !== true) { console.log('\nDry run. Add --yes to really upload (it replaces the bot on the live ladder).'); return; }

  const res = await api('/api/submissions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source, changelog, model }),
  });
  if (res?.needsProfile) throw new Error('The site asks for your profile details first: upload once from the browser.');
  console.log('Uploaded: the bot passed the site check and plays from the next round.');
}

// ------------------------------------------------------------------ main

module.exports = { api, pull, status, submit, turnLog };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const command = { pull, submit, status }[args._[0]];
  if (!command) {
    console.error('Usage: node scripts/meowtel.js pull [--max N] [--out dir] | status | submit --changelog "..." [--model M] [--file f] [--yes]');
    process.exit(2);
  }
  command(args).catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
}
