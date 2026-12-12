# Ember Maze — Lantern Run

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/hisamaker/ember-maze-lantern-run/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/hisamaker/ember-maze-lantern-run/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

An entry for the [make.fun](https://make.fun/) bounty
[Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

Carry your lantern through a dark stone labyrinth. The maze is visible
around your lantern light, explored corridors stay dimly lit, and the HUD
minimap fills in as you explore. Collect the golden ember keys, dodge the
purple wisps (a touch costs +5 seconds), follow the exit compass, and reach
the glowing teal EXIT gate. Every run is timed and step-counted, and
finishing earns a 1–3 star rating.

## Features

- Procedural seeded mazes (recursive backtracker + braided loops); the seed
  is shown on the HUD and can be pinned with `?seed=1234`
- Three difficulties: APPRENTICE 15×11, CARTOGRAPHER 21×15, MASTER 29×21
- Fog of war with a flickering lantern radius; explored map persists and
  the minimap fills in with player, key and exit markers
- Clear HUD readouts: TIME, STEPS, MAP % EXPLORED, KEYS, EXIT compass with
  distance in cells, difficulty, seed and best time
- Keyboard movement (WASD / arrow keys, hold to keep walking) plus
  mouse click-to-move with A* pathfinding and a dotted path preview
- Wandering wisps on higher difficulties, particles, floating labels,
  pause overlay, title screen with how-to-play, win screen with stars
- Synthesised WebAudio sound (steps, key chime, wisp sting, win arpeggio,
  ambient pad) with a mute toggle — no audio files
- Best times per difficulty, stored locally with an in-memory fallback
- Fully static and offline: no network requests, no libraries, no build step

## How to play

| Input | Action |
| --- | --- |
| WASD / arrow keys | Move (hold to keep walking) |
| Mouse click | Pathfind to that cell (hover previews the route) |
| P / Esc | Pause |
| R | Restart the same maze |
| N | Deal a new maze |
| M | Mute / unmute sound |

Collect all ember keys and beat the par time for a 3-star run.

## Run it

Open `game/index.html` in a desktop browser, or serve the folder statically:

```sh
python3 -m http.server 8000 --directory game
# then open http://127.0.0.1:8000/
```

Deterministic screenshot states are available at
`?shot=cover|title|explore|win&seed=7`.

## Package the entry

Node 22, standard library only:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` into the output directory and writes
`dossier.json` using the vendored make.fun library in `vendor/`.

## Layout

- `game/index.html` — page markup, HUD and overlay panels
- `game/src/seeded-random.js` — deterministic seeded RNG
- `game/src/maze-generator.js` — maze carving, braiding, key/wisp placement
- `game/src/pathfinding-astar.js` — A* search and compass helpers
- `game/src/game-state.js` — difficulties, exploration, timer, star rating
- `game/src/minimap-renderer.js` — the filling-in HUD minimap
- `game/src/maze-renderer.js` — main scene: walls, lantern, exit, keys, wisps
- `game/src/audio-synth.js` — WebAudio sound synthesis
- `game/src/input-controller.js` — keyboard and mouse controls
- `game/src/main.js` — game loop, movement pipeline, shot modes

## License

MIT — see [LICENSE](LICENSE).
