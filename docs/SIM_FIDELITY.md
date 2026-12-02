# Simulator fidelity (2026-11-26)

Live v3 did worse than the simulator predicted (25 v3 houses: 4W/19L; in the sim v3's mouse beat v2's).
Optimizing against a wrong simulator is wasted work, so this round measured the simulator against the
real game first. Data: every live log we have (`replays/live`, `replays/live-v3`), 114 legs on 57 houses
(the 16 houses that appeared in both downloads are byte-identical copies and are counted once).

Tools (all Node built-ins, reproducible):

| Script | What it does |
|---|---|
| `scripts/replay-stats.js` | Extracts everything a log shows (houses, stamina, bell, heavy turns, tunnels, respawns, how each side plays, outcomes), and the same from simulated games converted to the log format, side by side. |
| `scripts/replay-check.js` | Rebuilds the observations our bot got live, turn by turn, feeds them to the version that played, and checks it decides the same. Also identifies which version played each house (`replays/versions.json`). |
| `scripts/live-vs-sim.js` | Replays every live leg against a modelled player on the same map, start and rules, and compares outcomes. |
| `scripts/ordering-check.js` | Plays every live leg our v2 or v3 mouse played with both versions, to separate "which version" from "which games". |
| `scripts/loop-replay.js` | Restarts live mouse legs at the turn a tunnel loop began, against a cat parked where the live cat sat, and compares two bots there (the model behind v12's fix). |

## 1. Rules and physics

Measured from the logs (how) against the simulator before and after this round. "Sim" columns come from
`replay-stats.js` run on simulated games with the same extraction code.

| Quantity | Live (how it was measured) | Sim before | Sim now |
|---|---|---|---|
| Cat vision | Front half-plane (forward offset >= 0) within Euclidean `catVisionRange`, plus the 8 neighbours; line of sight. Explains every one of our cat's 22,800 live turns (the only misses are mice on tables). | 90-degree cone + radius 1.5-2.5: missed 987 live sightings (e.g. facing E, it saw a mouse 8 tiles due north) | measured model |
| Mouse vision | Euclidean disc of `mouseVisionRange` + line of sight: agrees with all 20,685 live turns | same | same |
| Table spotting | a mouse on a table in sight is seen 83 of 240 turns (0.35) | 0.1-0.35 | 0.25-0.45 |
| Bell | Euclidean distance + noise; first reading of each game (unbiased, n 57): mean error -0.07, **sd 2.75**, same at every distance | uniform +-0.5-1.5 (sd <= 0.87) | Gaussian, sd 2.5-3 |
| Scent | multiplicative fade: our cat's own decay estimate starts near 0.2 on a fresh trail and falls to 0.02 as it ages. Replaying our cat with rebuilt scent fits **x0.85-0.88 per turn, smell range 2** (decision agreement 78% -> 90%) | linear 0.04-0.12 per turn, range 2-4 | x0.83-0.89, range 2 |
| Tunnel trips | **ceil(Manhattan distance x k)**, k 0.17-0.33: consistent in 54 of 56 houses (Euclidean: 8 of 56) | ceil(Euclidean x 0.15-0.4) | measured model |
| Heavy turns | 0.18-0.33 per house (the two legs of a house agree), 0.21 overall | 0.2-0.5 | 0.15-0.35 |
| Cheese respawn | one constant per house, 5-12 turns | 3-10 | 5-12 |
| Houses | 57 houses, 57 different layouts, but one size per kind: cottage 19x13 (4 holes), kitchen 25x17 (4), pantry 25x17 (4), mansion 29x19 (3), ranch 31x15 (8); tables 6.2 / 4.7 / 9.5 / 5.1 / 2.9% of floor | size ranges | exact sizes |
| Cat stamina | max 22-40, sprint cost round(max / 5), regen 1 per turn | (already matched) | same |

What `replay-stats.js` reads on both sides after the fixes (v3 against all reference rivals, 210 sim legs):

| Metric | Live | Sim now |
|---|---|---|
| tunnel turns per tile | 0.41 (0.31..0.53) | 0.40 (0.30..0.49) |
| heavy turn rate | 0.21 | 0.22 |
| scent decay (our cat's estimate) | 0.03 (0.01..0.08) | 0.04 (0.01..0.10); old sim: 0.07 |
| sprint cost / stamina max | 0.21 | 0.20 |
| stamina regen | 1.00 | 1.00 |
| cheese on the floor | 4.18 | 3.95 |

## 2. Our bot on the real observations (`replay-check.js`)

Every observation field the log does not hold is rebuilt from the best evidence it has (see the script):
vision from the measured models, the bell from our mouse's debug (exact where it shows a new loudest
reading), heavy turns from our debug or a move that did not happen, scent from the mouse's path.

| Version / role | Legs | Same decision as live |
|---|---|---|
| v1 mouse / cat | 15 / 15 | 94.2% / 87.8% |
| v2 mouse / cat | 18 / 18 | 92.0% / 93.2% |
| v3 mouse / cat | 24 / 24 | 90.5% / 91.3% |
| **turns no per-turn noise can affect**: cat with the mouse in sight, mouse tunnelling | 3,920 / 2,112 | **100%** |
| mouse with the cat in sight (v1 / v2 / v3) | | 99.7% / 82.6% / 94.2% before fixing my heavy-turn rebuild; the rest is bell noise carried over in the bot's memory |

No field-shape or timing difference turned up: `tunneling.turnsLeft`, events arriving the next turn,
`facing`, the position of a mouse in a hole or a tunnel, and the mouse's `visible` list all behave like
the simulator's. What the replay did find: the cat-vision and scent models above, and the bell noise.
It also showed that download folders do not tell versions apart (a v1 game was in the v3 download), so
versions are identified by which frozen bot reproduces our mouse's decisions best.

## 3. How the top players play, and their models

**Cats** (Agustin-Meowtel, Imanol-Meowtel, Bruno-Meowtel, Timothy, APaggiHitta), turn by turn against our mouse:
- They stand still 49-99% of the game and set `look` on almost every action, sweeping two directions.
- Their posts: 85 posts (10+ turns on a tile) ranked against every floor tile. The tile **closest to all
  the cheese and hole entrances** (sum of walking distances) explains them best: median rank 0.02-0.04,
  72% of posts in the best 10% of tiles (the "closest to the farthest hole" rule: median 0.22).
- They chase a mouse they see, and catch a fleeing one by **shadowing it one tile behind and sprinting
  through it onto the tile it moves to** (22 of v3's 61 live catches, never in the old sim).
- On a `pickup` event they rush to it, sprinting; after a catch they walk back to the post.
- Some camp the **door** of the hole the mouse is in: APaggiHitta stayed within 4 tiles of it on 75% of
  our hidden turns (all models before: 5%).

**Mice** that beat our cat (Timothy, Bruno, Euka-e, joserodrim2): out 260-340 turns a leg, 10-16
deliveries, caught 0-3 times, almost never drop. When our cat comes close they slip into the nearest
hole and tunnel to the farthest one; our cat then waits at the wrong door (Timothy's mouse: 36-8).

Models in `sim/bots/` (each plays both roles; the mouse is the same in all three):

| Model | Cat | Used for |
|---|---|---|
| `agustin-like` | active camper: post closest to cheese and entrances, look sweep, shadow-and-sprint chase, rushes to events | Agustin-Meowtel, Imanol-Meowtel, Bruno-Meowtel |
| `timothy-like` | pure camper: only leaves the post for a mouse 3 steps away | Timothy |
| `apaggi-like` | pure camper that camps the door of the hole the mouse is in | APaggiHitta |

Validation on the real houses (`live-vs-sim.js`, same map, start and rules, the version that played,
3 seeds per leg). Points per leg, ours - theirs:

| Our mouse against | Live | Sim | | Our cat against | Live | Sim |
|---|---|---|---|---|---|---|
| APaggiHitta (1 leg) | 0-26, hidden 395 | 0.0-25.3, hidden 388 | | APaggiHitta | 4-27 | 19.5-23.3 |
| Agustin-Meowtel (3) | 7.0-18.3 | 9.0-25.1 | | Agustin-Meowtel | 3.0-17.0 | 24.9-27.0 |
| Imanol-Meowtel (3) | 7.0-27.0 | 9.3-24.7 | | Imanol-Meowtel | 7.0-15.0 | 19.8-29.3 |
| Timothy (3) | 1.0-23.3 | 5.3-19.1 | | Timothy | 8.3-28.0 | 20.3-26.8 |
| Bruno-Meowtel (2) | 9.0-27.0 | 18.5-21.7 | | Bruno-Meowtel | 5.5-27.0 | 23.0-29.3 |

The **cat models are close** (APaggi almost exact; Agustin and Imanol within a few points; Timothy a bit
soft; Bruno, a hunter in a small cottage, softer). Over all 57 live houses our mouse played (players
without a model met `agustin-like`), the sim's v3 averages -4.3 ±3.0 points per leg; live, our mouse
(v1, v2 and v3 together) averaged -4.4 ±3.7. The **mouse model is not**: against it our cat scores
20-25 per leg in the sim and 3-8 live, because the model is still caught 3-6 times a leg where the real
mice were caught about 0 times. Results for our cat in the sim are therefore optimistic.

## 4. Does the simulator rank v2 and v3 like the live games?

Live (versions identified by replay): v2's mouse 17.0-15.3 per leg (18 legs), v3's 13.8-18.0 (24 legs).
Against the 14 opponents both met: v2 +3.1, v3 -8.0 per leg. But the two versions met different houses:
on the same opponent **and** house kind the four pairs split 2-2, and by house kind v3 is worse in 4 of
5 kinds with 2-6 legs each. Live, v3 was caught more (2.54 vs 1.94 per leg: while dropping 1.50 vs 1.11,
while retreating 0.92 vs 0.56) and waited more (24% vs 19.5% of its turns).

`ordering-check.js`: every live leg our v2 or v3 mouse played, played again by both versions on the same
house and start, against the models (players without a model: `agustin-like`), 3 seeds:

| Houses played live by | Legs | Live | Sim v2 | Sim v3 | Sim v3 - v2 (paired) |
|---|---|---|---|---|---|
| v2 | 18 | +1.7 +-4.6 | -7.2 +-6.4 | -5.6 +-5.5 | +1.7 +-2.8 |
| v3 | 24 | -4.2 +-6.7 | -5.2 +-6.3 | -2.7 +-5.0 | +2.5 +-3.9 |

**The simulator does not reproduce the live ordering.** It reproduces the mechanism (v3 is caught more
than v2 by the modelled top cats: 5.1 vs 3.1 per leg against Agustin, 3.8 vs 2.4 against Imanol) but
not the net result: in the sim v3 hides less and comes out slightly ahead (+1.7 / +2.5 per leg, not
significant). Neither side is conclusive: the live gap (-5.9 per leg) compares different houses and its
95% interval is about +-8. The door-camping model was added for this check (it is the one v3-specific
weakness found: at its hiding cap v3 no longer tunnels away from a cat at the door, v2 did) and moved the
APaggi house to an exact match, but not the overall ordering.

What this means for v4: a gain measured in this simulator is not yet a reliable prediction of a live
gain. v4 is limited to changes backed by direct live evidence (section 2 showed the bot's own model of
the world was wrong; the logs show the failures they fix), with the simulator numbers as supporting
evidence, and the gap above stays open (`docs/EXPERIMENTS.md`, "v4").
