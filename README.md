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
```

No dependencies, Node >= 20.

## Use of AI
Built with Claude Code (Claude Opus 5.5). The design decisions, experiments and every submitted line
were reviewed and understood by me; see `docs/EXPERIMENTS.md` for what was tried and why.
