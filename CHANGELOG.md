# Changelog (uploaded versions)

Each entry: version, date, one-line changelog sent to the site, local evidence, live result.

## v14 (2026-12-03)

**Sent to the site:** v14: the mouse no longer dodges for hundreds of turns beside a cat that holds the way to its hole: after 15 turns it hides in another one. Cat as v13.

A targeted fix (`automation/CYCLE.md`, gate 2 "Targeted-fix exception"). Details: `docs/EXPERIMENTS.md` section "v14".

**Local evidence** (v14 vs v13): door guard replay of the 13 live stand-off legs (`scripts/loop-replay.js --cat doorguard`, 16 seeds): +4.92 ±1.30; LordPock, Imanol-Meowtel and YunkBlaxx, 0-0 for v13 there as live, +16.50 / +7.00 / +16.13. Neutral elsewhere: paired real-house eval, now deterministic (fixed clock, no wall-clock limit), on the 168 v13 matches, 3 seeds, default models: whole matches +0.01 ±0.01 (mouse legs +0.01 ±0.01, cat legs +0.00 ±0.00); arena vs v13 (100 houses) seeds 4141 +0.12, 5252 −0.07, 6363 −0.12 (`--strict`), 0 errors; cycle gate check seed 7979 +0.18 ±0.42.

**Live result:** pending.

## v13 (2026-12-03)

**Sent to the site:** v13: the mouse remembers where it last saw a cat it can no longer hear, so it stops tunnelling back to a door a guarding cat watches. Cat as v12.

Details: `docs/EXPERIMENTS.md` section "v13". The simulator's bell range was recalibrated to the live logs in the same change (heard up to 9-15 tiles, was 20-30).

**Local evidence** (v13 vs v12, recalibrated sim): paired real-house eval on the 113 v12 matches, 3 seeds, default models: whole matches +0.84 ±0.57 (mouse legs +0.80 ±0.57; with our v12 cat as the model +1.74 ±0.66). Guard-cat replay of the 20 live loop legs (`scripts/loop-replay.js --cat guard`, 16 seeds): +2.92 ±0.92; benser22 −5.25 → +7.50, Mikecostello407 −7.31 → +8.38. Arena vs v12 (100 houses): seeds 1313 +1.29, 2424 +1.12, 3535 +1.25 (`--strict`, run alone), 0 errors and 0 timeouts. On the old sim (bell heard up to 20-30) the change is neutral (arena −0.31 / +0.32, paired −0.02 ±0.08): it only acts while the cat cannot be heard. Our calls: mouse act avg 1.19 ms, max 5.3 ms (41x31 mansion).

**Live result** (site version 14, `automation/reports/v13.txt`): 113 matches, 70W/7D/36L, 27.4-18.0 points a match, Elo 1593 → 1576 (−17), rank #20 of 83. Cat 13.6-12.1 per leg, mouse 13.8-6.0. The second round went 6W/2D/19L against most of the top of the ladder.

## v12 (2026-12-02)

**Sent to the site:** v12: the mouse remembers a hole it left because a cat sat still by its door, so it no longer tunnels straight back into it. Cat as v11.

A targeted fix (`automation/CYCLE.md`, gate 2 "Targeted-fix exception"). Details: `docs/EXPERIMENTS.md` section "v12".

**Local evidence** (v12 vs v11): parked-cat loop replay (`scripts/loop-replay.js`: the 3 live tunnel loops the model reproduces, MorningstarDev, BSantiagoBurke, lucianoagomez; 48 games): +6.50 ±3.34. Paired real-house eval, 3 seeds: whole matches +0.04 ±0.14 on the 159 newest v11 matches (cat legs same code); all 458 v11 mouse legs +0.01 ±0.06 (default cats), +0.03 ±0.05 (v11 cat). Arena vs v11 (100 houses, each run alone): seed 7676 −0.02 ±0.04, 99 draws, with and without --strict; seed 8383 (--strict, leg replays) 100 draws; no errors or timeouts. Our calls: mean 0.36 / 1.14 ms (cat / mouse), max 14.6 ms.

