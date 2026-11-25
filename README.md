# Midnight Kitchen bot

My entry for [Meowtel's Midnight Kitchen](https://meow.tel) challenge: one JavaScript bot that plays
both the cat and the mouse in a hidden-information chase game.

- `src/bot.js` is the file that gets uploaded.
- `sim/` is a local simulator, so new versions are measured offline instead of spending Elo on the live ladder.
- `docs/` has the rules, strategy notes, simulator assumptions and the experiment log.
- `CHANGELOG.md` lists every uploaded version and the evidence behind it.

## Usage

```sh
npm test                 # unit tests
npm run check            # mimics the site's upload check
npm run arena -- --a src/bot.js --b sim/bots/greedy.js --houses 200
npm run web              # web simulator at http://localhost:8080/web/
```

No dependencies, Node >= 20.19 (the CommonJS scripts `require()` the simulator's ES modules).

## Web simulator

`npm run web` starts a tiny local server (zero dependencies). The page runs the **same rules engine**
as the CLI (`sim/*.mjs`, imported directly, no build step), so a seed gives the same houses and games.

![Match viewer](docs/img/web-viewer.png)

- **Match**: pick a cat and a mouse, a house kind and a seed, and press Play. Step through the game
  turn by turn, seen by God, by the cat (fog of war, what it smells) or by the mouse (what it sees, the
  bell). Each bot's `debug` text, `debugTiles`, console output and errors appear next to the turn.
  Timeline markers and the event list jump to catches, deliveries, pickups, drops and hiding tax.
- **Arena**: bot A vs bot B over N houses, both legs, with the CLI arena's numbers (W/D/L, mean diff
  ± 95% CI, catches, deliveries, hiding tax, ms/turn, errors, per house kind). Click a house to watch it.
- **Bots**: the site's starter bot and the reference bots (`sim/bots/`) are built in. Load your own
  `.js` with the upload button or by dropping it on the page. Each bot runs in its own Web Worker with a
  seeded `Math.random`, the 50 ms / 5 s limits and a watchdog for infinite loops.
- **Replays**: export a match as JSON and open it again later, or open a turn log (`.jsonl`)
  downloaded from meow.tel to replay a real game in the same viewer.
- **Temporary session**: nothing is stored or uploaded. Loaded files are gone when you reload.
- **Links**: `?cat=greedy&mouse=random&seed=3&kind=pantry&legs=2&turn=120&view=cat` plays that match on load.
- Keys: <kbd>Space</kbd> play/pause, <kbd>←</kbd>/<kbd>→</kbd> step (<kbd>Shift</kbd> ×10),
  <kbd>[</kbd>/<kbd>]</kbd> events, <kbd>V</kbd> point of view.

![Arena](docs/img/web-arena.png)

The hidden numbers (vision, scent, bell, stamina...) are the simulator's guesses until calibrated with
real replays; see `docs/SIM_ASSUMPTIONS.md`.

## Use of AI
Built with Claude Code (Claude Opus 5.5). The design decisions, experiments and every submitted line
were reviewed and understood by me; see `docs/EXPERIMENTS.md` for what was tried and why.
