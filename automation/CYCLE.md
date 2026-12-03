# Improvement cycle (runbook for the scheduled agent)

A scheduled run every 30 minutes reads `automation/state.json`, does the ONE step its phase asks for,
updates the state, commits it, and stops. Every run starts with no memory: this file and the state
are the whole context. Work in `F:\repos\midnight-kitchen` on `main` (`git pull` first).

```
measuring ──(≥ MIN_MATCHES on the live version)──▶ improving ──(PR passes the gates)──▶ user uploads ──▶ measuring
                                                       │
                                                       └─(PR fails the gates)─▶ feedback to the thread (max 2), then skip
```

## Constants
- `MIN_MATCHES = 60` matches of the live version before judging it (about one full round).
- **Last upload: 2026-12-04 21:00 Argentina time (UTC−3).** The site closes at 23:59:59. After 21:00 never upload.
- Bot work happens in the T3 thread `mcp:launch:bd688a7375dca9c8427ee9c7beb513f14c3e1dee0295b79da4b8b573759dc641`
  (Opus 5.5, effort max, ultracode on, provider instance `claudeAgent` since 2026-12-02 because `claudeAgent_2` hit a billing error; never reconfigure it unasked and never
  start other agents on it; worktree `C:\Users\lolog\.t3\worktrees\midnight-kitchen\feat-bot-v2-d03def49f55b8d84`).

## Every run
1. `git pull`, read `automation/state.json`.
2. `node scripts/meowtel.js pull --max 300` (if it says the cookie expired: post that to Discord with
   `node scripts/report.js`-style webhook text, set `blocked: "cookie"` in the state and stop).
3. Do the phase step below. Append one line to `automation/log.md`. Commit state + log + `replays/auto` and push.

## Phase `measuring`
- Count matches of `state.liveSiteVersion` in `replays/auto/history.json`.
- Fewer than `MIN_MATCHES`: stop.
- Otherwise:
  1. `node scripts/report.js --version <liveSiteVersion> --title "<botVersion> live report" --discord`
     and save the text to `automation/reports/<botVersion>.txt`.
  2. Freeze the live bot as `sim/bots/<botVersion>.js` if it isn't there yet (copy of `src/bot.js`).
  3. Send the improvement task to the bot thread (`t3_thread_send`, mode `queue`), with: the report text,
     the folder of new replays (`replays/auto`), the frozen live bot to beat, the gates below, the branch
     `feat/bot-<nextVersion>`, and the instruction to open a PR titled "Bot <nextVersion>" with a
     changelog under 180 characters, NOT merging, and blocking on background jobs inside its turn.
  4. Set `phase: "improving"`, `taskSentAt`, `attempts: 0`.

## Phase `improving`
- If the bot thread is still running: stop.
- If there is no open PR titled "Bot <nextVersion>" and the thread is idle: send it a short nudge to
  finish and open the PR (count it in `attempts`). After 3 attempts, post to Discord and set `blocked: "thread"`.
- If the PR is open, check the gates yourself in the thread's worktree (never trust the PR text alone):
  1. `npm test` passes, `npm run check` passes.
  2. Fresh-seed arena (a seed the PR does not mention, 100 houses) against the frozen live bot:
     mean diff > 0 and no errors or timeouts.
     **Targeted-fix exception** (user decision 2026-12-01): a change aimed at a specific live opponent
     may instead pass with arena mean diff >= -0.5 with 0 inside its confidence interval (no errors or
     timeouts), PLUS a paired eval vs a sim opponent model validated against real replays that is
     > 0 with its ±interval above 0. The PR must name the model and its live evidence.
  3. The paired real-house evaluation the PR reports (`scripts/live-vs-sim.js` or equivalent) is > 0
     against the live version.
  4. `web/bots/index.json` lists none of our own versions.
  5. Changelog under 180 characters.
- All gates pass: merge the PR and `git pull`. **Do NOT upload**: the site rejects automated submits
  (HTTP 403 "Please submit from the site"), so the user uploads by hand. Post to Discord:
  "<nextVersion> ready to upload: <changelog>" plus the gate numbers, add a `CHANGELOG.md` entry, and set
  `phase: "awaiting-upload"`.

## Phase `awaiting-upload`
- Run `node scripts/meowtel.js status`. If the newest live submission is still the old version: stop.
- Once the user's upload is live: set `phase: "measuring"`, `botVersion: nextVersion`,
  `liveSiteVersion` (the new site version seen in `replays/auto/history.json`), `nextVersion: +1`,
  `uploadedAt`, and a fresh 60-match window.
- A gate fails: comment the failing numbers to the thread (it keeps working on the same PR), `attempts += 1`.
  After 2 failed attempts: post to Discord "v<next> did not beat the live bot, keeping it", close the PR
  with a comment, and go back to `measuring` with the same live version and a fresh 60-match window.

## After the last upload time
Post a final report to Discord, set `phase: "done"`, and disable the scheduled task.