**Live result** (site version 13, `automation/reports/v12.txt`): 80 matches, 59W/7D/14L, 31.6-16.3 points a match, Elo 1678 → 1653 (−25), rank #13 of 82. Cat 15.6-11.1 per leg, mouse 16.1-5.2.

## v11 (2026-12-01)

**Sent to the site:** v11: the mouse keeps its patience when it steps out and straight back in, so a cat sitting near its door can no longer keep it hiding all game. Cat as v10.

Details: `docs/EXPERIMENTS.md` section "v11".

**Local evidence** (v11 vs v10): paired real-house eval on the 144 live v10 legs (72 houses), 3 seeds, default models: mouse legs +0.47 ±0.41, whole matches +0.39 ±0.43 (cat legs same code); mouse legs vs our v10 cat −0.22 ±0.74, vs `apaggi-like` +0.80 ±0.88. cubo1991 camping replay (cat parked on its live tile, 12 seeds): +11.58 ±3.71. Arena vs v10 (100 houses, each run alone): seeds 3131 +0.27, 5353 −0.04, 8484 +1.31, no errors.

**Live result** (site version 12, `automation/reports/v11.txt`): 404 matches, 208W/14D/182L, 22.7-19.7 points a match, Elo 1521 → 1567 (+46) over the run, 1541 on the ranking when the report was posted, rank #23 of 80. Cat 9.1-13.3 per leg, mouse 11.6-7.0.

## v10 (2026-12-01)

**Sent to the site:** v10: after a cat chases the mouse off a door, it waits a turn longer before stepping back out, so a cat pacing near the door no longer keeps it hiding. Cat as v9.

A targeted fix (`automation/CYCLE.md`, gate 2 "Targeted-fix exception"). Details: `docs/EXPERIMENTS.md` section "v10".

**Local evidence** (v10 vs v9): paired real-house eval on the 376 live v9 legs (188 houses), 3 seeds, with `apaggi-like` cats (it reproduces BSantiagoBurke, live 0-10 with 162 hidden turns): mouse legs +0.60 ±0.46, whole matches +0.59 ±0.47, BSantiagoBurke −10.0 → +1.0; with the default cats −0.17 ±0.15, with the v9 cat −0.04 ±0.09. Arena vs v9 (seed 6060, run alone): +0.04 ±0.06, 2W/98D/0L, no errors.

**Live result** (site version 11, `automation/reports/v10.txt`): 84 matches, 58W/1D/25L, 30.1-18.8 points a match, Elo 1617 → 1568 (−49), rank #20 of 80. Cat 14.1-13.3 per leg, mouse 14.8-5.6.

## v9 (2026-12-01)

**Sent to the site:** v9: the mouse escapes a cat parked by its door through another hole, and with the cat in sight skips cheese it could not carry home. Cat as v8.

Details: `docs/EXPERIMENTS.md` section "v9".

**Local evidence** (v9 vs v8): paired real-house eval on the 150 live v8 legs (75 houses), 3 seeds: mouse legs +2.43 ±1.15 (default cat models) and +2.85 ±1.02 (v8 as the cat model), cat legs ±0.1 (same code), whole matches +2.37 ±1.16 / +2.89 ±1.03. Camping replays of the two worst mouse legs: −25.0 → +3.0 and −3.0 → +9.8. Arena vs v8 (100 houses, each run alone): seeds 9191 +3.11, 8282 +3.51, 7171 +1.83, no errors.

**Live result** (site version 10, `automation/reports/v9.txt`): 106 matches, 74W/2D/30L, 25.5-17.6 points a match, Elo 1454 → 1626 (+172). Cat 14.2-12.3 per leg, mouse 11.3-5.3.

## v8 (2026-12-01)

