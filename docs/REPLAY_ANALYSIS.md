# Replay analysis: v1 on meow.tel (2026-11-25)

Four real turn logs in `replays/`, v1 vs Timothy (cottage 19x13) and vs Agustin-Meowtel,
the top-Elo bot (kitchen 25x17).

| House | We play | Score (cat-mouse) | Key stats |
|---|---|---|---|
| cottage | mouse vs Timothy | 24-0 | 0 deliveries, 366 turns hidden, 24 hiding taxes |
| cottage | cat vs Timothy | 8-36 | 1 catch, Timothy delivered 12 |
| kitchen | mouse vs Agustin | 14-15 | 5 delivered, caught 2x while carrying |
| kitchen | cat vs Agustin | 3-21 | 0 catches, 146 turns with mouse within 3 tiles |

## Real rules measured (the sim is wrong on several)

| Parameter | Real (these 2 houses) | Sim assumption | Fix |
|---|---|---|---|
| `catStaminaMax` | 23, 30 (exposed in `rules`) | 6-12 | ~20-32 |
| sprint cost | 5 (max 23), 6 (max 30): about max/5, no regen on sprint turn | 2-4 | max/5 rounded |
| stamina regen | exactly 1 per non-sprint turn | 0.25-1 | 1 |
| cheeses on board | 5 at start, 4-6 during play | 1-5 by kind | 5-6 |
| `catVisionRange` / `mouseVisionRange` | 7 / 4 (cottage), 6 / 4 (kitchen), exposed in `rules` | 4-10 | read from rules |
| house kinds | `cottage`, `kitchen` seen | no `kitchen` | add `kitchen` (~25x17, 4 holes) |
| hiding tax | cat +1 per 15 hidden turns, confirmed (366 hidden = 24 pts) | same | ok |

`rules` includes `catVisionRange`, `mouseVisionRange` and `catStaminaMax`, so those don't have to be inferred.

## Failures, by severity

### 1. Mouse freezes in its hole against a passive cat (cost: 24-0 loss)
Timothy's cat stands on 10,4 for the whole game, alternating `look N` / `look S`, never moving.
Our mouse "hears" it, but the belief spread jumps between 1 and 52 tiles from turn to turn,
the worst case always gives `slack < 0`, and the mouse never leaves. A catch costs 3 points;
hiding cost 24.
- Collapse the belief when the bell keeps the same distance and the cat isn't seen moving (a stationary cat).
- Replace the hard `slack >= 0` gate with expected value: go when `P(catch) * 3 < expected cheese gain + tax avoided`. The longer we hide, the more the tax pushes toward going out.
- Hard cap: never hide more than ~15 turns in a row without trying something (e.g. another hole via tunnel).

### 2. Cat chases a juking mouse forever (cost: 0 catches in 146 close turns)
Agustin's mouse stays adjacent and sidesteps every turn, and our pounce estimates
("catches 3/5 mouse moves") assume a random mouse. Stamina runs down to 0 again and again.
It also does pickup then immediate drop to bait us.
- Score cat moves by **worst-case** mouse reply (minimax, 2-3 ply locally), not by the fraction of mouse moves caught. Against an evasive mouse only guaranteed catches count.
- Herd instead of chase: move to cut the mouse off from its nearest holes and cheese, and push it toward dead ends and corridors where the worst-case catch becomes 1.
- Sprint only when the worst-case catch probability is 1, or to close distance to a cut-off point.

### 3. Mouse carries cheese into a visible cat (cost: 2 catches = 6 pts + 2 cheeses)
Both catches: "racing to hole (unsafe)" or "heavy turn" with the cat seen 2-3 tiles away.
The drop rule did not fire.
- If the cat is seen within sprint reach (2 + 1) and we carry, drop the cheese unless the hole is strictly reachable first under worst case.

