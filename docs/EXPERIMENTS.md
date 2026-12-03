# Experiment log

| Date | Idea | Measured (sim) | Kept? |
|------|------|----------------|-------|
| 2026-11-25 | **Baseline v1** (frozen as `sim/bots/v1.js`). Arena, 200 houses, A = v1. | vs greedy: s1 +10.87 ±2.91 (134W/11D/55L), s2 +10.95 ±2.61. Mirror v1–v1: +0.00 / −0.12 (sanity). Mouse pays 11.8–12.4 hiding tax/leg, delivers 5.0–5.5/leg; cat 0.6–0.7 catches/leg in mirror. Diagnosis over 30 mirror houses: mouse spends ~22% of turns waiting in holes and ~17% retreating, mostly when the cat is only *heard* at mid range, yet 39 of 46 catches happened with the cat *seen*. | — |
| 2026-11-25 | **E1 Mouse: probabilistic danger.** Instead of the worst tile of the cat-position set, sample ≤12 spread-out hypothesis tiles; route cost uses the *average* slack penalty, and a route is "safe" if ≤25% of hypotheses can beat us on it. A seen cat stays a single hypothesis (v1 behaviour). | vs v1: s1 **+3.56 ±2.31** (82W/57D/61L), s2 **+4.05 ±2.37**. vs greedy: s1 +12.01 ±2.77, s2 +13.13 ±2.66 (v1: +10.87/+10.95). Deliveries/leg 5.5→6.8 in mirror, tax/leg 11.8→10.4, catches suffered unchanged (0.74). Mansion mouse act avg 1.5 ms, max 10.5 ms. | ✅ kept |
| 2026-11-25 | **C1 Cat: cut off the carrier.** On a `pickup` event (or a seen carrying mouse) the cat walks the mouse's shortest way to the nearest hole and goes to the first tile it can reach before the slow carrier (guessed 0.65 tiles/turn); too late → waits at the entrance. | vs v1: s1 +3.52 ±2.27, s2 +3.44 ±2.46 (E1 alone: +3.56/+4.05). vs greedy: s1 +13.57 ±2.80, s2 +13.91 ±2.65 (E1: +12.01/+13.13). Catches/leg rise in all 4 runs (mirror 0.74→0.82, 0.59→0.91; greedy 1.82→2.01, 1.58→1.67), but the score diff is inside the CI. | ⏸ inconclusive: re-measure on the calibrated sim |