**Sent to the site:** v8: the cat drops hopeless carrier chases and stale trails (hunts 6 turns after news, not 12) to stay on its guard tile for the next pickup. Mouse as v7.

Details: `docs/EXPERIMENTS.md` section "v8".

**Local evidence** (v8 vs v7): paired real-house eval on the 442 live v7 legs (221 houses), 3 seeds: cat legs +7.23 ±0.91 with `agustin-like` mice and +4.79 ±0.84 with our v7 mouse as the model of the best mice; mouse legs ±0.1 (same code); whole matches +7.24 ±0.92 / +4.67 ±0.85. Arena vs v7 (100 houses, each run alone): seeds 5150 +4.63, 6262 +6.86, 7373 +5.56, no errors.

**Live result** (site version 9, `automation/reports/v8.txt`): 79 matches, 51W/2D/26L, 29.8-19.8 points a match, Elo 1400 → 1432 (+32). Cat 15.9-13.7 per leg, mouse 14.3-6.5.

## v7 (2026-12-01)

**Sent to the site:** v7: the mouse dodges the cat's exact reach, never drops cheese next to it, and waits on the hole's door (no hiding tax) while the cat is far. Cat as v6.

Details: `docs/EXPERIMENTS.md` section "v7".

**Local evidence** (v7 vs v6): paired real-house eval on the 74 v6 houses, 3 seeds: mouse legs +9.87 ±1.71, cat legs +0.00 (same code), whole matches +9.87 ±1.71; on all 513 live mouse legs (2 seeds): +10.05 ±0.76. Arena vs v6 (100 houses, each run alone): seeds 4711 +6.56, 1999 +7.72, 8080 +5.34, 0 errors/timeouts.

**Live result** (site version 8, `automation/reports/v7.txt`): 91 matches, 51W/2D/38L, 30.5-24.6 points a match, Elo 1211 → 1287 (+76). Cat 16.2-17.8 per leg, mouse 14.3-6.8.

## v6 (2026-11-30)

**Sent to the site:** v6: the cat sprints to cut off carriers and waits where it can reach the most cheese-to-hole routes, instead of standing on one cheese. Mouse as v5.

Details: `docs/EXPERIMENTS.md` section "v6".

**Local evidence** (v6 vs v5): paired real-house eval on all 610 live legs (305 houses), 3 seeds: cat legs +6.23 ±0.87, mouse legs −0.01 ±0.11 (same code), whole matches +6.22 ±0.87; on the 142 v5 houses (never-caught dodgers played by `cubo-like`): whole matches +6.81 ±1.29. Arena vs v5 (100 houses, each run alone): seeds 24601 +4.23, 31337 +4.48, 2718 +2.73, 0 errors/timeouts.

**Live result** (site version 7, `automation/reports/v6.txt`): 74 matches, 38W/0D/36L, 28.7-27.8 points a match, Elo 1043 → 1171 (+128). Cat 15.8-14.6 per leg, mouse 12.9-13.2.

## v5 (2026-11-30)

**Sent to the site:** v5: the cat plans intercepts knowing carriers are slow (0.64 tiles/turn, measured live) and sprints after them from 5 steps. Mouse as v4.

Uploaded by hand from the site (API submit returned 403). Details: PR #7, `docs/EXPERIMENTS.md` section "v5".

**Local evidence** (v5 vs v4): paired real-house eval on 322 live legs, 3 seeds: cat legs +2.68 ±0.97, mouse legs −0.04 ±0.25 (same code); cat vs `escaper-like` +1.27 ±1.01. Arena: 11/11 seeds positive, mean ≈ +1.45 per house, 0 errors/timeouts.

**Live result** (site version 6, `automation/reports/v5.txt`): 72 matches, 26W/1D/45L, 29.7-34.2 points a match, Elo 1095 → 1044. Cat 14.5-19.0 per leg, mouse 15.1-15.2. Eight mice that dodge the cat's reach were never caught (−19.25 per cat leg).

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

**Live result:** _pending._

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