### 4. Cat vs Timothy's mouse (8-36)
Most turns are "hunting belief peak" across the map while Timothy delivers 12. Timothy, as cat,
camps a central spot and wins by tax. Worth testing: guard the cheese cluster and hole
entrances instead of chasing belief peaks.

## Opponent models to add to the sim
- `camper`: cat that parks on a central tile and alternates look directions (Timothy's cat).
- `juker`: mouse that stays near the cat and picks the move maximizing distance from the cat's reach, with pickup/drop baiting (Agustin's mouse).

---

# Live round 2: 32 house pairs, v1 and v2 (2026-11-25)

All logs in `replays/live/` (`<house>-<cat>-vs-<mouse>.jsonl`). The version is identified from the mouse debug text:
v2 prints `(risk x)`, v1 prints `(slack x)`. Pair = both legs on one house.

| Version | Pairs | Pairs won | Mouse: us-them | Delivered | Caught | Hidden turns | Cat: us-them | Our catches | Rival deliveries |
|---|---|---|---|---|---|---|---|---|---|
| v1 | 12 | 1 | 9.3-20.0 | 3.1 | 0.5 | 285 | 10.1-21.8 | 1.1 | 7.3 |
| v2 | 19 | 5 | **16.1-15.8** | 5.4 | 1.8 | 160 | 11.9-22.4 | 1.6 | 7.5 |

v2 fixed the mouse (−10.7 → +0.3 per game). **The cat is now the whole deficit: about −10.5 per game in both versions.**

## 1. The meta is camping, and our cat doesn't camp
The rival cats that score best sit still 73-98% of turns on a central tile and rotate `look`
(Timothy, Imanol-Meowtel, APaggiHitta, Agustin-Meowtel on pantry). They shut most mice out completely
(24-26 to 0 from hiding tax alone), because mice are timid. Our cat stays still only 15-25% of turns, visits 100-180 tiles,
and lets the rival deliver 7.5 cheeses per game. Our two 26-0 wins as cat came against broken mice
(veraguillen's bot crashed every turn; NDanielGutierrez's mouse hid 392 turns).
- Try a camping cat: pick the tile that best covers cheese and hole entrances with the vision cone, rotate `look`,
  pounce on a mouse it sees in reach, and go back to the post. Combine it with C1 (cut off carriers).
- Measure it against bold mice too (greedy, juker, and our own v2 mouse) so it doesn't concede to them.

## 2. Mouse vs campers is still a 0-25 loss (Imanol-Meowtel, cottage, v2)
The cat never left 11,5 and rotated look E/S/W/N for 400 turns. Our mouse logged `risk 0.83-1.00` the whole game,
and the 15-turn cap only made it **tunnel to another hole**. Tunnelling also counts as hidden, so it paid 25 tax and scored 0.
- When the 15-turn cap fires, leave for a cheese. Don't tunnel.
- Locate a stationary cat: if the bell never changes beyond noise between turns, the cat hasn't moved.
  Intersect the bell rings heard from different holes (M2 was rejected against the sim `camper`, but real campers rotate 4 ways and never move:
  re-test M2 with a camper that matches them).
- Plan around the cone: a camper sees only `catVisionRange` in the direction it's facing, so cheese behind walls or out of that range is safe.

## 3. Out of time on a mansion (v2 mouse vs veraguillen)
Turns 398-400: `out of time: your bot used its 5 seconds for this game`. The rival cat crashed every turn and stood still
(never seen, never heard). Mansions are 41x31 or so. Add a game-budget guard that tracks cumulative ms and switches to a cheap mode
past ~3.5 s, and reproduce it with `idle` as the cat on mansion houses.

## 4. Other measurements
- `catStaminaMax` reached **40** (cottage vs Imanol); the sim range 20-32 is too narrow.
- Drop thrashing: 31 drops vs joserodrim2 and 17 vs V33RO in one game. Check for pick-up/drop loops.
- House kinds seen live: cottage, kitchen, pantry, mansion, ranch.
