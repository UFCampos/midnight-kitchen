# Midnight Kitchen bot — agent guide

Bot for Meowtel's Midnight Kitchen challenge (cat & mouse, see `docs/RULES.md`).
This repo is also part of a job application: reviewers will read the code and the
author must be able to explain every line in a live interview.

## Hard rules for the submitted bot (`src/bot.js`)
- ONE plain JavaScript file. No `require`, no `import`, no `module.exports` needed by the site
  (a guarded `if (typeof module !== 'undefined') module.exports = { createBot };` at the very end is OK for local tests).
- No network, no file system, no globals tricks, no peeking at the engine. Anything that smells like
  exploiting the platform is forbidden (bots that break rules are removed).
- Must never throw: every `act` is wrapped in try/catch with a safe fallback move.
- Budget: 50 ms per `act`, 5 s per game total (~12 ms/turn average), 500 ms for `createBot`.
  Aim for < 3 ms/turn on typical maps.
- Use `debug` / `debugTiles` to explain decisions ("intercepting at 12,4").

## Code style
- Readable over clever. Short functions, named constants, comments explain *why*.
- Sections in `src/bot.js`: constants → grid/pathfinding utils → parameter estimation →
  cat logic → mouse logic → `createBot`.
- No dependencies anywhere in the repo (Node >= 20.19 built-ins only, `node:test` for tests).

## Layout and ownership
See `docs/ARCHITECTURE.md` for the interfaces between modules. Keep to your module's files
when working in parallel with other agents.

## Workflow
- `npm test` must pass before committing. `npm run check` mimics the site's upload check.
- Every bot version that gets uploaded gets an entry in `CHANGELOG.md` with measured evidence.
- The one-line changelog typed into the meow.tel upload form is cut at ~200 characters: keep it under 180.
- Experiments (what was tried, result, kept or not) go in `docs/EXPERIMENTS.md`.
