# HexTowerDefence

A mobile-first tower defence game on a hex grid, built around mazing: towers are the walls, and the player stretches the enemies' route to the castle. New enemy spawn points force the player to rebuild the maze.

This is a web (HTML5/JS) prototype. The first playable uses debug art and no sound.

## Play it

https://larstornbjerg.github.io/HexTowerDefence/ (rebuilt and published automatically whenever `main` changes; the tests must pass first)

## Documents

- [Game Design Document](https://claude.ai/artifact/6H2zHjj4eCCgYexrZquKpd): the source of truth for rules and scope
- [First Playable Production Plan](https://claude.ai/artifact/LCfGo4U7yiwfabdn7jFzXi): the milestone plan that tracks the work

## Running it

Needs Node 18 or newer.

```
npm install      # once, downloads Vite and Vitest
npm run dev      # starts the game at http://localhost:5173 (also shown as a Network address for your phone)
npm test         # runs the unit tests
npm run build    # builds the deployable folder: dist/
```

Code lives in `src/`; every tuning number lives in `src/config.js`.

## Playing the maze (M1)

- Every map comes from a seed. Open `http://localhost:5173/?seed=ABC123` to get the same map every time; without `?seed=` a random one is made and put in the address. The **New map** button makes a fresh one.
- Drag the tower from the tray (bottom bar) onto a normal or buff tile. Drag a placed tower to move it, or drag it back onto the bottom bar to take it off. Tap a placed tower to see its range.
- Towers are walls: a drop that would leave no route to the castle is refused with "Path blocked".
- The white line is the enemies' route; the badge on it is its length in time units.

## Playing a wave (M2)

- Press **Start wave** (bottom bar) to leave the build phase. Grunts leave the red spawn point, follow the route and hurt the castle (20 HP, 1 per Grunt). Your towers shoot the Grunt furthest along its route.
- Towers are locked during a wave and the tray is greyed out. Tapping a tower still shows its range.
- During a wave the big button becomes a **Speed** toggle (1× / 2×).
- When every Grunt is dead or has arrived, you get 2 towers and the build phase starts again. The top line shows the wave, the castle HP and the towers in stock.
- When the castle reaches 0 HP the game is over and shows the waves survived. **Restart** replays the same map; **New map** (top bar) makes a different one.
- The fight rules are in `src/combat.js`, and all its numbers (HP, speed, damage, wave size) are in `src/config.js`.

## Spawn points (M3)

- The map has 5 spawn points on its edge, all marked from the start. Only the open ones send Grunts: 1 open at wave 1, 2 more at wave 4 and 2 more at wave 8 (`spawnSchedule` in `src/config.js`).
- An open spawn point shows a red **S** and a solid route with a length badge. The group that opens next shows a dim marker with its wave number and a **dashed** route as a warning. Later ones show only the marker. The line under the tray also announces new spawn points in the build phase.
- Each wave's Grunts are shared evenly between the open spawn points, and they all send at the same time.
- The block rule counts all 5 spawn points from the start, so none can be walled off, open or not.

## Working rules

- Each feature gets its own branch from an up-to-date `main`; `main` only holds approved work.
- The code is kept simple and commented.
