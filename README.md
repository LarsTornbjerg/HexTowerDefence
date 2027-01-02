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

## Main menu and characters

- The game opens on a **main menu**: pick a **character**, then press **Play**. A character decides what every map of the run starts with, besides the 12 to 14 rocks (`characters` in `src/config.js`):

| Character | Every map starts with |
| --- | --- |
| **Lava Lerry** | 3 lava tiles |
| **Water Waldo** | 3 water tiles |
| **Buff Bambi** | 3 buff tiles |
| **Chuck Checkpoint** | 1 checkpoint (locked until you first take a checkpoint card) |

- The "more tiles" cards can still add the tile types a character starts without. A "stronger" card only shows for a tile the map has.
- **Nothing is saved:** the unlocked and chosen character last until the page is reloaded.
- The small **Menu** button (top bar, far left) ends the run and returns to the menu, also in the middle of a wave. It does not ask first.
- **Restart** replays the current run with the same character. **New map** starts a new run with that character. The **Speed** button cycles 1× → 2× → 4× → 1×. The game opens at 2× (`CONFIG.defaultSpeed`).
- `?seed=` in the address is used for the first run after opening the page; the address is cleared when you go back to the menu. The menu and run logic are in `src/run.js`.

## Stages (M6)

- A run is a chain of **stages** of 5 waves each (`CONFIG.roguelike.stageWaves`). A stage is cleared when wave 5 ends with the castle still standing. Then the **pick screen** opens (see Roguelike picks below).
- Every stage is a **new map**. Its seed comes from the run seed: stage 1 uses the run seed itself (so `?seed=` gives the same first map), later stages add the stage number. The map is always made with 3 spawn points; stages 1 to 3 use the first 1, stages 4 to 10 the first 2 (the second is the booster's) and stage 11 and later all 3 (`CONFIG.roguelike.spawnStages` = [1, 4, 11]).
- **Every spawn point attacks in every wave**, all at once, with no rotation and no wave schedule. The wave's Grunts are split evenly; from wave 16 one spawn point sends a booster boss instead of Grunts (see Booster spawn), and the bonus wave sends one enemy from every spawn point (see Booster spawn and Bonus wave; `pickAllSpawns` in `src/spawns.js`).
- Between stages the **castle HP is carried over and never healed**, and the wave number and the score keep counting (stage 2 starts at wave 6, a stage ends at 5, 10, 15 ...).
- **Difficulty per stage:** a stage's waves have **14, 18, 22, 26 and 30 Grunts** (`wave.firstWaveGrunts`, `wave.perWaveGrunts`), one leaving each spawn every **0.5 s**. A wave's **total** health follows a curve of its own, and is shared between its Grunts and **rounded to a whole number**. Each wave covers two steps of the curve (`roguelike.wavesMerged`); a step is worth 4 + 2 x step Grunts (`wave.baseCount`, `wave.perWave`) of health start x (1 + growth) ^ (step - 1). The curve starts again in every stage; the starting health is **12 in stage 1 and 1 more for every later stage**, and the growth per step is **22% in stage 1 and 2 points more for every later stage**. All enemy health is multiplied by `roguelike.healthMultiplier` (now 0.72). In stage 1 the Grunts have 10, 18, 29, 46 and 72 health. A boss has 10 x the health of the last curve step of its wave (517 in stage 1 wave 5). The towers, the gold and the tower levels reset every stage.
- **Gold:** A stage starts with **15 gold** (`roguelike.income`) and every wave you survive adds 15 more; unspent gold is saved until the stage ends. An Arrow tower costs **5**, every other tower **10** (`cost` in `towerTypes`). The tray is a shop with one tile per unlocked tower and its price: drag it onto the map to build it (a tile you cannot pay for is faded). An upgrade costs another tower of that type, moving is free, and dragging a level 1 tower back to the tray sells it for its full price.
- The top bar shows **Stage N · Wave W**, and the game over box adds **Stages cleared**. **Restart** replays the run from stage 1 with the same maps. The stage logic is in `src/run.js` (`nextStage`, `stageSeed`) and `stageEnded` in `src/combat.js`; tests are in `src/stages.test.js`.

## Picks (M7)

The pick screen follows a cleared stage and shows 3 cards. A tap on a card takes it; there is no skip or reroll. The bonus wave can earn 2 or 3 picks.

The cards come from **three buckets**. Each time 3 cards are offered there is a **1% chance** (`roguelike.legendaryChance`) that they are **legendary** (purple glow): a normal card with **5 times** the effect, shown only when all 5 steps fit under its limit (so stronger buff, stronger water and rocks never are; with fewer than 3, normal cards fill in). Otherwise there is a **25% chance** (`roguelike.rareChance`) that they are **rare** ones (gold edge, "Rare!" in the heading):

- **Rare:** unlock **Mortar, Buffing or Stun** for the rest of the run, or **one more checkpoint** on every later map (up to 3), or a **double** tiles, income or damage card (+2 tiles, +4 income, +20% damage; only while both steps fit under the limit). All rare cards have the same chance, so a new tower is not guaranteed. When fewer than 3 rare cards are left, normal cards fill the other spots. A run starts with only Arrow (and with Chuck Checkpoint, one checkpoint). Lure, Water and Frost cannot be unlocked, so they are not in the game at the moment.
- **Normal:** one more buff, water or lava tile, a stronger one, more rocks, **income +2 gold** (no limit; stronger lava has no limit either) and **tower damage +10%** (no limit).

- The options are drawn from the run seed and the stage number, so the same run with the same picks always gets the same offers (Restart replays them).
- The gold and the income are shown next to the shop in the bottom bar.
- The logic is in `src/picks.js` (offers) and `choosePick` in `src/run.js`; buying and selling are in `src/towers.js`; tests are in `src/picks.test.js` and `src/economy.test.js`.

## Tall maps and scrolling

- Maps are **7 columns by 18 rows** (`CONFIG.roguelike.mapRows`). The screen shows 12 rows (`CONFIG.mapRows`) at the same tile size, and the rest is scrolled to.
- The starting route is 16 to 30 steps (`roguelike.pathSteps`).
- **Scroll** by dragging the map (not a tower) or with the mouse wheel. Holding a dragged tower near the top or bottom edge scrolls too. A thin bar on the right shows where you are. The camera never moves on its own during a wave.
- Every new map (new stage, **New map**, **Restart**) **appears row by row** from the enemy spawns down to the castle with the camera following, in about 2 seconds. A tap skips it (`reveal` in `src/config.js`).
- The timing of the reveal is in `src/reveal.js`, the scrolling in `computeLayout` and `setScroll` in `src/render.js`; tests are in `src/tall-map.test.js`.

## The castle

- Every map starts with the castle already on it, **as far from the spawn points as possible**: the tile where the nearest spawn point has the longest way to it. It needs grass, with no water or lava next to it (rock is fine).
- The castle never moves. A spawn point added during a stage does not move it either.
- The rule is `withFarthestCastle` in `src/generator.js`; tests are in `src/castle.test.js`.

## Playing the maze (M1)

- Every map comes from a seed. Open `http://localhost:5173/?seed=ABC123` to get the same map every time; without `?seed=` a random one is made and put in the address. The **New map** button makes a fresh one.
- The tray (bottom bar) is a shop with one tile per unlocked tower. Drag one onto a normal or buff tile. Drag a placed tower to move it, or drag it back onto the bottom bar to sell it. Tap a placed tower to see its range.
- Towers are walls: a drop that would leave no route to the castle is refused with "Path blocked".
- The white line is the enemies' route; the badge on it is its length in time units.

## Playing a wave (M2)

- Press **Start** (small button, bottom right) to leave the build phase. Grunts leave the red spawn points, follow the route and hurt the castle (20 HP, 1 per Grunt). Your towers shoot the Grunt furthest along its route.
- Towers are locked during a wave and the tray is greyed out. Tapping a tower still shows its range.
- When every Grunt is dead or has arrived, you get gold and the build phase starts again. The top line shows the stage, the wave and the castle HP.
- When the castle reaches 0 HP the game is over and shows the waves survived. **Restart** replays the same map; **New map** (top bar) makes a different one.
- The fight rules are in `src/combat.js`, and all its numbers (HP, speed, damage, wave size) are in `src/config.js`.

## Spawn points

- A map is made with 3 spawn points in the top 3 rows. Stages 1 to 3 use 1 of them, stages 4 to 10 use 2 and later stages all 3, and **every one of them attacks in every wave**.
- The wave's Grunts are shared evenly between them, and they all send at the same time.
- The block rule counts every spawn point in use, so none can be walled off.

## Booster spawn

- The second spawn point (a **green** portal, on the map from **stage 4**) sends no Grunts. From **wave 16** (the first wave of stage 4) it sends **one boss** in every wave, and all the Grunts come from the other spawn points (`booster` in `src/config.js`). So stages 4 to 10 have 1 Grunt spawn and the booster, and from stage 11 there are 2 Grunt spawns and the booster.
- The booster walks at **0.75** of a Grunt's speed. **Every game second** it sends a wave over its own tile and the 6 around it: Grunts there walk **50% faster for 2 seconds**. Boosts do not add up, it does not boost itself, and while it is stunned it boosts nobody.
- It has **5 times the health of a Grunt** in the same wave, in every wave (`booster.gruntsWorth`), and costs 3 castle HP if it arrives. Towers, Stun, water and lava work on it as on a Grunt.
- The build phase of wave 5 warns: "Last wave of the stage: the hardest one!"

## Bonus wave

- Right after wave 5 of every stage comes a **bonus wave**: one enemy from every spawn point, that cannot be killed and does no damage to the castle. It **starts by itself** (no build phase, no Start button) and **the whole game runs at 16x speed until it is over** (`bonus.gameSpeed` in `src/config.js`; the speed button does not show it and keeps your 1x, 2x or 4x, which counts again afterwards).
- It is drawn as a teal target with the damage your towers have dealt to it written above it. It walks the route at half a Grunt's speed (`bonus.speed`) and disappears at the castle. Stun and slow work on it; lava does not hurt it.
- The damage done to all of them is added into one total, and the picks go by that total. A **progress bar** over the tray fills up towards the next pick. When a pick is earned it shows full for a moment and then starts over (`updateBonusBar` in `src/main.js`, `bonus.barFullTime` in the config).
- Stun, Frost, Water slow and speed tiles work on the bonus enemy as on any other enemy.
- It is not a numbered wave: the wave counter and the score do not change. The stage is cleared after the bonus wave and the damage is shown in the stage-cleared box.
- Only the damage total is kept, for now (`state.bonusDamage`, the latest bonus wave). Meta game elements around it come later.

## Enemy abilities

**Turned off for now** (`enemyAbilities.pool` is empty): the enemy does nothing after a wave. What follows is how they work when switched on. Maps start with no checkpoint (except with Chuck Checkpoint); the rare checkpoint card adds them.

- When a wave ends and the stage is not over (not after the boss wave), the enemy uses **one ability** from a pool, picked at random from the map seed and the wave number (the same seed gives the same abilities). The line under the tray says what it did. Everything lasts until the stage ends; the next stage has a new map. An ability with no room left is left out of the draw. There are four abilities, but **for now the pool holds only the checkpoint**, to try it out (`enemyAbilities.pool`; the full pool is `['burn', 'spawn', 'speed', 'checkpoint']`). The code is `src/abilities.js`, the numbers are `enemyAbilities` in `src/config.js`, tests are in `src/abilities.test.js` and `src/checkpoint.test.js`.
- **Burn:** 5 random grass tiles with no tower on them turn **burnt** (very dark green). No towers can be built there; Grunts walk over them like grass. Tapping one says so.
- **New spawn point:** a new spawn point is placed by the map's own rules (`pickNewSpawn` in `src/generator.js`): on the edge in the top half, on grass, not next to rock, water or lava, 7 tiles from the castle, 4 from the other spawn points, with a route to the castle, and not under a tower. It attacks from the next wave and the Grunts are shared evenly.
- **Speed tiles:** 2 random grass tiles with no tower become **speed tiles** (pink with a lightning bolt, no towers). An enemy that steps on one walks 100% faster for 2 game seconds (`speed.boost`, `speed.duration`), so the same distance at every game speed, once per tile; the boss and the bonus enemy are boosted too. Grunts detour to a speed tile only when that gets them to the castle sooner: the normal route is compared with routes over one or more speed tiles, counting the boost (`quickestRoute` in `src/pathing.js`). On plain grass that is worth one extra step; more when the boost is used on water or lava. Lure towers still pull as before. A boosted enemy has a pink outline.
- **Checkpoint:** 1 random grass tile with no tower becomes a **checkpoint** (orange, no towers and no castle on it). **Every enemy must walk over every checkpoint** before it goes to the castle, bosses and bonus enemies included; they add up, so there are 4 by the boss wave. It is placed at least 2 tiles from every enemy route at that moment (`checkpoint.minRouteDistance`), so never next to a route or another checkpoint; if no tile is that far away, the farthest one is used. It is always a tile that the enemies can reach, and towers or the castle cannot close it off ("Path blocked"). Enemies do not walk through the castle to get to one.
- **Checkpoint from the start:** Chuck Checkpoint's maps and the checkpoint card put checkpoints on every new map, placed at least 4 tiles from the route (`minRouteDistance`), or as far as the map allows.
- **Order button (debug):** switches the order in which checkpoints are visited, in the build phase only. **Order: short** (flags) gives each spawn point the quickest trip over all of them; **Order: 1-2-3** (numbers) visits them in the order they appeared (`checkpoint.order`, `checkpointOrders` in `src/pathing.js`).

## Lava

- Lava damages every enemy (Grunt or boss) standing on it: `lava.damagePerSecond` in `src/config.js` (12; each stronger-lava level adds 12) for every second at a Grunt's speed. The damage is scaled by the enemy's walking speed, so one lava tile deals the same damage at any speed (an enemy half as fast takes half as much per second but stands there twice as long). A Grunt crosses a lava tile in 1 second; a slowed or stunned enemy stands longer and takes more.

## Balance

- Water takes 2 seconds to cross (half speed), and lava hurts (see Lava below).

## Tower variants (M4)

- There are seven tower types, all defined in `towerTypes` in `src/config.js` (a new type is a config entry plus a few lines of code). A run can use Arrow, and unlock Mortar, Buffing and Stun; Frost, Lure and Water are in the code and tested but cannot be unlocked.
- Each type has its own shape, colour and letter, in the tray and on the map. Tap a tray tile, or drag or tap a tower on the map, to read what it does under the tray.

| Tower | Shape | What it does |
| --- | --- | --- |
| **A** Arrow | circle | 10 damage a second to the Grunt furthest along its route, range 2 |
| **M** Mortar | square | 20 damage to that Grunt and every Grunt within 1 tile of it, every 2 seconds, range 1 |
| **B** Buffing | hexagon | Towers on the 6 tiles around it attack 100% faster, and Stun towers pulse that much more often (they show a small gold **+**) |
| **F** Frost | diamond | Grunts within 2 tiles walk 40% slower |
| **S** Stun | triangle | every 5 seconds, Grunts within 1 tile are stopped for 1 second (a stunned Grunt has a purple outline) |
| **L** Lure | star | never attacks. A route that comes within 3 tiles of it must first walk up to a tile next to it, then goes on to the castle |
| **W** Water | drop | 5 damage once a second (half an Arrow) to a Grunt and every Grunt within 1 tile of it, range 2. Every Grunt hit walks a third slower for 1.5 seconds (level 2: half, level 3: two thirds). Can only be built ON a water tile |

- Effects never stack: a tower gets only the strongest Buffing tower (a buff tile's speed multiplies with it) and a Grunt only the strongest slow, and a stun never extends a running stun. A buff tile gives every tower +1 range or radius (Buffing 2, Frost 3, Stun 2 on a buff tile) and makes it **attack 50% faster** (`tower.buffSpeedBonus`): an Arrow shoots 1.5 times a second, a Mortar every 1.33 seconds and a Stun tower pulses every 3.33 seconds. Stronger-buff cards add only range.
- Buffing, Frost, Stun and Lure towers never attack, but they are walls like any tower.
- The Lure is a stop on the way with a pull zone (its tinted radius: 3 tiles). Each spawn point's cheapest route to the castle is checked: if it comes within the zone, the Grunts first walk to a tile NEXT to the Lure tower (the one that adds least to the trip), and from there take the cheapest way on, so they can be pulled by the next Lure tower too. A route that stays outside the zone is not bent, and a route that already passes right next to the tower counts as visited. A Lure tower that cannot be reached (walled in) is ignored. It never blocks anything, so it is allowed wherever a tower is. A buff tile does not widen it. Upgrading it (dropping another Lure on it) adds 1 to the zone (`radiusPerLevel`): level 2 is 4, level 3 is 5, so it pulls routes from further away, and they still walk right next to it. The route badge shows the real, longer length, and the Grunts walk at their normal speed.
- The Water tower is the only tower that can stand on water, and it is refused on any other tile ("A Water tower must be built on a water tile"). It goes on the water tiles of the map. It is a wall like any tower, so it can't close the last route. Moving it works the same way, and dropping a second Water tower on it is an upgrade as usual. The slow is on the Grunts it hits (they get a blue outline), not an aura: 1/3 at level 1, 1/2 at level 2 and 2/3 at level 3 (it was twice as strong, 2/3 at level 1, until a balance pass). `maxSlow` in `src/config.js` (90%) is still the ceiling for every slow.
- Selecting or dragging any tower tints every tile it reaches and outlines that area along the tile edges (blue for Arrow and Mortar, the tower's own colour for the others). Range is counted in tiles: a Grunt is in range when the tile it stands on is in the area (it changes tile halfway between two tile centres).

## Tower upgrades

- Every tower has a level from 1 to 3. To upgrade, drag a tower onto a placed tower **of the same type**: either one from the tray or one from the map. The tower you drag is used up and its level is added to the one underneath (a tower from the tray is level 1, so it adds 1; a level 2 tower from the map dropped on a level 1 tower makes level 3). Never above level 3. A level 3 tower refuses more ("Already level 3"), and so does a tower of another type.
- While you hover over a tower you can upgrade, a green message says "Upgrade to level N". Upgraded towers show one white dot per level (2 or 3 dots). Select a tower to read its level under the tray.
- Each level above 1 makes a tower 50% stronger (`levelBonus` in `src/config.js`): level 2 is x1.5 and level 3 is x2. That applies to damage (Arrow, Mortar), aura strength (the Buffing tower's speed grows by the full 100% per level: 100%, 200%, 300%; Frost 40% becomes 60% and 80%) and Stun time (1 s becomes 1.5 s and 2 s). Range and radius do not grow (except the Lure tower, whose pull zone grows by 1 per level). A Buffing tower's speed and a tower's own level multiply.
- An upgrade can never block a route. A map-to-map upgrade also frees the tile the dragged tower stood on, so it reshapes the maze.
- A moved tower keeps its level. An upgraded tower cannot be sold: the bar shows a message instead.

## Map generation (terrain)

- Each map is built from its seed in attempts (`seed#1`, `seed#2` ...); a candidate that breaks a rule is thrown away. About half of the rock, water and lava clusters start near the straight line from spawn to castle (`lineBias`, to bend the route), spread at least 3 tiles apart when there is room (`spacing`), then buff tiles are placed near the real route, and finally the other spawn points. Shares and sizes are in `generator` in `src/config.js`.
- A starting spawn point can be **anywhere in the top 3 rows** (`spread.startRows`), not only on the edge. Starting spawn points are at least 3 tiles apart (`startDistance`). The route the map is checked with must be at least 10 steps (`pathSteps`), from every starting spawn point.
- Maps have 12 to 14 rock tiles (`roguelike.rockShare`). The **Rock tiles +3** pick card adds 3 to every later map, up to 9 extra (`rockStep`, `maxExtraRocks`).
- Rock comes in singles and pairs. Water, lava and buff are single tiles: each has only a 3% chance (`pairChance`) of being a touching pair, which happens on about 1 map in 4. Two tiles of the same terrain never touch otherwise, and a group of more than 2 is rejected.
- The number of buff, water and lava tiles comes from the character and the pick cards. Rock, water, lava and buff mostly keep off the edge of the map (`edgeChance`, 10% may go anywhere).
- The tiles next to every spawn point are plain ground or buff only: no rock, water or lava, so they can't be walled in or slowed down, and towers can be built there. Next to the castle there may be rock, but no water or lava.

## Working rules

- Each feature gets its own branch from an up-to-date `main`; `main` only holds approved work.
- The code is kept simple and commented.