### Calibrated simulator (2026-11-25, after `docs/REPLAY_ANALYSIS.md`)
Sim recalibrated to the real replays (stamina 20-32, sprint cost max/5, regen 1, 5-6 cheeses,
`kitchen` houses) and two opponents modelled on real bots: `camper` (Timothy's cat + greedy mouse)
and `juker` (Agustin's mouse + greedy cat). The rows above were measured on the old guessed sim.
Matrix from here on: candidate (A) vs `v1`, `greedy`, `camper`, `juker`; 200 houses each; seeds 1 and 2;
diff = A − B match points per house, ± 95% CI. "cat" = our cat's catches/leg and the tax its
opponent paid; "mouse" = our deliveries/leg and catches suffered/leg.

| Date | Idea | vs v1 (s1 / s2) | vs greedy | vs camper | vs juker | Notes | Kept? |
|------|------|-----------------|-----------|-----------|----------|-------|-------|
| 2026-11-25 | **Baseline v1** | +0.00 / −0.10 | +23.66 ±2.59 / +23.91 ±2.36 | +8.44 ±2.56 / +7.28 ±2.55 | +14.11 ±2.18 / +14.31 ±2.18 | Reproduces both real failures: vs camper our mouse delivers 4.0–4.5/leg yet is caught 0.01/leg (pure fear, 10–11 tax/leg); vs juker our cat catches 0.93–1.00/leg and earns 1 tax/leg. | — |
| 2026-11-25 | **E1 + C1** (from above) | +2.98 ±2.22 / +5.19 ±2.43 | +26.43 ±2.79 / +24.07 ±2.47 | +18.67 ±3.01 / +18.02 ±2.56 | +15.47 ±2.34 / +14.32 ±2.29 | E1 is what moves camper (+10): deliveries 4.0→6.4–6.8. Our mouse is caught more (1.5→2.2–2.6/leg) but delivers more. Cat catches unchanged vs greedy (1.89–1.97 vs 1.94–2.04); C1 is isolated in the next row. | E1 ✅ |
| 2026-11-25 | **E1 alone** (to isolate C1 on the calibrated sim) | +1.94 ±2.28 / +3.85 ±2.28 | +24.54 ±2.80 / +22.80 ±2.47 | +16.78 ±3.11 / +16.61 ±2.58 | +15.04 ±2.35 / +13.13 ±2.22 | C1 = (E1 + C1) − E1: +1.0 / +1.3 vs v1, +1.9 / +1.3 greedy, +1.9 / +1.4 camper, +0.4 / +1.2 juker. Each inside its CI, but 8 of 8 positive on the same houses (sign test p ≈ 0.004). Catches vs v1 1.22→1.39 / 1.27→1.47, vs juker 0.93–1.02→1.05–1.09; vs greedy and camper the gain is tax (+0.5–0.8/leg). | C1 ✅ kept |
| 2026-11-25 | **M1 Mouse: expected value + hiding cap** (fix 3a). Leave when P(catch) ≤ (cheese + T)/(cheese + catch + T), with P = share of cat hypotheses that beat us and T = tax already paid this wait (guess: we would wait as long again). After 15 turns waiting in a row: go if any hypothesis lets us through, else tunnel to the cheapest other hole. | +4.36 ±2.45 / +7.55 ±2.41 | +26.71 ±2.82 / +25.47 ±2.42 | **+26.05 ±3.03 / +24.54 ±2.74** | +15.63 ±2.45 / +15.81 ±2.40 | vs E1+C1: camper +7.4 / +6.5 (deliveries 6.4–6.8→8.0–8.5, tax 7.9–9.7→6.2–7.3), v1 +1.4 / +2.4, greedy and juker +0.2 to +1.5. Caught 2.2→2.8–3.0/leg: worth it. | ✅ kept |
| 2026-11-25 | **M2 Mouse: standing-still cat.** While the bell is heard every turn, keep the intersection of all bell rings (each from where we stood), assuming the cat has not moved; empty = it moved, restart. After 3 consistent turns, the cat hypotheses come from that intersection (triangulates a camper, e.g. after a tunnel). On top of M1. | +3.83 ±2.06 / +7.32 ±2.35 | +26.38 ±2.83 / +25.66 ±2.33 | +24.66 ±2.96 / +23.06 ±2.70 | +15.50 ±2.43 / +15.85 ±2.24 | vs M1: camper −1.4 / −1.5 (tax 7.3→5.8 but deliveries 8.5→7.5: a sharper belief also shows the cat is near more often), others ±0.5. No gain. | ❌ discarded |
| 2026-11-25 | **D1 Mouse: drop the cheese** (fix 3c). Carrying on an unsafe way home: drop if it makes the way safe (v1 rule), on any heavy turn, or with a seen cat ≤ 3 steps away. Stacked on M2. | +1.23 ±2.30 / +5.37 ±2.44 | +25.90 ±2.55 / +25.75 ±2.30 | +24.85 ±3.00 / +22.86 ±2.52 | +14.86 ±2.17 / +15.94 ±2.19 | vs M2 (its base): v1 −2.6 / −2.0, others ±0.6. Catches suffered halve (2.8–2.9→1.1–1.2/leg vs greedy/juker) but deliveries fall 11.4→9.2: it drops too often. Suspect the heavy-turn rule, which also fires against a cat that is only heard. | ❌ → D1b |
| 2026-11-25 | **C2 Cat: minimax pounce** (fix 3b). Close up (≤3 steps) rate each cat move by the mouse's *best* reply: a sure catch first, else the move leaving the mouse the fewest uncaught replies next turn ("freedom", 0 = trapped); partial catches only as a tiebreak; sprint only for a sure catch. Stacked on D1. | +1.73 ±2.34 / +6.18 ±2.60 | +25.98 ±2.38 / +26.39 ±2.32 | +24.94 ±2.85 / +23.50 ±2.56 | +13.85 ±2.20 / +14.85 ±2.17 | vs D1: our catches collapse (greedy 1.89→0.93, juker 1.07→0.52/leg; juker score −1.0 / −1.1). Partial pounces are what catch a careless mouse, or a carrier pinned by a heavy turn; the model assumed the mouse can always move. | ❌ → C2b |
| 2026-11-25 | **D1b Mouse: drop only with the cat in sight.** Like D1, but the heavy-turn and "cat ≤ 3 steps" triggers need a *seen* cat (the real failures were both with the cat seen 2–3 tiles away). On M1 (M2 removed), cat as M1. | +4.11 ±2.43 / +6.53 ±2.59 | +27.64 ±2.61 / +26.99 ±2.35 | +26.09 ±3.00 / +24.52 ±2.66 | +16.68 ±2.13 / +17.30 ±2.23 | vs M1: greedy +0.9 / +1.5, juker +1.1 / +1.5, camper 0.0 / 0.0, v1 −0.3 / −1.0 (inside CI). Caught vs greedy/juker 2.9–3.0→0.9–1.05/leg, deliveries 11.5→9.5–9.7. Net positive on 6 of 8, fixes the observed failure. | ✅ kept |
| 2026-11-25 | **C2b Cat: catches first, then minimax.** Sure catch > most replies caught > least mouse freedom; sprints only for a sure catch or at a carrier; cornering move when nothing catches and the mouse is ≤ 3 steps away. On D1b. | +4.09 ±2.39 / +6.79 ±2.64 | +28.41 ±2.45 / +27.21 ±2.39 | +26.80 ±2.87 / +24.71 ±2.61 | +15.44 ±2.05 / +16.17 ±2.21 | vs D1b: catches still fall (greedy 1.89–1.97→0.92–1.01, juker 1.05–1.09→0.35–0.42), juker −1.2 / −1.1; the greedy/camper gain (+0.2 to +0.8) is extra tax, not catches. What is left of the change is the sprint ban: with real stamina (20–32, regen 1/turn, cost ≈ 5) stamina is not scarce, and partial sprints are what catch a careless mouse. | ❌ → C2c |
| 2026-11-25 | **C2c Cat: v1 pounce + cornering.** v1's pounce untouched (most replies caught, partial sprints allowed); "freedom" only as a late tiebreak, and a cornering move when nothing catches and the mouse is ≤ 3 steps away. On D1b. | +4.06 ±2.38 / +6.92 ±2.63 | +27.70 ±2.62 / +26.59 ±2.36 | +26.16 ±2.99 / +24.50 ±2.69 | +16.42 ±2.11 / +16.70 ±2.28 | vs D1b: −0.6 to +0.4 everywhere; juker −0.3 / −0.6 (catches 1.05–1.09→0.93–0.98). One-move minimax cornering adds nothing measurable. | ❌ discarded |
| 2026-11-25 | **v2 = E1 + C1 + M1 + D1b** (the D1b row) | +4.11 ±2.43 / +6.53 ±2.59 | +27.64 ±2.61 / +26.99 ±2.35 | +26.09 ±3.00 / +24.52 ±2.66 | +16.68 ±2.13 / +17.30 ±2.23 | vs v1's own baseline: greedy +4.0 / +3.1, **camper +17.7 / +17.2**, juker +2.6 / +3.0. `npm run check`: mansion mouse act avg 1.55 ms, max 10.8 ms. | ✅ v2 |

**Takeaways.** The two mouse fixes from the replays are the big wins (E1 and M1 together take camper
from +8 to +26: the mouse stops paying tax to a cat that never comes). The drop rule only helps
when it is tied to a cat we *see*. The cat side is still the weak spot: none of the three
minimax / cornering variants caught a juking mouse more often than v1's "catch the most replies"
pounce, and the strict "sprint only when sure" rule cost half of our catches against careless
mice. Open ideas for the cat: herding over more than one move (cut the mouse off from holes and
cheese, not just its next step), modelling heavy turns of a carrier in the minimax, and guarding
hole entrances against a juker instead of chasing it.

## v3 (2026-11-25, after "Live round 2" in `docs/REPLAY_ANALYSIS.md`)
v2 frozen as `sim/bots/v2.js`.

### Timeout (live: our mouse ran out of its 5 s on a mansion vs veraguillen)
Replay: 29x19 mansion, the rival cat crashed every turn and stood still, and our mouse heard it from
21.8 tiles away (the sim's bell range was 6–11). A cat that is always heard makes the mouse build 12
hypotheses every turn. Reproduction (`idle` cat, 10 mansions, forced `bellRange`, total mouse ms per game,
this machine):

| | normal bell | bell 22 | bell 30 | bell 30, budget 1000 ms (a server ~5x slower) |
|---|---|---|---|---|
| v2 | mean 766, max 1515 | mean 1858, max 2492 | mean 2395, max 2976 | **out of time 10/10** |
| T1 | mean 400, max 689 | — | mean 1086, max 1368 | — |
| T1 + T2 | — | — | mean 1075, max 1345 | mean 800, max 894, out of time 0/10 |

| Date | Idea | Measured | Kept? |
|------|------|----------|-------|
| 2026-11-25 | **T1 Hot loop.** Profile: 82% of the time in `buildMouseView` (closures called hypotheses × tiles × 2 per turn). Each hypothesis's cat-time map is now computed once per turn into an array. Same decisions. | Mirror vs frozen v2: 40/40 draws (identical play). Mouse ms/game ÷2 (see table). `npm run check` mansion mouse avg 1.55→1.21 ms, max 10.8→5.3 ms. | ✅ kept |
| 2026-11-25 | **T2 Game budget guard.** `createBot` adds up the ms of every `act`; past 70% of `rules.gameTimeMs` (3.5 s) the mouse uses a single worst-case hypothesis (one BFS from the whole cat set, like v1) and says `[cheap mode]` in its debug. | Budget 1000 ms, bell 30: v2 runs out of time in 10/10 houses, T1+T2 in 0/10 (max 894 ms). Unit test: cheap mode still flees an adjacent cat. | ✅ kept |

### Sim calibrated to live round 2
Bell heard across the whole house (20-30), stamina 22-40, one house size per kind, 3-6 cheeses; `camper`
never leaves its post and turns N/E/S/W; new `timid` mouse. Matrix from here on: candidate (A) vs `v2`,
`greedy`, `camper`, `juker`, `timid`; 200 houses; seeds 1 / 2; diff = A − B points per house ± 95% CI.
"cat a-b" = points our cat scored (catches × 3 + tax) vs the deliveries it allowed (× 3), per leg;
"mouse a-b" likewise for our mouse.

| Opponent | diff s1 | diff s2 | cat s1 / s2 | mouse s1 / s2 |
|---|---|---|---|---|
| **Baseline: v2 + T1 + T2** (plays like v2) | | | | |
| v2 | −0.30 ±0.75 | +0.30 ±0.55 | 18.6-25.3 / 18.9-23.1 | 24.9-18.5 / 23.4-18.9 |
| greedy | +17.07 ±2.48 | +17.84 ±2.54 | 19.6-11.6 / 18.8-9.8 | 21.5-12.5 / 20.4-11.5 |
| camper | +12.46 ±2.67 | +13.25 ±2.98 | 19.6-11.6 / 18.9-9.9 | 17.7-13.3 / 17.6-13.3 |
| juker | +6.88 ±2.35 | +7.57 ±2.58 | 4.2-6.3 / 4.9-5.9 | 21.6-12.6 / 19.9-11.4 |
| timid | +33.09 ±2.43 | +32.59 ±2.25 | 25.1-1.0 / 25.3-1.3 | 21.6-12.6 / 20.1-11.4 |

The baseline mirrors live: against `v2` itself our cat loses its leg (18.6-25.3: v2's mouse delivers 8.4
per leg), against `camper` our mouse delivers 5.9 and is never caught but pays 13.3 tax per leg.

Cat net per leg below = (our cat's points) − (points it allowed), s1 / s2. Baseline: vs v2 −6.7 / −4.2,
greedy +8.0 / +9.0, juker −2.1 / −1.0, timid +24.1 / +24.0. (The `camper` row's cat half is greedy's mouse.)

| Date | Idea | diff vs v2 | greedy | camper | juker | timid | Cat net (v2 / greedy / juker) | Kept? |
|------|------|------------|--------|--------|-------|-------|-------------------------------|-------|
| 2026-11-26 | **C3a Camping cat.** Post = tile closest to the farthest hole entrance (Timothy's rule, fixed for the game). At the post turn `look` N/E/S/W; leave only for a seen mouse ≤ 3 steps away (v2 pounce/intercept), then come back. | +2.23 ±2.96 / +0.01 ±2.97 | −5.46 ±3.50 / −7.79 ±3.21 | −9.90 / −11.97 | −4.59 / −5.71 | +33.16 / +32.52 | −4.4 / −14.5 / −13.6 (s1) | ❌ |
| 2026-11-26 | **C3b Camping cat + C1.** As C3a, but also leaves the post to cut off a carrier (pickup event or a seen carrying mouse). | +1.68 ±2.68 / +0.53 ±2.58 | +6.55 ±2.73 / +4.42 ±2.49 | +2.08 / +0.14 | +3.94 / +4.51 | +33.28 / +32.58 | −4.9 / −2.5 / −5.2 (s1) | ❌ |

| 2026-11-26 | **C3c Hunt, camp only without news.** v2 behaviour (pounce, C1, scent, belief hunt) while information is fresh; when v2 would stand on the likeliest cheese, hold the camp post and turn `look` instead. | −1.25 ±1.84 / −2.15 ±2.02 | +13.55 ±2.45 / +12.62 ±2.31 | +9.08 / +8.61 | +6.39 / +6.49 | +33.21 / +32.58 | −7.9 / +4.6 / −2.6 (s1) | ❌ |

Camping only pays against timid mice, and against `timid` the v2 hunter already collects the full 25 tax.
Against bold mice it gives cheese away: greedy's mouse goes from 3.9 to 6.8 deliveries per leg with C3a,
and C3b still loses 10.5 / 13.4 per house to greedy and 3 to juker. Against v2's own mouse it is a wash
(+1.7 / +0.5). C3c (camp only when there is no news) is worse than v2 everywhere (−1 to −5): standing on the
cheese the mouse most likely wants beats a central post. The live campers win because live mice are timid,
not because camping beats a bold mouse. **The cat stays v2's; the live cat deficit is still open.**

Mouse experiments (cat = v2's). Mouse leg "a-b" = our deliveries × 3 vs the cat's catches × 3 + tax.

| Date | Idea | diff vs v2 | greedy | camper | juker | timid | Mouse leg vs camper | Kept? |
|------|------|------------|--------|--------|-------|-------|---------------------|-------|
| 2026-11-26 | **M3a Fed up = go, never tunnel, and stay committed.** At the 15-turn cap the mouse leaves for the cheapest cheese whatever the risk (tunnelling counts as hidden too). Once out because of the cap it keeps going for cheese until it picks one up or *sees* the cat; before, the first step out re-checked the risk and walked back in (live: 145 turns of "cheese unsafe, hiding" vs veraguillen). | **+2.39 ±1.26 / +4.24 ±1.44** | +21.46 ±2.23 / +21.72 ±2.38 | **+22.47 ±2.42 / +22.00 ±2.59** | +11.46 ±2.14 / +11.80 ±2.28 | +37.58 / +36.72 | 21.3-6.8 / 20.6-7.5 (base 17.7-13.3) | ✅ kept |
| 2026-11-26 | **M2' Standing-still cat, again** (on M3a), now that `camper` never moves and turns 4 ways like Imanol's. Same as M2: intersect the bell rings while they stay consistent. | +3.31 ±2.33 / +4.42 ±2.20 | +22.07 / +21.45 | +18.55 ±2.00 / +19.05 ±2.37 | +11.90 / +11.52 | +38.16 / +36.38 | 16.2-5.7 / 15.8-5.6 | ❌ |

| 2026-11-26 | **D2 Drop cooldown.** Live: 31 drops vs joserodrim2. Trace: drop because the cat would beat us home, step off, pick the *same* cheese up again 2 turns later (it is the closest), drop again… until caught. After a drop, leave that cheese out of the fetch goals for 12 turns. On M3a. | +3.67 ±1.69 / +5.93 ±1.67 | +23.80 ±2.27 / +22.15 ±2.35 | +20.13 ±2.31 / +19.77 ±2.51 | +13.61 ±2.15 / +12.24 ±2.28 | +39.88 / +37.17 | 20.1-8.0 / 19.0-8.1 | ❌ → D2b |

| 2026-11-26 | **D2b Short drop cooldown.** As D2 but 5 turns (live, the mouse was back on the dropped cheese 2 turns later): enough to break the loop, short enough not to send the mouse away from a cheese next to its hole. On M3a. | +3.30 ±1.62 / +5.74 ±1.70 | +23.73 ±2.23 / +22.52 ±2.23 | +21.00 ±2.32 / +21.05 ±2.57 | +13.50 ±2.11 / +12.57 ±2.26 | +39.76 / +37.51 | 20.6-7.6 / 19.9-7.8 | ✅ kept |
| 2026-11-26 | **T3 Per-turn guard.** If an `act` used more than 40% of `rules.botTimeMs` (20 of 50 ms), think cheaply on the next turn as well (same cheap mode as T2). Only fires on a slow machine or a huge belief set; no measurable effect in the sim. | (final row) | | | | | | ✅ kept |

M3a vs baseline: v2 +2.7 / +3.9, greedy +4.4 / +3.9, camper +10.0 / +8.8, juker +4.6 / +4.2, timid +4.5 / +4.1.
M2' vs M3a: camper −3.9 / −3.0 (deliveries 7.1 → 5.4), everything else ±0.9. Knowing where a still cat is
makes the mouse more careful near it, not safer; less tax but fewer cheeses. Rejected again.
D2 vs M3a: v2 +1.3 / +1.7, greedy +2.3 / +0.4, juker +2.2 / +0.4, timid +2.3 / +0.5, but camper −2.3 / −2.2
(deliveries 7.1 → 6.7 / 6.9 → 6.3): against a camper the dropped cheese sits by the hole and 12 turns away from
it sends the mouse to farther cheese. Not a clear win on the opponent that matters most live.
D2b vs M3a: v2 +0.9 / +1.5, greedy +2.3 / +0.8, juker +2.0 / +0.8, timid +2.2 / +0.8, camper −1.5 / −1.0 (inside
its CI, and +0.9 / +1.3 better than D2). Positive on 8 of 10 runs, about +1.0 per house on average.

### v3 = v2 + T1 + T2 + T3 + M3a + D2b (cat unchanged)

| Opponent | v3 s1 | v3 s2 | baseline (v2) s1 / s2 | v3 cat leg | v3 mouse leg |
|---|---|---|---|---|---|
| v2 | **+3.28 ±1.62** (114W/15D/71L) | **+5.53 ±1.69** (124W/17D/59L) | −0.30 / +0.30 | 18.4-25.1 / 18.8-23.4 | 26.4-16.5 / 26.3-16.2 |
| greedy | +23.61 ±2.24 | +22.50 ±2.23 | +17.07 / +17.84 | 19.6-11.6 / 18.8-9.9 | 25.4-9.8 / 22.3-8.8 |
| camper | **+20.93 ±2.31** | **+21.09 ±2.57** | +12.46 / +13.25 | (greedy mouse) | 20.5-7.6 / 19.9-7.8 |
| juker | +13.59 ±2.14 | +12.56 ±2.26 | +6.88 / +7.57 | 4.2-6.3 / 4.7-5.7 | 25.5-9.8 / 22.4-8.8 |
| timid | +39.60 ±2.20 | +37.53 ±1.91 | +33.09 / +32.59 | 25.1-1.0 / 25.3-1.4 | 25.4-9.9 / 22.4-8.8 |

Time: tight budget (1000 ms per game, cat heard from anywhere, idle cat): v2 runs out of time in 9/10 mansions and
9/10 ranches, v3 in 0/10 (max 769 ms). `npm run check`: mansion 41x31 mouse act avg 1.25 ms, max 5.4 ms.

**Takeaways.** The mouse gains come from not hiding: against a camper the mouse leg goes from 17.7-13.3 to
20.5-7.6 per leg. The cat is still the weak side, as live: against v2's mouse it loses its leg 18.4-25.1. Three
camping variants were worse than v2's hunter in the sim, because camping only pays against timid mice and v2
already takes the full tax from those. Open: a cat that switches to camping only after it has seen the rival
mouse hide a lot (opponent modelling), and planning around a seen camper's cone (3c, not tried).


## v4 (2026-11-26): simulator fidelity first
Live, v3 did worse than the simulator predicted (25 v3 houses: 4W/19L; the sim said its mouse beat v2's).
This round measured the simulator against every live log first. Full write-up: `docs/SIM_FIDELITY.md`;
tools: `scripts/replay-stats.js`, `replay-check.js`, `live-vs-sim.js`, `ordering-check.js`. v3 frozen as
`sim/bots/v3.js`; which version played each live house: `replays/versions.json` (found by replay).

### Simulator fixes (114 live legs, 57 houses)
| # | Change | Evidence | Kept? |
|---|--------|----------|-------|
| F1 | Cat vision: front half-plane (forward >= 0) within Euclidean range + the 8 neighbours, instead of a 90-degree cone | our cat's live sightings vs prediction: cone missed 987, half-plane misses 0 (the 157 extra predictions are all mice on tables) | ✅ |
| F2 | Bell noise Gaussian, sd 2.5-3 (was uniform +-0.5-1.5) | first reading of each live game (unbiased): mean -0.07, sd 2.75, same at every distance | ✅ |
| F3 | Tunnel trips ceil(Manhattan x k), k 0.17-0.33 (was Euclidean) | consistent in 54/56 houses (Euclidean 8/56) | ✅ |
| F4 | Heavy 0.15-0.35, respawn 5-12, table spotting 0.25-0.45, near radius 1.5, one house size per kind | per-house fits (both legs of a house agree on heavy; respawn constant per house) | ✅ |
| F5 | Scent multiplicative x0.83-0.89 per turn, smell range 2 (was linear) | replaying our cat on live obs: decision agreement 78% (linear) -> 90%; its decay estimate tracks the live one within 0.006 | ✅ |
| — | Replay check of our bot on rebuilt live observations | 100% same decision where no per-turn noise applies (cat with the mouse in sight, mouse tunnelling); 88-94% overall; no field-shape or timing difference found | — |

### Opponent models (validated on the real houses with `live-vs-sim.js`)
| # | Model change | Result (live vs sim, same houses) | Kept? |
|---|--------------|-----------------------------------|-------|
| O1 | `agustin-like` / `timothy-like` cats: post closest to all cheese and entrances (median rank 0.02-0.04 among live posts), look sweep, chase, rush to pickup/drop events | cats close vs our mouse (APaggi 0-22.7 vs 0-26, Imanol 6.3-23.3 vs 7-27); first pro mouse hid 170-270 turns (live 51-109) | ✅ |
| O2 | Mouse: flee into a hole and tunnel to the hole farthest from the cat (Timothy's mouse) | hid more: 2,911 of 3,727 hidden turns in tunnels (28 trips/leg; live 5-16) | → O3 |
| O3 | Mouse: count the trip time before tunnelling for cheese | hidden 136-166, caught 1-3.6 (live 0-1) | ✅ |
| O4 | Mouse: flee to the hole it reaches first, else step away | caught 3.7-4.8: worse | → O5 |
| O5 | Mouse: carriers keep going home, cat counted at sprint speed, skip cheese near a seen cat | caught 3.1-5.0 | ✅ |
| O6 | Mouse: a carrier that sees the cat reroutes to the safest hole | no gain (caught 2.3-5.9); mouse model left here, **still too weak vs our cat** (our cat 20-25/leg in sim, 3-8 live) | ✅ (limit documented) |
| O7 | Cats: shadow a fleeing mouse, sprint onto the tile it moves to (22 of v3's 61 live catches; none in the old sim) | Bruno 14.5-27.3 (live 9-27), Imanol 11.7-25.8 (7-27) | ✅ |
| O8 | Door camping (`apaggi-like`): camp the door of the hole the mouse is known to be in | APaggi 0.0-25.3, hidden 388 (live 0-26, 395). Bruno as a door camper: far too easy (28.5-20.7): he hunts, stays `agustin-like` | ✅ apaggi only |

### Ordering check: does the sim rank v2 and v3 like the live games? (`ordering-check.js`)
Live: v2's mouse 17.0-15.3 per leg, v3's 13.8-18.0 (different houses and opponents; same opponent and
house kind: 2-2). Every live leg played by v2 or v3, replayed by both on the same house and start:

| Houses played live by | Legs | Live | Sim v2 | Sim v3 | Sim v3 - v2 (paired) |
|---|---|---|---|---|---|
| v2 | 18 | +1.7 ±4.6 | -7.2 ±6.4 | -5.6 ±5.5 | +1.7 ±2.8 |
| v3 | 24 | -4.2 ±6.7 | -5.2 ±6.3 | -2.7 ±5.0 | +2.5 ±3.9 |

**Not reproduced.** The sim reproduces v3 being caught more by the top cats (Agustin 5.1 vs 3.1 per leg,
Imanol 3.8 vs 2.4) but nets v3 slightly ahead (not significant); the live gap (-5.9) is unpaired and its
95% interval is about ±8. Checked and ruled out as the cause: v3's cheap mode (1.6% of its live turns,
none in the cottages where it lost worst); door campers (only APaggi does it, and that game was v1's).
Gains below are therefore backed by live evidence first and the sim second.

### Bot experiments (matrix: v3, v2, agustin-like, timothy-like, apaggi-like, greedy; 150 houses; seeds 1 / 2)
| Date | Idea | vs v3 | vs v2 | vs agustin-like | vs timothy-like | vs apaggi-like | vs greedy | Kept? |
|------|------|-------|-------|-----------------|-----------------|----------------|-----------|-------|
| 2026-11-26 | **Baseline v3** | −0.11 / −0.03 | +0.99 / +0.79 | −2.04 / −1.28 | +7.98 / +5.37 | +16.64 / +18.31 | +24.06 / +21.59 | — |
| 2026-11-26 | **V4-M1 Mouse: its model of the world matches the measured one.** Bell readings trusted to ±4.5 tiles (live noise sd 2.75; it used ±1.5, so the true cat was outside its ring on most readings), and a seen cat watches its whole front half-plane up to `rules.catVisionRange` (it assumed a 90-degree cone of 6 tiles). | +2.24 / +0.61 | +3.10 / +1.47 | −1.17 / −1.17 | +7.07 / +9.89 | — | +25.76 / +24.99 | ✅ (with M2) |
| 2026-11-26 | **V4-M2 Mouse: no pickup a seen cat can reach in 5 steps.** Live (Imanol, Bruno): pick up 1-3 tiles from a cat in sight, drop at once, pick up again... caught; v3's 5-turn drop cooldown did not stop it. On M1. | **+2.35 / +2.67** | **+3.51 / +3.02** | **+1.98 / +0.24** | +7.37 / +8.71 | **+19.27 / +21.25** | +24.85 / +25.15 | ✅ |
| 2026-11-26 | **V4-M3 Mouse: fed up and the cat camps our door: tunnel away** (v2 did, v3 stopped). On M1+M2. | +2.08 / +2.11 | +3.32 / +3.19 | +1.74 / +0.13 | +7.58 / +8.41 | +19.39 / +20.42 | +25.71 / +25.25 | ❌ neutral (−0.8..+0.9); no live v3 game shows the failure |
| 2026-11-26 | **V4-C1 Cat: a fleeing mouse keeps its direction** (that reply counts 3x when choosing a pounce, like the top cats' shadow-and-sprint). On v3. | −0.40 / −0.21 | +1.53 / +0.99 | −1.59 / −1.43 | +7.35 / +5.33 | — | +23.96 / +21.61 | ❌ neutral (±0.6) |

**v4 = v3 + V4-M1 + V4-M2** (cat unchanged). Against v3's baseline it wins 11 of 12 matrix runs (about
+2.3 per house). On the real houses against the player models (`live-vs-sim.js --bot`, our mouse legs,
4 seeds): Agustin 16.5-21.0 (v3: 12.8-24.7), Imanol 16.8-18.9 (17.3-25.0), Bruno 16.5-22.1 (18.0-24.4),
Timothy 9.8-15.7 (12.5-15.1), APaggi 2.3-17.3 (7.5-16.3). **Paired on all 57 live houses our mouse played**
(same house and start, both bots, models or `agustin-like` for the rest, 3 seeds): v3 −4.3 ±3.0 per leg
(live, all versions: −4.4 ±3.7), v4 −1.2 ±2.8, **v4 − v3 = +3.0 ±2.4**. `npm run check`: mansion mouse
act avg 1.26 ms, max 5.9 ms.

**Takeaways.** The simulator was wrong where it mattered most for the mouse: the cat sees twice the area
it assumed and the bell is three times noisier. Our mouse made the same two mistakes about the real game,
which a replay of its own live decisions exposed. The opponent models now reproduce the top cats on the
real houses within a few points, but not yet the top mice, and the sim still does not rank v2 above v3
as the (inconclusive) live numbers do. Open: a stronger mouse model (real mice keep our cat out of sight
using the bell), more models from the logs, and the v2/v3 gap.


## v5 (2026-11-30): the cat against the best real mice
Live v4 (200 matches, `automation/reports/v4.txt`): 96W/6D/98L, our cat 15.9-22.4 per leg, our mouse
18.2-13.6. The cat is the whole deficit. Data: our cat's 85 live legs in `replays/auto` (all v4).
New tool: `scripts/paired-eval.js` replays every live leg (both roles) with two bots on the same house and
start against the opponent's model, and is the "paired real-house evaluation" of the release gate.

### How the best mice beat our cat
- They are out 280-360 turns a leg, deliver 10-16, and **pick up with our cat a median 14 walking steps
  away** (12-20 for the best ones), carry to the nearest hole (95%), and move **0.64 tiles a turn** while
  carrying (1,809 live carries). They duck into a hole with our cat 3-7 steps away and tunnel 2-13 times.
- With our cat in sight they nearly always step away; the close dodgers (MorningstarDev, NDaniel, rromero96,
  MaxiMosquera) live at a median distance of 2, the distance keepers (RafaelSilva, Narquio, CJ-arg) at 4.
- Our v4 cat spent 20.7% of its turns cutting off carriers, 27.6% hunting the belief, 19.8% guarding one
  cheese (418 pickups happened meanwhile, elsewhere). Its catches are sprint pounces, live and in the sim.
- Its intercept plan assumed a mouse in sight walks 1 tile a turn even when carrying (live: 0.64), and it
  only sprinted after a mouse within 3 steps.

### Mouse models (validated on the 85 live cat legs)
| Model | Our cat's distance at pickup (p25/median/p75) | Caught | Delivered | Hidden | Tunnels | v4 cat leg, sim (live −6.48) |
|---|---|---|---|---|---|---|
| live | 10 / 14 / 20 | 3.56 | 7.47 | 86 | 7.7 | — |
| `escaper-like` (the v4-era model: tunnels away when the cat was near in the last 8 turns, or to save 4 steps) | 11 / 15 / 20 | 3.80 | 7.96 | 154 | 17.4 | −4.45 |
| `agustin-like` recalibrated (memory 3 turns, tunnel only to save 12 steps) | 10 / 15 / 20 | 4.74 | 8.07 | 99 | 9.8 | −4.76 |

The recalibrated model is within about 3 points of live for the strongest mice (Agustin −25.7 vs −29,
MorningstarDev −25.3 vs −22, Narquio −16.9 vs −15.3, NDaniel −10.6 vs −13.7, CJ-arg −11.0 vs −12.0,
MaxiMosquera −7.9 vs −8.0); it is easier to catch than the real mice (4.7 vs 3.6 a leg). Every cat change
below had to win against both models.

### Cat experiments (paired on the 85 live cat legs, 3 seeds; arena against v4)
| Exp | Change (on v4) | vs `escaper-like` | vs `agustin-like` | Arena vs v4 | Kept? |
|---|---|---|---|---|---|
| C-A | the cat knows its sprint cost from turn 1 (round(catStaminaMax / 5)) instead of assuming 1 sprint until it measures one | +0.54 ±1.05 | +0.59 ±0.93 | +0.20 / +0.18 (150 houses, seeds 11/12) | ❌ small; with C-B it lost the arena (+0.09 / −0.28) |
| C-B | intercept plans use the carrier's measured speed (0.65 tiles/turn) | +1.50 ±1.10 | +1.88 ±1.25 | +1.07 / +1.83; seeds 13-18: +1.64 +1.67 +2.06 +1.04 +0.20 +0.80 | ✅ |
| C-C | with no news, camp on the tile closest to all cheese and entrances instead of standing on one cheese | +0.96 ±1.83 | +2.33 ±1.78 | +0.31 / −0.32 | ❌ mixed, and slower |
| C-B + E8 | ...and sprint after a visible carrier we cannot cut off from up to 8 steps (v4: 3) | **+4.92 ±1.45** | **+4.02 ±1.41** | 8 seeds: mean +0.9, 7/8 positive | → E5 |
| C-B + E8r | E8, but keep one sprint for the pounce | — | — | seeds 13-18: mean +1.14 | ❌ |
| **C-B + E5** | sprint after a carrier from up to **5** steps | **+2.29 ±1.30** | **+2.98 ±1.33** | seeds 13-18: +3.19 +2.16 +1.84 +1.24 +1.16 +1.21 | ✅ **v5** |

E8 is better against the live models (they carry home), E5 against v4's own mouse, which drops its cheese
when chased and leaves an 8-step sprinter without stamina for the final pounce. E5 wins against both.

**v5 = v4 + C-B + E5** (mouse unchanged). Final numbers (`src/bot.js`):
- Paired on all 85 live houses (`node scripts/paired-eval.js --a v4 --b src/bot.js --seeds 3`): our cat legs
  **+3.00 ±1.32**, our mouse legs −0.05 ±0.17 (same code; v4's time guard is load-dependent), whole matches
  **+2.95 ±1.33**; cat legs against `escaper-like`: **+2.25 ±1.30**.
- Arena against v4, 100 houses: seeds 19-23 +0.71, +1.32, +0.10, +2.40, +0.62 (seed 23 run alone: 0 errors,
  0 timeouts); with seeds 13-18 above, 11 of 11 positive, mean about +1.45. Timeouts only appear when
  several arenas share the CPU, and then v4 shows as many.
- `npm run check`: cat act avg 0.30 ms, max 1.7 ms on the 41x31 mansion.
- After merging main, `replays/auto` held 322 live legs (161 houses, all v4): cat legs **+2.68 ±0.97**,
  mouse legs −0.04 ±0.25, cat legs against `escaper-like` **+1.27 ±1.01** (same command, 3 seeds).

## v6 (2026-11-30): the cat against mice that dodge
Live v5 (site version 6, `automation/reports/v5.txt`, 72 matches): 26W/1D/45L, our cat 14.5-19.0 per leg,
our mouse 15.1-15.2. Worst: Orlando3486 9-64, Lucas-Meowtel 23-61, MorningstarDev 19-54, Agustin-Meowtel
8-41, ortega-pablo 11-42. Data: our cat's 72 v5 legs in `replays/auto` (`index.json` version 6).
`scripts/paired-eval.js` gained `--version N` (only the legs of site version N) and `--opponents a,b`.

### How the worst matches went
- Eight mice were never caught by our v5 cat (cubo1991, lessslie, GianGrav, MCacciavillani, Byte-Entropy,
  Lucas-Meowtel, Julianabonet15, Orlando3486): live −19.25 ±3.88 per leg, 0 catches, 8 deliveries a leg.
- They dodge: with our cat 1-3 steps away they always had a tile out of its next-turn reach (its tile, one
  step, a straight sprint if it has round(max/5) stamina), took one 97% of the time and the one farthest from
  the cat 94% (766 turns). On the 703 close turns with the mouse light and in the open, that rule predicts
  their move 94.9% of the time (92.7% over all 72 legs).
- **Herding does not work against them.** An offline search on those turns (cat moves vs the rule, ties
  played against us) found no line that catches them within 6 turns in any of the 38 encounters; over all
  72 legs only 11 turns had one, all one-move catches of a cornered mouse. Not pursued.
- **They score while our cat is far away.** Of their 63 delivered carries, our cat stayed 10+ steps away
  from 32. Carriers go to the hole nearest the pickup (445 of 457 carries, all legs), median carry 10 turns.
- v5 cut off carriers **walking**: at the pickup it had full stamina 59% of the time, and walking reached the
  delivery entrance in time for 2% of the delivered carries (8/457); sprinting would have made 13% (58/457).
- v5 waited **on the cheese it thought the mouse wanted** (4.4 cheeses on the floor on average). At the 703
  pickups, the cheese taken could be cut off in time (sprinting) from the cat's tile 34% of the time, from the
  best tile of the house 89%; one tile covered every cheese's carry route in 74% of the pickups.

### Model of the dodgers: `sim/bots/cubo-like.js`
The agustin-like cat with a mouse that takes the safe tile farthest from a seen cat 3 or fewer steps away (a
hole beats everything) and, carrying, first drops the cheese if its own tile is safe (their carrying turns
with our cat 3 steps away: 10 of 14 drops). On the dodgers' 8 houses: live −19.25, sim v5 −4.79 (agustin-like
−5.08), 1.5 catches a leg (live 0) and about 4 deliveries (live 8): still easier than the real ones, so it is
used for those 8 players only, next to `agustin-like` for everyone else ("mixed" below).

### Cat experiments (paired on the 72 v5 cat legs, mixed models, 3 seeds; arena against v5, 100 houses)
| Exp | Change | Paired | Arena vs v5 (seeds) | Kept? |
|---|---|---|---|---|
| S1 | cutting off a carrier out of sight: sprint when only a sprint gets to its way in time (v5 walked) | +1.59 ±1.33 vs v5 | +1.40 / +2.52 (9001/4242) | → S2 |
| S1-late | ...and also sprint to the hole when too late | +3.96 ±1.89 vs v5 | −0.98 (7351), +0.17 / −0.47 | ❌ the v5 mouse reads our stamina and hides less against a tired cat |
| S1-always | always sprint when cutting off | −0.78 ±0.93 vs S1-late | — | ❌ |
| S1-late1 | sprint when at most 1 turn late | +2.55 ±1.39 vs v5 | +0.92 / +3.14 | ❌ |
| S1-reserve | sprint when late only with 3+ sprints left | +2.61 ±1.76 vs v5 | +0.82 / +3.05 | ❌ |
| **S2** | sprint when at most **2** turns late (`LATE_SPRINT_TURNS`) | **+4.22 ±1.44** vs v5 | +1.64 / +3.10 | ✅ |
| **Z** | no fresh news: wait on the tile that can cut off the most carry routes (cheese → nearest hole), 2 turns to spare if possible (`GUARD_SLACK`), then closest to the likeliest cheese | **+2.86 ±1.48** vs S2; all 235 cat legs: +3.04 ±1.06 (`agustin-like`), +3.53 ±1.27 (`escaper-like`) | +2.45 / +5.14 / +1.74 (9001/4242/555) | ✅ |
| Z-hole | guard instead of hunting while the belief says the mouse is in a hole (≥ 0.5 / ≥ 0.8) | −0.35 ±1.26 / −0.40 ±0.81 vs Z | — | ❌ |
| Z-slack | `GUARD_SLACK` 1 / 3 | −0.19 ±1.16 / −0.69 ±1.00 vs Z | — | ❌ |
| Z-fresh | hunt the belief 6 / 20 turns after news (12) | +0.10 ±1.37 / −3.27 ±1.44 vs Z | — | ❌ |

Against the model bots on random houses (seed 777, 100 houses; A = S2+Z or v5, same houses; 8 arenas shared
the CPU, so both had timeouts): `agustin-like` +2.74 vs +1.40, `cubo-like` +0.84 vs −2.17, `escaper-like`
+7.09 vs +3.72, `timothy-like` +10.86 vs +7.16.

Speed: the first version of Z took up to 22.7 ms per act in real mansion games (one BFS per route tile and
a scan of every tile each turn). Caching the slack maps until the cheese changes, caching the choice until
the likeliest cheese changes, scanning walkable tiles only and a lookup table for the sprint arithmetic
brought it to max 6.7 ms, p99 1.7 ms (v5: max 7.5 ms), with the same results (seed 4242: +5.22).

**v6 = v5 + S2 + Z** (mouse unchanged). Final numbers (`src/bot.js`, after merging main: 610 live legs on
305 houses, 284 of them v5 legs):
- Paired on the 142 v5 houses, mixed models (`node scripts/paired-eval.js --a v5 --b src/bot.js --version 6
  --seeds 3 --mice "<the 8 dodgers>=cubo-like,...,*=agustin-like"`): cat legs **+6.59 ±1.26**, mouse legs
  +0.22 ±0.20 (same code), whole matches **+6.81 ±1.29**.
- Paired on all 305 live houses, default models (`node scripts/paired-eval.js --a v5 --b src/bot.js
  --seeds 3`): cat legs **+6.23 ±0.87**, mouse legs −0.01 ±0.11, whole matches **+6.22 ±0.87**.
- Arena against v5, 100 houses, each run alone: seeds 24601 **+4.23**, 31337 **+4.48**, 2718 **+2.73**,
  0 errors, 0 timeouts (with 9001 / 4242 / 555 above: 6 of 6 positive).
- `npm run check`: cat act avg 0.39 ms, max 5.8 ms on the 41x31 mansion.

## v7 (2026-12-01): the mouse, against cats that catch it next to them or make it hide
Live v6 (site version 7, `automation/reports/v6.txt`, 74 matches): 38W/0D/36L, Elo 1043 → 1171; our cat
15.8-14.6 per leg, our mouse 12.9-13.2: now the mouse is the weak role (its code is the same since v4). Worst:
jsstagno90 23-56, Orlando3486 13-46, Gon159x 13-46, AMartinaAlvarez 27-60, Akl-PY 6-38. Data: our mouse's 74
v6 legs, and its 513 live legs of every version.

### How our mouse loses (74 v6 mouse legs)
- A leg: 4.3 deliveries (12.9 points) against 1.95 catches (5.9) and 117 hidden turns (7.8 points of hiding
  tax). We pick up 10.5 cheeses a leg and drop 5.9 of them.
- Catches: in 138 of 144 the cat was in sight the turn before, 126 times right next to us. 51 (35%) came while
  **dropping the cheese** next to the cat (a drop takes the whole turn), 82 while walking toward a hole into
  its reach. v6's guard step counted every tile within 2 steps of a seen cat as unsafe, including the diagonal
  ones the cat cannot reach in one turn, so next to the cat it found nothing safe and fell back to the
  farthest tile, often one the cat could sprint to.
- Hidden turns: 55 a leg waiting in a hole, 45 tunneling; in 52 of the 117 the cat was 11+ tiles away. Worst
  case: Ale-Delvalle's cat camped next to the only reachable cheese, and we sat in a hole for 323 turns and lost
  0-21 without ever being in danger.
- Sim vs live on these legs (`paired-eval.js --by-opponent`, which now covers mouse legs; default cat models):
  live −0.3 per leg (1.9 catches, 4.3 deliveries, 118 hidden), sim v6 −3.5 (2.5, 4.8, 165). The models are
  harsher than the average live cat, with the same failure modes (Akl-PY −29 live, −25 sim).

### Mouse experiments (paired on the 74 v6 mouse legs, 3 seeds; arena against v6, 100 houses)
| Exp | Change | Paired | Arena vs v6 (seeds 101 / 202) | Kept? |
|---|---|---|---|---|
| **M1** | the guard step uses the cat's exact next-turn reach (its tile, one step, a straight sprint it can afford); no drop on a tile a seen cat can reach, unless it is a heavy turn | **+4.95 ±1.44** vs v6; all 513 mouse legs (2 seeds): **+5.12 ±0.64** | +4.96 / +5.20 | ✅ |
| M2 | wait on the hole's door tile instead of inside while the cat needs 3+ turns to get there (`DOOR_SAFE_TURNS`) | +4.86 ±1.44 vs M1 | +5.53 / +7.80 | → M2p |
| M2-4 | the same with 4 turns | +4.73 ±1.58 vs M1 | +5.07 / +6.30 | ❌ |
| **M2p** | M2, and waiting on the door counts toward patience (fed up after 15 turns, as in the hole) | +0.11 ±0.74 vs M2 | **+6.59 / +7.52** | ✅ more deliveries than M2 |
| T10 / T15 | tunnel only to save 10 / 15 turns (v6: 6) | −0.05 ±0.54 / +0.03 ±0.74 vs M2p | — | ❌ |
| B6 / B4 | go for cheese as if the risk were 0.6 / 0.4 of the estimate (we dodge now) | +0.11 ±1.32 / −4.10 ±1.50 vs M2p | — | ❌ B4 goes out more and delivers less |

In the sim (74 houses), from v6 to M1 + M2p: catches 2.5 → 0.8 a leg, hidden turns 165 → 74, deliveries
4.8 → 4.4. In the arena, v6's cat catches our mouse 127-166 times per 100 legs instead of about 320, and our
hiding tax halves (411-466 points per 100 legs instead of 823-934).

**v7 = v6 + M1 + M2p** (cat unchanged). Final numbers (`src/bot.js`):
- Paired on the 74 v6 houses (`node scripts/paired-eval.js --a v6 --b src/bot.js --version 7 --seeds 3`): mouse
  legs **+9.87 ±1.71**, cat legs +0.00 (same code), whole matches **+9.87 ±1.71**.
- Paired on all 513 live mouse legs (`--role mouse --seeds 2`): **+10.05 ±0.76** per mouse leg.
- Arena against v6, 100 houses, each run alone: seeds 4711 **+6.56**, 1999 **+7.72**, 8080 **+5.34**, 0 errors,
  0 timeouts (with 101 / 202 above: 5 of 5 positive).
- `npm run check`: mouse act avg 1.18 ms, max 5.6 ms on the 41x31 mansion.

## v8 (2026-12-01): the cat, kept on station
Live v7 (site version 8, `automation/reports/v7.txt`, 91 matches): 51W/2D/38L, Elo 1211 → 1287; our cat
16.2-17.8 per leg, our mouse 14.3-6.8: the cat is the weak role again. Worst: ortega-pablo 15-46, mbrandolini
12-36, Agustin-Meowtel 4-27, jsstagno90 12-33, GianGrav 18-39. Data: the version 8 legs in the main
checkout's `replays/auto` (91 cat legs at the start, 192 at the end as the cycle kept pulling replays; every
comparison below is paired on the same legs).

### How the best mice beat our cat (v7)
- On the 11 worst cat legs (−19 to −28): 141 carries, 111 delivered, 4 caught. Our cat got within 3 steps of
  the carrier in only 24 of them (5 delivered). Over all 91 legs: carries it got that close to, 36 of 392
  delivered (9%); the others, 503 of 556 (90%).
- At their pickups our cat was a median 17 walking steps away (p25 12, p75 20). On those legs it was hunting
  the belief 31% of the turns, cutting off carriers 27%, following scent 11%, and guarding 8.6%.
- From its guard tile the cheese picked up would have been covered 71% of the time (78% over all legs), but at
  the pickups the cat stood on its guard tile 10% of the time (24%), on average 12 steps (7.4) away from it:
  it was still coming back from chasing stale information (old scent, hunting after news, carriers it could
  no longer reach).

### A model of the best live mice: our own v7 mouse
On the worst legs our v7 mouse (exact dodge, waiting on the door, risk-aware routes) is close to live:
Fpaganoni −21.5 vs −28, tobigonzalez99 −23.5 vs −25, Orlando3486 −22.8 vs −19.5, AMartinaAlvarez −16.5 vs
−16, GianGrav −12.5 vs −15, with about 1 catch and 10 deliveries a leg as live. It is too strong on average
(−13.8 vs −1.6 over the 91 legs), and `agustin-like` too weak (+2.1), so every cat change had to hold against
both.

### Cat experiments (paired on the live v7 cat legs, 2 seeds; arena against v7, 100 houses, seeds 101 / 202)
| Exp | Change | vs v7 mouse | vs `agustin-like` | Arena vs v7 | Kept? |
|---|---|---|---|---|---|
| C2 | guard tile: among the best, the closest to the cat (v7: to the likeliest cheese) | −0.44 ±1.26 | +0.76 ±1.29 | — | ❌ |
| C3 | guard instead of hunting while the mouse is most likely in a hole | −0.31 ±1.07 | +0.55 ±1.27 | — | ❌ |
| V1 | pounce sprints only at a carrier | −2.18 ±1.17 | — | — | ❌ sprint pounces pay even against a dodger |
| V2 | sprint pounce only if it catches 2+ more replies than walking | −2.87 ±1.27 | — | — | ❌ |
| V4 | sprint to a guard tile 8+ steps away, with full stamina | −0.12 ±1.32 | +0.53 ±1.51 | — | ❌ |
| **S4** | a hopeless cut-off (late by more than `LATE_SPRINT_TURNS` even sprinting): back to the guard tile, no scent, no hunt (v7 walked on to the carrier's hole) | **+1.74 ±1.10** | +0.66 ±1.49 | +2.61 / +0.74 | ✅ |
| S4 + C2 / + C3 | | −0.15 / −0.38 vs S4 | +0.75 (C2) | — | ❌ |
| S4, `LATE_SPRINT_TURNS` 1 / 3 | | +0.24 / +0.21 vs S4 | — | — | ❌ |
| scent | S4, and use only scent of strength 0.4+ (`SCENT_MIN`, v7: 0.15) | +0.35 ±0.95 vs S4 | **+2.71 ±1.17** | — | → SF |
| fresh | S4, and hunt the belief 6 turns after news (`BELIEF_FRESH_TURNS`, v7: 12) | **+1.28 ±0.95** vs S4 | +1.39 ±1.08 | — | → SF |
| **SF** | S4 + scent + fresh | **+3.96 ±1.00** vs S4 | **+5.86 ±1.14** | **+5.58 / +6.04** | ✅ |
| SF neighbours | scent 0.6 / hunt 4 / hunt 8 turns | −0.17 / +0.48 / −1.34 vs SF | — | — | ❌ |
| door 2 (mouse) | wait on the door while the cat needs 2+ turns (v7: 3) | mouse legs −0.39 ±0.96 | — | +0.90 / +1.23 | ❌ |

The two thresholds help much more together than apart: both cut the time spent on stale information, and
only together do they leave the cat on its guard tile for most pickups. In the arena the v7 mouse delivers
about 1.5 fewer cheeses a leg against the v8 cat (672-728 per 100 legs, against ~870 against the v7 cat).

**v8 = v7 + S4 + SF** (mouse unchanged). Final numbers (`src/bot.js`), paired on the 442 live v7 legs (221
houses) in the main checkout's `replays/auto`, 3 seeds (`node scripts/paired-eval.js --a <v7> --b src/bot.js
--logs <replays> --version 8 --seeds 3 --mice ...`):
- Mice played by `agustin-like`: cat legs **+7.23 ±0.91**, mouse legs +0.01 ±0.13 (same code), whole matches
  **+7.24 ±0.92**.
- Mice played by our v7 mouse: cat legs **+4.79 ±0.84**, mouse legs −0.12 ±0.17, whole matches **+4.67 ±0.85**.
- Arena against v7, 100 houses, each run alone: seeds 5150 **+4.63** (one timeout on our side; the rerun gave
  +4.92 with none, and one on v7's: machine hiccups), 6262 **+6.86**, 7373 **+5.56**, 0 errors.
- `npm run check`: cat act avg 0.36 ms, max 5.3 ms on the 41x31 mansion.

## v9 (2026-12-01): cats parked by our door, and the carry home
Live v8 (site version 9, `automation/reports/v8.txt`, 79 matches): 51W/2D/26L, Elo 1400 → 1432; our cat
15.9-13.7 per leg, our mouse 14.3-6.5. Worst: Bruno-Meowtel 5-56, APaggiHitta 3-30, Agustin-Meowtel 15-32,
Akl-PY 18-34, PablitoCortes 20-34. Data: the 150 v8 legs in `replays/auto` (`index.json` version 9).

### The worst matches
- Bruno-Meowtel: cat leg 5-36 (0 catches, 12 deliveries, ranch), mouse leg **0-20** (0 deliveries, 303 hidden
  turns). APaggiHitta: cat leg 3-6, mouse leg **0-24** (363 hidden turns, mansion). Agustin-Meowtel: cat leg
  3-30 (0 catches, 10 deliveries, ranch).
- Both mouse disasters are the same: a cat parked 4 steps from the door of the hole we were in (Bruno's at
  (10,9) for 323 turns, APaggi's at (20,15) for 330+). We waited inside; fed up after 15 turns we stepped out,
  saw the cat (which cancels the run) and went back in. Their other holes (7 on Bruno's ranch, 2 on APaggi's
  mansion) were 20+ steps from the cat; we tunnelled 4 times in Bruno's leg and never in APaggi's.
- Our mouse picked up 10.2 cheeses a leg and dropped 5.2 of them (caught carrying 0.08 a leg).
- Cat legs by house kind: ranch −3.1 per leg (8 holes), kitchen −2.9, cottage +1.0, pantry +8.7, mansion
  +9.5. While guarding, the cheese picked up could be cut off from the cat's tile 34-35% of the time on ranch and
  kitchen against 60-62% on pantry and mansion. 75% of the pickups while guarding happened more than 6 tiles
  from the cat (64% of those delivered); within sight range 12-15% were delivered, facing them or not.

### Replaying the camping legs
None of the sim cats camps like that (`apaggi-like` gives 0-0 on APaggi's house), and from the live start our
mouse simply picks another hole. So the two cases were replayed from the moment they went wrong: the live
house, a cat that walks to the live parking tile and stays there looking around, our mouse starting inside
the camped hole, 6 seeds. v8 loses **0-25** (377 hidden turns) on APaggi's house, as live, and −3.0 (213
hidden) on Bruno's.

### Experiments
Cat (paired on the 75 v8 cat legs, 2 seeds; mice played by our v8 mouse, the model of the best mice, and by
`agustin-like`):

| Exp | Change | vs v8 mouse | vs `agustin-like` | Kept? |
|---|---|---|---|---|
| G1 | guard tile that leaves uncovered only cheese far from the holes (instead of covering the most) | −1.97 ±1.30 | −0.27 ±1.73 | ❌ |
| thresholds | `CHASE_SPRINT_CARRIER` 7, `CHASE_SPRINT_DIST` 2 / 4, `CARRIER_GRACE_TURNS` 3 | −0.54 / +0.28 / −0.33 / +0.19 | — | ❌ a local optimum |
| V3 | no sprint pounce at a light mouse that has a reply out of our reach | −1.45 ±1.37 (arena −1.34) | −3.81 ±1.54 | ❌ sprint pounces catch mice that could have dodged |

Mouse (camping replays as above; paired on the 75 v8 mouse legs, 2 seeds, default cat models; arena against v8):

| Exp | Change | Camping replays (APaggi / Bruno) | Paired | Arena vs v8 | Kept? |
|---|---|---|---|---|---|
| F1 | after `MAX_HIDE_TURNS` with a cat parked by our door, tunnel to the hole whose door it needs longest to reach | −25.0 → −15.2 / −3.2 → +9.8 | +0.27 ±0.28 vs v8 | +0.16 / −0.03 | → F1b |
| **F1b** | F1, and keep away from the camped hole until the cat is seen elsewhere (at most 100 turns): out of earshot, the tunnel costs sent us straight back to it | **−25.0 → +3.0** (hidden 377 → 32) / **−3.0 → +9.8** | −0.16 ±0.30 vs v8 | +0.31 / −0.13 | ✅ |
| M-carry | the risk of fetching a cheese includes carrying it home (to the nearest hole, at carrying speed) | — | −2.83 ±1.63 vs F1b | +1.84 / +1.29 | ❌ too timid against cats that do not cut off carriers |
| carry ½ | M-carry at half weight | — | +0.03 ±0.09 | +0.55 | ❌ |
| **carrySeen** | M-carry only with the cat in sight (its position is then exact) | — | **+2.33 ±1.38** (default cats), **+3.37 ±1.30** (v8 cat as the model) vs F1b | **+3.25 / +3.06 / +1.75** | ✅ |
| thresholds | `PICKUP_CAT_STEPS` 7, `DROP_NEAR_CAT` 2, `RISK_SHARE_OK` 0.15 | — | — | +0.80 / +0.43 / −0.43 | ❌ noise |

No cat change held against both models this time: the cat sits at a local optimum of what was tried. v9's
gains come from the mouse, which is where the two worst matches were lost. In the arena gate runs below (seeds
9191, 8282, 7171), v8's cat caught our mouse 138-143 times per 100 legs while our identical cat caught v8's
mouse 178-201 times; we delivered 730-800 cheeses against v8's 646-749, and paid more hiding tax (459-489
against 362-377): with the cat in sight we wait more instead of fetching cheese we would drop.

**v9 = v8 + F1b + carrySeen** (cat unchanged). Final numbers (`src/bot.js`), paired on the 150 live v8 legs
(75 houses), 3 seeds (`node scripts/paired-eval.js --a v8 --b src/bot.js --version 9 --seeds 3`):
- Default models: mouse legs **+2.43 ±1.15**, cat legs −0.06 ±0.10 (same code), whole matches **+2.37 ±1.16**.
- Our v8 bot as both models (`--mice "*=sim/bots/v8.js" --cats "*=sim/bots/v8.js"`): mouse legs
  **+2.85 ±1.02**, cat legs +0.04 ±0.13, whole matches **+2.89 ±1.03**.
- Arena against v8, 100 houses, each run alone: seeds 9191 **+3.11**, 8282 **+3.51**, 7171 **+1.83**, 0 errors,
  0 timeouts.
- `npm run check`: mouse act avg 1.18 ms, max 5.2 ms on the 41x31 mansion.

## v10 (2026-12-01): no version shipped
Live v9 (site version 10, `automation/reports/v9.txt`, 106 matches): 74W/2D/30L, Elo 1454 → 1626; our cat
14.2-12.3 per leg, our mouse 11.3-5.3. Worst: Orlando3486 8-33, BSantiagoBurke 20-40, Julianabonet15 11-29,
Lucas-Meowtel 8-26, Imanol-Meowtel 4-21. Data: the 212 v9 legs (`index.json` version 10, read from the main
checkout before the cycle committed them). No candidate beat v9 in the mirror arena, so none was proposed.

### The losing replays
- Cat legs by house kind: ranch −2.3 per leg, pantry −1.1, kitchen +0.4, cottage +5.7, mansion +6.3. The worst
  cat legs are top mice on ranch, kitchen and pantry (0-2 catches, 6-9 deliveries).
- At pickups while guarding, the cat stood on its guard tile 37% of the time (4.7 steps away on average): the
  cheese taken could be cut off from where it stood 47% of the time, from its guard tile 76%.
- 94% of the delivered carries used the hole nearest to the pickup; the 25 that did not (6%, 11% on ranch)
  all avoided a hole our cat was closer to.
- Mouse legs: the worst were long hides. Orlando's cat chases the mouse home, then waits by that hole's door
  (232 turns on one door) and walks to the next hole it uses: 45 tunnels for 1 delivery (3-18). Live, our mouse
  tunnels 8 times a leg (45 turns, 3 tax points); 29% of the tunnels are followed by another tunnel within 20
  turns with no pickup.
- BSantiagoBurke (0-10, 162 hidden turns), reproduced by `apaggi-like` (sim −10.0, 176 hidden): the cat paces
  between two tiles at exactly `DOOR_SAFE_TURNS` from our door, and we step out and back in every turn (taxed
  half the time); the camper escape never fires because the door looks safe whenever we are inside.

### Experiments (paired on the 106 v9 legs, 2 seeds; arena against v9, 100 houses)
| Exp | Change | Paired | Arena vs v9 | Kept? |
|---|---|---|---|---|
| H1 (cat) | keep the current guard tile when the cheese changes if it covers at least the best count minus one | +0.38 ±1.20 (v9 mouse) | −0.19 / −0.01 | ❌ |
| GS (cat) | plan the guard tile with the stamina we have, not full stamina | −0.13 ±0.91 (v9 mouse), −1.05 ±1.14 (`agustin-like`) | +0.30 | ❌ |
| T1 (mouse) | any hole whose door a seen cat watches is remembered as camped (no tunnelling back in) | −0.21 ±0.58 (default cats), −0.31 ±0.51 (v9 cat), −0.08 ±0.18 (`apaggi-like`) | — | ❌ |
| RT (mouse) | twice the tunnel gain needed within 20 turns of arriving through a tunnel | −0.31 ±0.47 (v9 cat), −0.15 ±0.29 (`apaggi-like`) | — | ❌ |
| TMG10 / MHT10 / MHT25 | `TUNNEL_MIN_GAIN` 10; `MAX_HIDE_TURNS` 10 / 25 | −0.63 ±0.84 / +0.48 ±1.09 / −0.92 ±0.85 (v9 cat) | — | ❌ noise |
| DH (mouse) | one more turn of margin to step out onto a door than to stay on it | **+1.00 ±0.89** (`apaggi-like`; BSantiagoBurke −10.0 → 0.0, hidden 176 → 22), −0.44 ±0.75 (default cats), −0.17 ±0.35 (v9 cat) | −0.25 / −0.04 / −0.60 (seed 4646, run alone) | ❌ fixes the pacing cat, but the extra margin keeps us inside (taxed) against ordinary cats |

Neither role improved against our own v9 in the mirror arena. Static parking replays of the worst mouse legs
(Orlando, BSantiagoBurke, Lucas-Meowtel) did not reproduce the live losses: those cats chase and follow the
mouse between holes. Next steps worth trying: a cat model built from Orlando's moves (chase on sight, then wait
by the door of the hole the mouse used, then move on to the next door) to work on the mouse against such cats,
and a DH variant that only adds the margin after the mouse was chased in from the same door in the last turns.

### v10, second attempt (the two next steps): still no version shipped
**1. An Orlando-style cat model (`sim/bots/orlando-like.js`).** Orlando's live leg, segmented: it roams and
chases the mouse on sight; when the mouse goes into a hole it visits that door for 1-2 turns, heads across the
house (where our mouse tends to come out) and rushes to pickups; from turn 183 to the end it sat on one
entrance (hole 3) while our mouse tunnelled between that hole and another. Two versions were built from
`apaggi-like`:
- chase any mouse seen, camp ON the door for the rest of the game: our v9 mouse +22.8 a leg in the sim (live
  +6.0), +26.5 on Orlando's houses (live −3.0);
- the same, rushing to pickups and drops, and moving on after `DOOR_WAIT` = 15 turns to the door farthest
  from it (the committed version): +20.8 a leg (hidden turns 96 against 68), +24.7 on Orlando's houses.

Neither reproduces the live losses (the real player stopped our deliveries: 3.5 a leg on its houses, 11.2 in
the sim), so the ping-pong fixes could not be tuned against it: T1 −0.22 ±0.70, RT +0.19 ±0.52 against
`orlando-like` (2 seeds), both noise.

**2. Narrow DH (NDH).** The extra turn of margin to step out onto a door applies only for 10 turns after the
cat chased us off that same door into its hole (and the camper escape uses it in that window).

| Cats | NDH − v9 (paired, mouse legs) |
|---|---|
| `apaggi-like` (3 seeds) | **+1.04 ±0.75**; BSantiagoBurke −10.0 → **+1.0** (hidden 176 → 19) |
| default (2 seeds) | −0.24 ±0.26 (DH: −0.44) |
| our v9 cat (2 seeds) | −0.02 ±0.17 (DH: −0.17) |
| arena vs v9 (seeds 101 / 202) | +0.08 (2W/97D/1L) / −0.32 (1W/94D/5L) |

NDH fixes the pacing cat without DH's cost, but in the mirror arena it almost never triggers (94-97 houses
of 100 are exact draws), so it cannot pass the "arena > 0" gate on its own. It is about 10 lines on top of
v9: remember `{ hole, turn }` when the mouse leaves a door for its hole because the door stopped being safe,
and while that is under 10 turns old pass a margin of 1 to `doorIsSafe` for stepping out and to the camper
escape. It is worth shipping together with a change that does win the mirror.

### v10 shipped: v9 + narrow DH, under the targeted-fix gate
Uriel chose a non-inferiority gate for changes aimed at a specific live opponent (`automation/CYCLE.md`,
gate 2 "Targeted-fix exception"). **v10 = v9 + NDH** (the 10-line change above; cat unchanged). Final numbers
(`src/bot.js`, all 376 live v9 legs on 188 houses in `replays/auto`, 3 seeds):
- Paired with `apaggi-like` cats, the model that reproduces BSantiagoBurke's pacing (live 0-10 with 162 hidden
  turns; sim −10.0 with 176): mouse legs **+0.60 ±0.46**, whole matches **+0.59 ±0.47** (both intervals above
  0); BSantiagoBurke's leg −10.0 → **+1.0** (hidden turns 176 → 19); cat legs −0.01 ±0.02 (same code).
- Paired with the default cat models: mouse legs **−0.17 ±0.15** (a small real cost: after being chased in, we
  sometimes wait inside a little longer than needed). With our v9 cat as the model: −0.04 ±0.09.
- Arena against v9, 100 houses, seed 6060 (new), run alone: **+0.04 ±0.06** (CI −0.02 .. +0.10), 2W/98D/0L,
  0 errors, 0 timeouts on both sides.
- `npm run check`: mouse act avg 1.26 ms, max 5.5 ms on the 41x31 mansion.

Expected live effect: the pacing pattern showed up in 1 of 106 v9 mouse legs (about +11 points there), against
about −0.17 a leg against agustin-like cats; it is a narrow fix, worth it only if such cats keep appearing.

## v11 (2026-12-01): patience that survives a quick step out
Live v10 (site version 11, `automation/reports/v10.txt`, 84 matches): 58W/1D/25L, Elo 1617 → 1568, rank
#20 of 80; our cat 14.1-13.3 per leg, our mouse 14.8-5.6. Worst: cubo1991 4-38, Bruno-Meowtel 5-26, Euka-e
30-45, joserodrim2 14-28, fermintaboada 15-28. Data: the 144 v10 legs (`index.json` version 11, read from the
main checkout before the cycle committed them).

### The worst matches
- Cat legs: 0 catches against every top player we met (Agustin, Akl-PY, APaggi, Bruno twice, cubo1991,
  Imanol, Lucas). By house kind: mansion −3.1 per leg, ranch −2.5, kitchen −0.3, cottage +4.7, pantry +7.1.
- Mouse legs: cubo1991 **0-23** (346 hidden turns, mansion) and Bruno-Meowtel **0-14** (211, mansion).
  cubo1991's cat sat 3-4 steps from the door of hole 0 (188 turns on (4,5)); our mouse spent 191 turns in
  hole 0 and 146 in hole 2 and started 51 tunnels. **33 of its 34 exits for cheese turned straight back at
  the door** (over all 72 legs: 6% of the exits, in 3 legs).
- Why: inside the hole the cat is only heard; after some waiting the patience rule accepts the route and we
  leave, and leaving reset the patience count. On the door the cat is in sight, the route is checked again
  with patience 0 and we go back in. The count never reached `MAX_HIDE_TURNS`, so the camper escape (v9)
  never fired. (The v10 idea T1, remembering watched doors, changes nothing here: −1.3 → −1.3.)

### PW: patience kept across a quick in-and-out
Leaving a hole (or a door) for cheese no longer resets the turns waited; they start over after a pickup or
`TRIP_RESET_TURNS` (10) turns out of the holes on a trip (waiting on a door does not count).
- cubo1991's leg replayed with a cat parked on its live tile (4,5) and our mouse starting in the other hole
  (12 seeds): v10 **−1.67** (188 hidden turns; live 0-23 with 346), v11 **+9.92** (83 hidden), paired
  **+11.58 ±3.71**. Bruno-Meowtel's leg does not reproduce with a parked cat (v10 +9.0, v11 +9.5).

**v11 = v10 + PW** (cat unchanged). Final numbers (`src/bot.js`, the 144 live v10 legs on 72 houses, 3 seeds):
- Paired, default models (`node scripts/paired-eval.js --a sim/bots/v10.js --b src/bot.js --version 11
  --seeds 3`): mouse legs **+0.47 ±0.41**, cat legs −0.08 ±0.15 (same code), whole matches **+0.39 ±0.43**.
- Paired, mouse legs against our v10 cat: −0.22 ±0.74; against `apaggi-like`: +0.80 ±0.88.
- The cubo1991 camping replay above: **+11.58 ±3.71** (12 seeds).
- Arena against v10, 100 houses, each run alone: seeds 3131 **+0.27** ±0.90, 5353 **−0.04** ±0.75, 8484
  **+1.31** ±1.22 (seeds 101 / 202, run two at a time: +0.63 / +0.45), 0 errors, 0 timeouts. Every CI contains
  0, so the targeted-fix gate holds on all of them; the plain gate (> 0) on 4 of 5.
- `npm run check`: mouse act avg 1.15 ms, max 5.0 ms on the 41x31 mansion.

## v12 (2026-12-02): a cat parked by a door, and the tunnel ping-pong
Live v11 (site version 12, `automation/reports/v11.txt`, 404 matches over 4.6 h): 208W/14D/182L, Elo 1521 →
1567 over the run (1541 on the ranking when the report was posted), rank #23 of 80; our cat 9.1-13.3 per leg, our mouse 11.6-7.0. Worst: MorningstarDev 4-40, Orlando3486
6-36, tobigonzalez99 16-40, Julianabonet15 23-46, Agustin-Meowtel 8-30. Data: the 598 v11 legs listed in
`replays/auto/index.json` when the round started (a later pull replaced that index with 318 newer v11 legs;
the final numbers below use both). A first v12 (PR #14, the same mouse change) was closed after the
gate's `--strict` arena reported timeouts twice; see "Per-turn time" below.

### Where the points went
- Cat legs: 1.63 catches a leg (3.46 over the first 100 matches of the same version: the mice we meet got much
  harder to catch), 101 of 299 legs without a catch; by house kind ranch −9.9 per leg, kitchen −4.9, cottage
  −4.5, mansion −1.2, pantry −0.8. No cat change this round.
- Mouse legs: **49 of 299 legs have 15+ cost-based tunnels**; our mouse spends 55 turns a leg tunnelling
  (3.7 points of hiding tax). The worst: Orlando3486 (53 tunnels, 318 turns underground, the cat on one tile
  363 turns), lessslie (63 tunnels, the cat on one entrance 255 turns), fermintaboada (49), jsstagno90 (47),
  lucianoagomez (42), BSantiagoBurke (33), MorningstarDev (42 in its 0-25 leg).
- The loop (MorningstarDev, from the live log): in hole 0 we see the cat 2 tiles from the door and tunnel to
  hole 1; there the cat is out of earshot, "unknown", hole 0 is the cheapest again and we tunnel back: every
  18 turns. lessslie's cat sat on the entrance itself: every 5 turns.

### Fix and replays
The replays restart a live leg at the turn its loop began (the first cost-based tunnel with the cat in sight):
our mouse in that hole, the live cheese, a cat parked on the tile the live cat held most. It reproduces the
loop on 3 of the 10 worst legs (MorningstarDev, BSantiagoBurke, lucianoagomez; v11 hides 34-178 turns there);
on the other 7 the parked cat does not make v11 loop (their cats moved more, or the start differs).

| Exp | Change | 3 reproduced legs (16 seeds each) | 10 legs (8 seeds) | Paired, default cats | Arena vs v11 | Kept? |
|---|---|---|---|---|---|---|
| **T1p** | a cost-based tunnel away from a hole because a **parked** cat (seen on the same tile 5 times in a row, `PARKED_SIGHTINGS`) watches its door remembers that hole as camped (the v9 memory: no tunnel back until the cat is seen elsewhere, at most 100 turns) | **+6.44 ±3.32** | +1.49 ±1.60 | +0.06 ±0.08 | −0.02 ±0.04 (99 draws) | ✅ |
| T1q | T1p, and at once when the seen cat stands on the door itself | +6.60 ±3.40 | +1.69 ±1.62 | −0.08 ±0.14 | −0.32 ±0.70 (8W/80D/12L, seed 6464) | ❌ our own cat steps onto entrances when it hunts after news: false alarms |

### Per-turn time (the first v12's gate failure)
The `--strict` timeouts of PR #14 were pauses of the whole arena process, not slow calls: they land on random
houses, turns and bots in each run, the v11 vs v11 mirror gets them too, and replaying the exact legs gives no
timeout (those calls take 3-5 ms). Causes: major garbage collections of the finished legs' bots inside a timed
call (44.6 ms measured; `--strict` now collects garbage between legs, longest pause 7.9 ms) and OS stalls (a
fixed 0.5 ms loop takes up to 30 ms on this machine). Our own calls over a 100-house arena run (40,000 calls
per role, garbage collected between legs): cat mean 0.36 ms, p99.9 3.1 ms, max 14.4 ms; mouse mean 1.14 ms,
p99.9 3.7 ms, max 14.6 ms. The arena now lists every timeout's house, leg, side and turn ("First timeouts"),
and `scripts/replay-leg-timing.js` replays a leg to tell a slow bot from a pause.

**Leg replays (second v12).** Collecting garbage between legs was not enough. The gate's runs on PR #14 (seeds
5813 and 7741, both after that fix) still had one timeout each ("flaky machine timeouts across runs",
`automation/log.md`), and three `--strict` runs of seed 8383 here put them somewhere else every time: house 69
leg 2 (our mouse, turn 371, 71 ms); then house 37 leg 1 (v11's mouse, turn 267, 53 ms) and house 79 leg 2 (our
mouse, turn 80, 52 ms). Replaying house 69 leg 2 three times gave no timeout (slowest call 4.0-8.2 ms, never on
turn 371). Most of an arena run's wall time is spent inside act calls (0.87 ms a turn for each bot), so any pause
of 50 ms or more becomes a timeout for whichever bot is playing. The arena now plays a leg with a timeout again
(same house, seeds and bots, at most twice) and the first run without one counts (`untilNoTimeout` in
`sim/arena.js`). It prints how many legs it played again and their timeouts. A bot that is really too slow
times out on every run and keeps its timeouts: a test bot that busy-waits 80 ms on its third act still has them
after its 4 replays. Seed 8383 with it: one leg played again (house 68 leg 2, our mouse, turn 307, 52 ms; clean
the second time), 100 draws, 0 timeouts.

**v12 = v11 + T1p** (cat unchanged), shipped under the targeted-fix gate. Final numbers (`src/bot.js`):
- The loop replay is now `scripts/loop-replay.js` (the 3 legs the parked-cat model reproduces, 16 seeds each,
  48 games; the same result on every run): **+6.50 ±3.34**; MorningstarDev +11.50 ±6.72 (hidden turns
  178 → 70), BSantiagoBurke +6.56 ±6.24 (129 → 76), lucianoagomez +1.44 ±2.82 (34 → 18). The scratch version
  in the table above, which held all 5,000 live logs in memory as it ran, measured +6.44 ±3.32.
- Paired real-house eval (`scripts/paired-eval.js --version 12`, 3 seeds). On the 159 newest v11 matches (what
  the current `index.json` lists): whole matches **+0.04 ±0.14** (mouse legs +0.04 ±0.14, cat legs +0.00: same
  code). On all 458 v11 mouse legs (both indexes): **+0.01 ±0.06** with the default cat models, **+0.03 ±0.05**
  with our v11 cat as the model (the 299 older legs alone: +0.06 ±0.08 and +0.10 ±0.10). Neutral on the average
  leg, as expected: the change only acts when a cat stays parked.
- Arena against v11, 100 houses, each run alone: seed 7676 **−0.02 ±0.04**, 0W/99D/1L, 0 errors and 0 timeouts
  both with and without `--strict` (before leg replays existed); seed 8383 with `--strict` and leg replays:
  **+0.00 ±0.00**, 100 draws, 0 errors and 0 timeouts (one leg played again after a 52 ms pause).
- `npm run check`: cat act max 5.3 ms, mouse act max 5.2 ms on the 41x31 mansion.

## v13 (2026-12-03): the ghost of a cat out of earshot, and the bell range
Live v12 (site version 13, `automation/reports/v12.txt`, 80 matches): 59W/7D/14L, Elo 1678 → 1653 (−25), rank #13
of 82; our cat 15.6-11.1 per leg, our mouse 16.1-5.2. Worst: Mikecostello407 8-23, tobigonzalez99 25-35, GianGrav
9-19, cubo1991 3-10, Agustin-Meowtel 5-12. Data: the 226 v12 legs (113 matches) in `replays/auto/index.json`.

### Where the points went
- Cat legs: +1.02 a leg. No catch against most top mice (Imanol −30, Agustin −26, tobigonzalez99 −23, Lucas −19,
  APaggi, cubo1991 and Euka-e −17); by house kind kitchen −4.71, ranch −2.95, cottage +0.61, mansion +2.50,
  pantry +4.82. No cat change this round.
- Mouse legs: +8.86 a leg. The two worst, Mikecostello407 **6-20** (313 hidden turns, 36 cost-based tunnels) and
  benser22 **6-16** (254 hidden, 39 tunnels), both on mansions, are a tunnel ping-pong. In the hole next to the
  cheese we see the cat at the door and tunnel away. From the far hole the cat is out of earshot ("unknown": no
  danger anywhere), so the near hole is the cheapest again and we tunnel back, every 16-18 turns for the whole leg.
  Both cats guard a spot by the cheese (benser22's on 12,4, facing our door; Mikecostello407's sitting on the
  cheese at 11,12) and rush the door when we show up. They are never seen twice in a row on the same tile, so v12's
  parked-cat memory (T1p) never arms. Meanwhile the cheese far from that cat (18,7, 19,13 and 23,11 on
  Mikecostello407's house) stayed on the floor for 330 turns.
- Over the 113 mouse legs: 2.8 quick returns a leg (a tunnel A → B, then B → A within 40 turns); the 20 legs with 5
  or more score +6.10 a leg, the others +9.45.

### The bell range in the sim was wrong
The first replays of those legs (the guard cat below) did not loop: our mouse heard the cat from 14 to 26 tiles
away and it was never "unknown". Live (the 113 v12 mouse legs, 37k turns with the cat out of sight), the share of
turns with a bell by true Euclidean distance is 1.00 up to 8 tiles, 0.96 at 8-10, 0.64 at 10-12, 0.31 at 12-14,
0.10 at 14-16 and 0 beyond 16 (the turn after a sprint: 0.69 / 0.42 / 0.15 at 10-16). The sim heard everything
up to 20-30 tiles: that range came from the loudest readings, which are noise (readings of 16+ came from a cat 11.8
away on average). `sim/params.mjs` now has `bellRange` 9-15 (sim: 1.00 / 0.94 / 0.71 / 0.29 / 0.03) and
`sprintBellBonus` 0-2 (was 3-6). The paired sim is closer to live on our mouse legs: v12 scores +8.37 with the
default cats and +8.24 with our v12 cat, against +8.86 live (old sim: +9.33 / +11.18).

### GH: the ghost of the cat
While the cat is out of earshot, the mouse assumes it is still where it last saw it, with a weight that fades from
1 to 0 over `GHOST_TURNS` (40) turns, unless that tile contradicts what it sees and hears now (it would see the cat
there, or hear it). The ghost's slack penalties, times that weight, go into the costs only: the routes, the cheese
to fetch and the hole to tunnel to. They never enter the risk that decides whether to leave a hole, so the ghost
cannot make us hide more. About 25 lines; 40 turns was not tuned (no time for a sweep before the last upload).

**A model of those cats (`scripts/loop-replay.js --cat guard`).** Like v12's parked-cat replay, it restarts a live
leg at the first cost-based tunnel our mouse decided with the cat in sight. The cat model holds the post the live
cat held most (2+ steps from every door), turning to look around. It rushes a mouse it sees (sprinting when the next
two steps go straight), waits `GUARD_WAIT_TURNS` (12) on the tile where it lost sight of it (live: 10-16 turns), then
walks back to its post. With the live bell range, v12 loops again on the two worst legs: benser22 −9.13 a replay
(166 hidden turns) against −10 live (254 hidden over the whole leg), Mikecostello407 −9.75 (281 hidden) against −14
(313). On most of the other 18 legs it does not: their cats moved more.

| Measure (B − A, A = v12, B = GH) | old sim (bell 20-30) | recalibrated sim (bell 9-15) |
|---|---|---|
| Arena vs v12, seed 1313, 100 houses | −0.31 ±0.70 (4W/91D/5L) | +1.29 ±1.43 (36W/38D/26L); hiding tax paid 4.96 vs 6.13 a leg |
| Arena vs v12, seed 2424, 100 houses | +0.32 ±0.49 (6W/93D/1L) | +1.12 ±1.28 (28W/53D/19L) |
| Paired, 113 v12 mouse legs, 2 seeds, default cats | −0.02 ±0.08 | **+0.81 ±0.65** |
| Paired, same legs, our v12 cat as the model | +0.23 ±0.22 | **+1.98 ±0.77** |
| Guard-cat replay, the 20 loop legs, 8 seeds | −0.04 ±0.14 (the model never loops) | **+2.88 ±1.42**; benser22 +15.50 (hidden 166 → 42), Mikecostello407 +18.63 (281 → 71) |

**v13 = v12 + GH** (cat unchanged), measured on the recalibrated sim. Final numbers (`src/bot.js`):
- Paired real-house eval on the 113 v12 matches, 3 seeds, default models (`node scripts/paired-eval.js --a
  sim/bots/v12.js --b src/bot.js --version 13 --seeds 3`): whole matches **+0.84 ±0.57**, mouse legs **+0.80
  ±0.57**, cat legs +0.04 ±0.07 (same code: the bot's time-based cheap mode makes a few calls differ). Mouse legs
  with our v12 cat as the model (`--role mouse --cats "*=sim/bots/v12.js"`): **+1.74 ±0.66**.
- Guard-cat replay of the 20 loop legs, 16 seeds (`node scripts/loop-replay.js --cat guard --a sim/bots/v12.js
  --b src/bot.js --seeds 16 --legs <below>`): **+2.92 ±0.92** over 320 games. benser22 +12.75 ±5.34 (v12 −5.25
  with 134 hidden turns, v13 +7.50 with 43), Mikecostello407 +15.69 ±4.25 (v12 −7.31 with 261 hidden, v13 +8.38
  with 64).
- Arena against v12, 100 houses: seeds 1313 **+1.29** ±1.43 and 2424 **+1.12** ±1.28 (run four at a time), 3535
  with `--strict`, run alone: **+1.25** ±1.21 (28W/53D/19L). 0 errors and 0 timeouts; 9 legs were played again
  after a pause of the machine. A first `--strict` run of 3535, next to three other jobs, kept 4 timeouts on each
  side: stalls of the machine, with both bots timing out on the same turns. Our mouse pays less hiding tax: 4.64
  against 5.59 a leg on seed 3535.
- `npm run check`: mouse act avg 1.19 ms, max 5.3 ms on the 41x31 mansion.

The 20 loop legs (`--legs`): `dd0c3f4aaae1-benser22,4d8bb3d53a75-Mikecostello407,f44e22e05aba-lucianoagomez,0e7b40c31582-SantiagoChavez,5a10b97f07db-Akl-PY,d23d85b9c106-APaggiHitta,ec1ad8fa6e32-PablitoCortes,fda14c47f893-MCacciavillani,dfef0187e962-GianGrav,f05dcf1866d8-MartinCanoARG,513e90d95fd0-Orlando3486,1ce1985d5fab-MorningstarDev,1783ac08193e-tobigonzalez99,2ce8e6713b21-JCJuniorCardenas,2483514d9ac4-joserodrim2,7ef1283b17a7-dedaFSdeveloper,b405b176c882-Byte-Entropy,4f21c5f90758-ortega-pablo,ae3c672fd752-AlmaCane,87fd70fe0a7d-Federicoivanshaieb-git`.

## v14 (2026-12-03): stand-offs beside a cat that holds the way home
Live v13 (site version 14, `automation/reports/v13.txt`, 113 matches): 70W/7D/36L, Elo 1593 → 1576 (−17), rank #20
of 83; our cat 13.6-12.1 per leg, our mouse 13.8-6.0. Two rounds: 61W/5D/16L (Elo +17), then 6W/2D/19L (Elo −46)
against most of the top of the ladder. Worst: APaggiHitta 6-25, Orlando3486 5-24, Lucas-Meowtel 9-28,
SantiagoChavez 16-34, joserodrim2 23-41. Data: the 226 v13 legs in `replays/auto/index.json`.

### Where the points went
- The 36 lost matches were lost on the cat legs: −7.00 a leg, against −0.25 on the mouse legs (our mouse 6.17
  points, their cat 6.42). They were close: 3 more points would have flipped 13 of them, 6 points 22.
- Cat: no simple lever. Against the top mice our cat pounces a lot (26% of the turns in the lost cat legs) and
  almost never catches. A move that covers 1 of the mouse's 5 replies was played 1,456 times there, with no catch.
  Over all 113 cat legs (13,853 turns with the mouse in sight), a catch was forced (every reply covered, holes
  being an escape) on 21 turns, and forced within 2 turns on none. So a deeper pounce search would not help:
  catches come from mouse mistakes. One mouse (GianGrav) kept 2 tiles ahead of our cat for 340 turns
  (leg 0-3). No cat change this round, for want of a validated model of such mice.
- Mouse: **stand-offs**. In 13 of the 113 mouse legs our mouse spent 20+ turns in a row (3,723 turns in all)
  heading for a hole, a seen cat beside it, without getting any closer. 6 of those legs ended 0-0 after 350+
  turns of it: LordPock, Agustin-Meowtel, Imanol-Meowtel, MaxiLevy, Timothy and Gon159x. Agustin's cat sat on the
  door of the hole we wanted (7,1), cycling 7,1 → 9,1 → 8,1 → 7,1; Timothy's stepped between its door and the
  tile below; Imanol's held the corridor to the door, 6 steps from it. Our mouse kept choosing that hole (the route
  costs make every other one look worse with a sprinting cat that close), and guardStep kept it dodging beside
  the cat, never caught, never scoring. In the lost matches against Timothy (1-4) and others, that leg was
  0-0 or 0-1.

### The door guard model (`scripts/loop-replay.js --cat doorguard`)
It restarts a live leg at its first stand-off (20+ turns of our debug saying we dodge a seen cat on the way to a
hole, within 2 tiles of where it began), with the live positions and cheese. The cat holds the tile the live cat
held most during the stand-off. It goes after a mouse it sees within 3 steps (like `timothy-like`), ending each
turn as close to it as it can without leaving 2 steps around the door. A first version, which went after the
mouse with no leash, let v13 slip into the hole on most legs (not what happened live). With the leash, v13 stays
0-0 on 4 of the 13 legs as live (LordPock, Imanol-Meowtel, Gon159x 6e688cb37f1d, YunkBlaxx). On the others it
gets out, unlike live: the model is faithful on those 4.

### Experiments (B − A, A = v13; door guard replay: the 13 stand-off legs × 8 seeds; arena vs v13, 100 houses)
| Exp | Change | Door guard replay | Arena 4141 / 5252 | Paired (113 mouse legs) | Kept? |
|---|---|---|---|---|---|
| D1 | with the cat in sight, never head for a hole whose door it can be on this turn (`catReach`) | −0.23 ±2.45 (no leash: −7.60 ±2.23) | −1.23 ±1.01 / +0.00 ±1.32 | −0.23 ±0.80 (default cats), +0.22 ±0.78 (v13 cat) | ❌ the door flips between held and free as the cat moves, and the mouse turns back and forth |
| SO15 | after 15 turns in a row heading for a hole whose door the seen cat holds, give that hole up for 60 turns | +2.34 ±1.71 | +0.06 ±0.91 / +0.06 ±1.35 (91-109 legs played again: the machine was busy) | +0.19 ±0.80 | → SO15p: on Imanol's leg the cat holds the corridor, not the door, and nothing triggers |
| **SO15p** | after 15 turns in a row heading for the same hole with the cat in sight **without getting any closer to its door**, give that hole up for 60 turns (`STANDOFF_TURNS`, `BLOCKED_HOLE_TURNS`) | **+4.81 ±1.79**; LordPock +13.88, Imanol +7.50, YunkBlaxx +19.50 (0-0 for v13), Torchiari +20.25; Gon159x still 0-0 | +0.12 ±0.24 (99 draws) / −0.07 ±0.10 (96 draws) | +0.01 ±0.19 (default cats), +0.18 ±0.25 (v13 cat) | ✅ |

A run home gets closer every turn, so it never counts as a stand-off; giving the hole up only after 15 turns keeps
the chance of slipping in when the cat leaves the door to pounce (D1 lost those). The arena barely changes: our
v13 cat does not hold doors, so stand-offs are rare there (96-99 of 100 houses are exact draws).

**v14 = v13 + SO15p** (cat unchanged), shipped under the targeted-fix gate: neutral on every generic measure, a
gain only where the door guard model reproduces the live stand-offs. Final numbers (`src/bot.js`):
- Door guard replay of the 13 stand-off legs, 16 seeds (`node scripts/loop-replay.js --cat doorguard --a
  sim/bots/v13.js --b src/bot.js --seeds 16 --legs <below>`): **+4.92 ±1.30** over 208 games. On the legs where
  v13 stays stuck as it did live: LordPock +16.50 ±6.06 (v13 +1.44), Imanol-Meowtel +7.00 ±2.89 (v13 0.00),
  YunkBlaxx +16.13 ±2.27 (v13 0.00); Gon159x (6e688cb37f1d) stays 0-0. Torchiari +21.31 ±6.58; the other legs
  within ±1.7.
- Paired real-house eval on the 113 v13 matches, 3 seeds, default models (`node scripts/paired-eval.js --a
  sim/bots/v13.js --b src/bot.js --version 14 --seeds 3`): whole matches **+0.04 ±0.38** (mouse legs −0.02 ±0.31,
  cat legs +0.06 ±0.18), run alone on a quiet machine. An earlier run beside another job and a game on the same
  machine: whole matches −0.12 ±0.39 (mouse legs +0.01 ±0.19, cat legs −0.12 ±0.30). The cat code is byte for
  byte v13's: its legs only differ through the bot's time-based cheap mode, so both are noise around 0. The
  default cat models never hold a door: they cannot show this change. Mouse legs with our v13 cat as the model:
  +0.18 ±0.25.
- Arena against v13, 100 houses: seeds 4141 **+0.12** ±0.24 (1W/99D/0L) and 5252 **−0.07** ±0.10 (1W/96D/3L),
  two at a time, 0 errors and 0 timeouts; seed 6363 with `--strict`, run alone but with a game running on the
  machine: **−0.12** ±0.23 (1W/95D/4L), 0 errors, 41 legs played again and 4 / 6 timeouts left on the two sides
  (the same for v13's identical cat). Replaying seed 6363 house by house: 9 houses differ from the v13 mirror; the
  stand-off rule fired in one of them (house 88: our mouse leg 26 against 21) and in 2 of the 100 mouse legs in
  all. The 8 others differ through timing (cat legs included), not through the rule.
- `npm run check`: passes; mouse act avg 1.54 ms, max 5.9 ms on the 41x31 mansion (a game was running).

The 13 stand-off legs (`--legs`): `d76f1c98ac54-LordPock,044a65f47ffa-Agustin-Meowtel,c767dc3e20a1-Imanol-Meowtel,3ab6a2d3854f-MaxiLevy,f754f03ae62a-Timothy,6e688cb37f1d-Gon159x,2424f9c3e323-Torchiari,730ae8e1e635-Timothy,047ae60120fc-Lucas-Meowtel,5d0c94200e2f-joserodrim2,ea95a0a00c1d-YunkBlaxx,291ef5c552ea-Gon159x,fe6b73915ff0-GianGrav`.

### Gate 3 failed on timing noise; the paired eval is now deterministic
The cycle's gate check of PR #17 (244 v13 legs) measured whole matches −0.25 ±0.39 (mouse legs −0.22 ±0.38, cat
legs −0.02 ±0.07 with the cat code byte for byte v13's). Why our mouse legs lost, replaying the paired eval run by
run (A = v13, B = v14, the default cat models, 3 seeds, the 168 mouse legs of v13 now in `replays/auto`):
- With the real clock, 72 of the 504 runs diverge. v14's stand-off rule fired in 3 of them (net +4 points). In the
  other 69 (net −46), at the first turn where the two mice chose differently, one of them was in **cheap mode**:
  our bot thinks less for a turn after a call over 20 ms (`SLOW_TURN_SHARE`), and a busy machine (a game was
  running) causes such calls at random. Julianabonet15's −42 starts with v13 in cheap mode on turn 2.
- Live, the same thing happens: 43 of the 168 v13 mouse legs had cheap-mode turns (240 turns, mostly isolated and
  early: the first one on turn 2-8). That is the site's machine, not a slow game (our mouse averages ~1.3 ms a turn).
- Our v13 against a byte-for-byte copy of itself, 1 seed: +0.04 ±0.07, not 0.

The fix is in the measurement, not in the bot. `loadBot` has a `fixedClock` option, so that inside the sandbox
`Date.now()` advances 1 ms per call. `simulate()` (`scripts/live-vs-sim.js`, used by `paired-eval.js`) turns it on
for both bots and lifts the engine's wall-clock limits (60 s a call). With only the fixed clock, 16 runs still
diverged: the 3 stand-off firings and 13 calls the engine cut at 50 ms of real time (net −70). With both, v13
against its copy gives **+0.00 ±0.00**. Speed is still checked by `npm run check` and the arena, which keep the real
clock.

Gate 3 again, deterministic (`node scripts/paired-eval.js --a sim/bots/v13.js --b src/bot.js --version 14 --seeds 3`,
the 336 v13 legs now in `replays/auto`): whole matches **+0.01 ±0.01**, mouse legs +0.01 ±0.01, cat legs +0.00
±0.00. The default cat models never hold a door, so the stand-off rule fires in 3 of 504 runs; the gain is small
and the only difference left. A possible bot change, not made: only enter cheap mode after two slow turns in a
row, since live, a single slow call is a hiccup of the site's machine. It has no effect under the fixed clock,
and its live effect on the score is unmeasured.
