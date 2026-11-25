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
