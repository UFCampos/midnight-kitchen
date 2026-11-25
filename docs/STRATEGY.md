# Strategy notes

## What the bot knows for sure
- Full floor plan, holes and their entrances.
- Every cheese on the floor (`obs.cheese`), seen or not.
- Exact events: `caught` (with respawn hole), `pickup` / `dropped` (with tile), `delivered` (hole).

## Cat
1. **Belief map** of where the mouse can be: diffuse one step per turn over walkable tiles,
   zero out tiles visibly empty (keep some mass under tables), boost by scent (strength ≈ recency),
   collapse on events.
2. **Intercept, don't chase**: the mouse must reach a cheese, then a hole. Go where we arrive first.
3. **Ambush** cheese tiles and the respawn hole entrance after a catch.
4. **Sprint** only to close a catch; learn sprint cost / regen from stamina deltas. Use `look` to scan.

## Mouse
1. **Danger map** from the seen cat (position + facing → vision cone) or bell (distance ring).
2. Pick the cheese with the best safety margin, accounting for heavy turns while carrying.
3. Hiding costs 1 cat point / 15 turns; a catch costs 3. Hide when it is cheaper.
4. Tunnels to reappear near cheese and far from the cat.
5. Drop the cheese when it avoids an almost-certain catch.
6. Tables as cover.

## Online parameter estimation
Vision range (from `visible`), scent decay (strength deltas), stamina costs (stamina deltas),
heavy frequency, tunnel speed (`turnsLeft` vs distance), bell range (max distance heard).
