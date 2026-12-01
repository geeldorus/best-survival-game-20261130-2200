[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/geeldorus/best-survival-game-20261130-2200/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/geeldorus/best-survival-game-20261130-2200/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

# Emberwick: The Last Lantern

A survival game for the [best-survival-game-20261130-2200 bounty](https://make.fun/bounty/best-survival-game-20261130-2200) on [make.fun](https://make.fun/r/wrkfr1gn).

Wren the Lantern-Keeper is stranded in the Vale after the Ashstorm. Gather, craft, survive the nights — and light the Great Beacon on the hilltop before hunger, cold, or teeth take you.

## The game

- **A living Vale** — 2560×1600 of pine forest, a winding river, the dark Hollow, and the hilltop beacon. Day and night change what is safe: at night the cold bites, fires matter, and the creatures come out.
- **Three meters that bite each other** — Health, Hunger and Warmth. Hunger at zero eats your health; warmth at zero freezes it; standing by a fire restores warmth; a full belly and a warm body slowly heal you. Rain and night drain warmth faster; a torch or lantern slows the drain.
- **Gather → craft → survive** — 11 resources (wood, stone, fiber, berries, mushrooms, flint, iron, herbs, meat, fish, glowcap) and **19 craftables** with a real upgrade line: Stone Axe → Iron Axe, Stone Spear → Iron Spear, Torch → Lantern, Campfire → Stone Hearth, Wooden Wall → Palisade Wall. Iron needs a pickaxe; ironwood needs an axe; glowcap only grows in the pitch-dark Hollow, which needs a lantern.
- **Four named creatures, each with readable AI states** — **Gnasher the Grey Wolf** (PATROL / STALK / CHASE / LUNGE / SEARCH), **Brambleback the Boar** (GRAZE / CHARGE / STOMP / FLEE), **Murkbat the Dusk Bat** (ROOST / CIRCLING / DIVE / FLEE) and **Ashwisp the Night Wisp** (DRIFT / HUNT / WAIL / VANISH). The coloured tag above each creature shows its state live. The bestiary (B) lists them all.
- **12 jobs + Free Roam** — a job chain from "First Steps" to "The Great Beacon", each with a progress bar, plus a Free Roam mode with no jobs: survive as long as you can.
- **Replay, saved camps, medals** — every run records its inputs and can be watched back from the end screen; camps auto-save at each dawn and can be continued from the title screen; 8 medals persist across runs (First Dawn, Iron Will, Hollow Light, Night Owl, Untouchable, Beacon Lit…).
- **Weather** — clear skies, rain, ashfall and high wind, each changing the night.
- **Original art and sound** — everything is drawn in code on canvas, and every sound is synthesized with WebAudio. No assets, no network.

## Controls

| Key | Action |
| --- | --- |
| WASD / Arrows | Move (Shift to sprint) |
| Mouse | Aim — click or Space to swing your tool |
| E | Gather a node · fish at the river · place a structure · light the beacon |
| C | Crafting |
| Q | Cycle tools (axe chops, spear fights, torch lights) |
| 1–4 | Use bandage / roast hare / roast fish / stew (or click the toolbelt) |
| J | Jobs · B Bestiary · P Pause · M Mute |

Click a resource in the bottom bar to eat it raw. Cook at a fire for real meals.

## Win / lose

**Win:** craft the Beacon Kit (10 iron, 20 wood, 5 flint), carry it to the hilltop stone circle, and press E.
**Lose:** health, hunger or warmth hits zero — or a creature gets you first.

## Run it

```sh
node serve.ts   # then open http://localhost:8080
```

Static files only — `game/index.html` opens in desktop Chrome and plays with no network request. No build step, no dependencies.

## Structure

```
game/
  index.html            the page
  src/
    config.js           tuning, recipes, jobs, enemies, medals
    world.js            rules & state: meters, day/night, gathering, combat
    enemies.js          the four creatures and their AI state machines
    crafting.js         recipes, the job chain, medals
    render.js           the Vale, the HUD, the minimap
    panels.js           title, pause, game over, crafting, bestiary, jobs
    shots.js            the autopilot that stages screenshots (and play-tests)
    replay.js           input recording and playback
    input.js            keyboard & pointer
    audio.js            WebAudio synth: effects and the day/night bed
    draw.js             shared canvas helpers
    main.js             boot, the fixed-step loop, screens, save/load
```

Built as an entry for the make.fun bounty — see the badges above. My referral link: https://make.fun/r/wrkfr1gn

## License

MIT — see [LICENSE](LICENSE).
