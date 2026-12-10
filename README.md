[![make.fun competition](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![rank](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/vickyair1/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/rank.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![reward](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/vickyair1/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/reward.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)

# When the Mountain Calls — The Priced Pass

An original ASCII roguelike for [make.fun's **When the Mountain Calls: The ASCII Roguelike** bounty](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890). One adventurer (`@`) crosses a seeded mountain pass of nine connected regions on keyboard turns. Each seed sets one quest — recover the Sun Relic, break the Curse Stone, or drive out the Pass Beast — a cairn clue tells the truth about where it waits, the gear found in the pass gates its dangers, and the pass changes behind you on the way home. Death ends the run.

## The idea: every ordinary encounter is priced

Beasts telegraph their intent a full turn ahead — a Hookjaw's lunge lane, a Scree Crow's shot lane, a Crag Ram's charge line. Beside the map, the **PRICED VERBS** panel shows the exact outcome of every answer before you commit: STRIKE (deals 2, spoils the intent by 1, you eat the rest), SHOVE (terrain decides — ice slides, meltwater soaks, a chasm kills but loses the loot), PIN (spend a piton to cancel the intent), FLARE / OIL (spend scarce gear to blind or scare), BRACE (cut each hit by 2, regain footing, feed the storm clock), STEP (dodge one lane, maybe into another), EAT (heal while intents still fire). The preview and the resolution run the same arithmetic, so the price table never lies — and because HP, footing, gear, terrain and the storm clock all trade against each other, no verb stays best for long. Prices rise as the pass deepens and jump again on the changed return.

## The pass

- **Nine seeded regions** on a 3×3 grid, connected by gates, generated per seed and flood-fill-proved connected both outbound and on the changed return.
- **One quest per seed** with a **true cairn clue** naming the quest region, the route length and the dangers ahead.
- **Gear gates danger**: crampons for the ice sheet, rope for the chasm span (and its broken return), pitons, flares, oil and rations spent as verbs.
- **The return changes the pass**: the span breaks, an avalanche blocks a gate, ice melts to meltwater, beasts wake, the storm rises — the way home is a different route at different prices.
- **Storm clock**: every 20 turns the storm grows; wind pushes you east on exposed tiles, pines and rock give shelter.
- **Death ends the run** with a full outcome report; reaching home with the quest settled wins.

## Play

Open `game/index.html` in desktop Chrome (or `node serve.ts`, then http://localhost:8080). No network, no build step. Pick another pass with `?seed=<anything>`.

| Key | Action |
| --- | --- |
| WASD / arrows | Move (bump a beast to strike it) |
| SPACE | Strike · V shove · P pin · F flare · O oil · B brace · E eat ration |
| R then direction | Bridge an adjacent chasm with rope |
| X | Channel the Curse Stone |
| M | Nine-region pass map · . wait · ENTER restart |

## Structure

`game/src/passgen.js` generates and proves the pass · `enemies.js` telegraphs intents · `combat.js` prices and resolves verbs · `world.js` runs the turn order, quest and return · `render.js` draws the ASCII screen · `solver.js` is a bot that plays by the same prices (it stages the screenshots and measures balance) · `shots.js` stages the four screenshot scenes by really playing. `main.ts` hands the game in with make.fun's dossier library.

Credits: original work; ASCII glyphs hand-drawn in code, no external art packs, no libraries.
