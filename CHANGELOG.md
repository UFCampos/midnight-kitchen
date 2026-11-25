# Changelog (uploaded versions)

Each entry: version, date, one-line changelog sent to the site, local evidence, live result.

## v2 (2026-11-25)

**Sent to the site:** v2: mouse goes for cheese by expected value vs hiding tax, hides max 15 turns, drops cheese near a seen cat; cat cuts off carriers. Tuned on real replays.

**What changed** (driven by the v1 replays, see `docs/REPLAY_ANALYSIS.md`):
- Mouse: danger is probabilistic (sampled cat hypotheses, not the worst tile). It leaves the hole when P(catch) is worth the cheese plus the hiding tax already paid, and never waits more than 15 turns in a row.
- Mouse: drops the cheese when a seen cat is 3 steps or less away, or on a heavy turn with the cat in sight.
- Cat: after a `pickup` event, cuts off the carrier on the shortest way to its nearest hole.
- Simulator calibrated to the real replays (stamina, sprint cost, cheese count, `kitchen` house).

**Local evidence** (calibrated sim, 200 houses, points per house v2 − opponent, seeds 1 / 2):

| Opponent | v2 | v1 |
|---|---|---|
| v1 | +4.1 / +6.5 | — |
| camper (Timothy-style cat) | +26.1 / +24.5 | +8.4 / +7.3 |
| juker (Agustin-style mouse) | +16.7 / +17.3 | +14.1 / +14.3 |
| greedy | +27.6 / +27.0 | +23.7 / +23.9 |

Known weakness: the cat still can't catch a mouse that sidesteps it (juker).

**Live result** (19 house pairs, `replays/live/`, details in `docs/REPLAY_ANALYSIS.md` "Live round 2"): won 5 pairs.
- **Mouse:** 16.1-15.8 per game (v1: 9.3-20.0). It delivers 5.4 per game and hides 160 turns, against 285 for v1.
- **Cat:** 11.9-22.4 per game, still the weak side.
- **Problems found:** a 0-25 loss to a camping cat (Imanol-Meowtel), because the 15-turn cap tunnels instead of going out; and one out-of-time game on a mansion.

## v1 (2026-11-25)

**Sent to the site:** v1: BFS pathing, cat pounce/intercept + belief map + scent tracking, mouse slack-based safe routing with drop/tunnel logic; +10.9 pts/match vs greedy baseline over 200 sim houses.

**Local evidence** (uncalibrated sim): vs greedy 134W / 11D / 55L over 200 houses, +10.89 ± 2.90 points per house.

**Live result** (replays in `replays/`):

| House | Opponent | We play | Score (us-them) |
|---|---|---|---|
| cottage | Timothy | mouse | 0-24 |
| cottage | Timothy | cat | 8-36 |
| kitchen | Agustin-Meowtel (top Elo) | mouse | 15-14 |
| kitchen | Agustin-Meowtel (top Elo) | cat | 3-21 |

The mouse never left its hole against a cat that stood still, and the cat never caught a mouse that sidestepped it. The sim's stamina and cheese numbers were far from the real ones.
