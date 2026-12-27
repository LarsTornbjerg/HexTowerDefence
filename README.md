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

## Main menu and modes (M5)

- The game opens on a **main menu** with two large buttons: **Play** (roguelike mode) and **Endless** (the game as it was: one map, endless waves). Each button starts a fresh run; nothing is saved.
- The mode is kept in `state.mode` (`'endless'` or `'roguelike'`).
- The small **Menu** button (top bar, far left) ends the run and returns to the menu, also in the middle of a wave. It does not ask first.
- The **Spawns** button is shown in endless mode only. **Restart** replays the current run in its own mode. **New map** starts a new run in the same mode. The **Coords** button is gone; in its place the **Speed** button shows the game speed (`Speed: 2×`) and cycles 1× → 2× → 4× → 1×. The game opens at 2× (`CONFIG.defaultSpeed`) and keeps the chosen speed across waves, stages and runs.
- `?seed=` in the address is used for the first run after opening the page; the address is cleared when you go back to the menu. The menu and run logic are in `src/run.js`.

## Roguelike stages (M6)

- **Play** runs a chain of **stages** of 5 waves each (`CONFIG.roguelike.stageWaves`). A stage is cleared when wave 5 (the boss wave) ends with the castle still standing, whether the boss was killed or reached the castle. Then the **pick screen** opens (see Roguelike picks below).
- Every stage is a **new map**. Its seed comes from the run seed: stage 1 uses the run seed itself (so `?seed=` gives the same first map), later stages add the stage number. The map is always made with 3 spawn points; stages 1 to 5 use the first 1, stages 6 to 10 the first 2 (a second spawn point appears after stage 5) and stage 11 and later all 3 (a third appears after stage 10; `CONFIG.roguelike.spawnStages` = [1, 6, 11]).
- **Every spawn point attacks in every wave**, all at once, with no rotation and no wave schedule. The wave's Grunts are split evenly; a boss wave sends 4 bosses shared between the spawn points, and the bonus wave sends one enemy from every spawn point (see Boss waves and Bonus wave; `pickAllSpawns` in `src/spawns.js`).
- Between stages the **castle HP is carried over and never healed**, and the wave number and the score keep counting (stage 2 starts at wave 6, a boss comes at 5, 10, 15 ...).
- **Difficulty per stage:** the number that sets a wave's size (4 + 2 x wave, `wave.baseCount`) and a Grunt's health growth (22% per wave in stage 1) **starts again at 1 in every stage**, so stage 2 begins with small, weak waves. Instead the Grunts get stronger with the **stage number**: the starting health is **12 in stage 1 and 1 more for every later stage** (12, 13, 14 ...), and the growth per wave is **22% in stage 1 and 2 points more for every later stage** (22%, 24%, 26% ...). **One wave covers two steps of that curve** (`CONFIG.roguelike.wavesMerged` = 2), so a 5-wave stage has the same difficulty as the earlier 10-wave stage: waves 1 to 4 are the old waves 1+2, 3+4, 5+6 and 7+8, with the Grunt count of both added together (14, 22, 30, 38) and the average Grunt health of the two, so the total health is the same. The boss (wave 5) has the health of the old wave 10 (10 x a Grunt). All enemy health in Play mode is multiplied by `CONFIG.roguelike.healthMultiplier`, the difficulty dial (now 0.6; it was 2): a stage 1 boss has about 431 health and stage 3 wave 4 is 38 Grunts of about 38 health. The bonus picks compare with the boss's health, so they follow along. The numbers are `gruntStartHp`, `gruntStartHpPerStage`, `gruntWaveGrowth` and `gruntWaveGrowthPerStage` in `CONFIG.roguelike`. Endless mode is unchanged (30 health, 14% per wave). The towers, the tray and the tower levels reset: an empty map and **3 starting towers** (`CONFIG.roguelike.startingTowers`) drawn from the draw pool. **3 towers** are drawn after every wave (`CONFIG.roguelike.towersPerWave`), so 15 towers by the boss; the **Towers per wave** pick card adds 1 to that, up to 4 extra (`maxExtraTowers`). Endless mode starts with 2 and draws 2. The towers drawn after each wave come from the run's **draw pool**, which starts as Arrow 100% (`CONFIG.roguelike.startPool`, kept in `state.pool` and carried to the next stage), so only Arrow towers come until the first pick changes the pool. Endless mode keeps the fixed mix.
- The top bar shows **Stage N · Wave W**, and the game over box adds **Stages cleared**. **Restart** replays the run from stage 1 with the same maps. The stage logic is in `src/run.js` (`nextStage`, `stageSeed`) and `stageEnded` in `src/combat.js`; tests are in `src/stages.test.js`.

## Roguelike picks (M7)

- After every cleared stage the **pick screen** shows **3 different options** and the player taps one; there is no skip and no reroll. The next stage starts at once.
- Two kinds of option: **a new tower** joins the draw pool at 10%, or **a tower already in the pool** gains 10 percentage points (never above 100%). The other types share what is left in proportion, so the pool always adds up to exactly 100 (whole per cents, rounded with the largest remainder; a type that would round to 0% leaves the pool). Example: Mortar, then Stun, then Mortar again gives Arrow 72%, Mortar 19%, Stun 9%.
- **Tower variants are off:** only Arrow is in `CONFIG.roguelike.pickTypes`, so Mortar, Buffing, Stun, Lure and Water are never offered and never drawn in Play mode (add their ids to bring them back). Endless mode keeps its fixed mix.
- **Tower damage** card: all towers do 10% more damage for the rest of the run (`damageStep`). The picks add up (Arrow 10, 11, 12 ...), with no limit.
- **Checkpoint** card: every later map starts with one more checkpoint, up to 3 extra, so at most 4 (`maxExtraCheckpoints`). If the enemy's checkpoint ability is switched on again, check the speed of the route search: it tries every order of the checkpoints.
- The options are drawn from the run seed and the stage number, so the same run with the same picks always gets the same offers (Restart replays them). The starting towers of a new stage and the towers after each wave are drawn from the pool.
- Each option shows the tower, the change in its chance (for example Mortar 0% -> 10%) and the current pool under the options. The logic is in `src/picks.js` (pool, offers) and `choosePick` in `src/run.js`; tests are in `src/picks.test.js`.

## Tall Play maps and scrolling

- Play maps are **7 columns by 18 rows** (`CONFIG.roguelike.mapRows`); Endless maps stay 7 by 12. The screen shows 12 rows (`CONFIG.mapRows`) at the same tile size, and the rest is scrolled to.
- A tall map holds the same number of buff, water and lava tiles as a short one. Its starting route is 16 to 30 steps (`roguelike.pathSteps`).
- **Scroll** by dragging the map (not a tower) or with the mouse wheel. Holding a dragged tower near the top or bottom edge scrolls too. A thin bar on the right shows where you are. The camera never moves on its own during a wave.
- Every new Play map (new stage, **New map**, **Restart**) **appears row by row** from the enemy spawns down to the castle with the camera following, in about 2 seconds. A tap skips it (`reveal` in `src/config.js`).
- The timing of the reveal is in `src/reveal.js`, the scrolling in `computeLayout` and `setScroll` in `src/render.js`; tests are in `src/tall-map.test.js`.

## The castle

- Every map starts with the castle already on it, **as far from the spawn points as possible**: the tile where the nearest spawn point has the longest way to it. It needs grass, with no water or lava next to it (rock is fine).
- The castle never moves. A spawn point added during a stage does not move it either.
- The rule is `withFarthestCastle` in `src/generator.js`; tests are in `src/castle.test.js`.

## Playing the maze (M1)

- Every map comes from a seed. Open `http://localhost:5173/?seed=ABC123` to get the same map every time; without `?seed=` a random one is made and put in the address. The **New map** button makes a fresh one.
- Every tower in stock is its own tile in the tray (bottom bar, left), showing its type. Drag one onto a normal or buff tile. Drag a placed tower to move it, or drag it back onto the bottom bar to take it off. Tap a placed tower to see its range.
- Towers are walls: a drop that would leave no route to the castle is refused with "Path blocked".
- The white line is the enemies' route; the badge on it is its length in time units.

## Playing a wave (M2)

- Press **Start** (small button, bottom right) to leave the build phase. Grunts leave the red spawn point, follow the route and hurt the castle (20 HP, 1 per Grunt). Your towers shoot the Grunt furthest along its route.
- Towers are locked during a wave and the tray is greyed out. Tapping a tower still shows its range.
- During a wave the big button becomes a **Speed** toggle (1× / 2× / 4×).
- When every Grunt is dead or has arrived, you get 2 towers and the build phase starts again. The top line shows the wave, the castle HP and the towers in stock.
- When the castle reaches 0 HP the game is over and shows the waves survived. **Restart** replays the same map; **New map** (top bar) makes a different one.
- The fight rules are in `src/combat.js`, and all its numbers (HP, speed, damage, wave size) are in `src/config.js`.

## Spawn points (M3, rebalanced)

- The map has 3 spawn points, all in the top 3 rows of the map and all marked from the start. In each wave only some of them send Grunts, and which ones changes from wave to wave.
- Wave 1 always uses the first spawn point. After that the choice is random but comes from the map's seed, and it is never the same as the wave before. **Restart** replays the same order.
- Waves 1-5: 1 spawn point attacks. Waves 6-11: 2 at once. Wave 12 and later: all 3 (`spawnSchedule` in `src/config.js`).
- The spawn points that attack this wave show a bright red **S** and a bright white route with a length badge. The idle ones are dim, with a thinner grey route that is always drawn underneath the white one. The build phase shows who attacks next, so you can shape the maze for it. The line under the tray warns when more spawn points will attack at once.
- Each wave's Grunts are shared evenly between the attacking spawn points, and they all send at the same time.
- The block rule counts all 3 spawn points, attacking or not, so none can be walled off.

## Boss waves

- In Endless mode every 10th wave (10, 20, 30 ...) is the **boss and nothing else, split into 4** (`boss.parts`): 4 bosses, each with a quarter of the boss health, coming one after another. Each is drawn as a big angry smiley with a wide health bar. Only one spawn point sends them (one is active in a boss wave); the wave after goes back to the normal schedule. In roguelike mode the boss is the last wave of every stage (5, 10, 15 ...) and the 4 bosses are **shared between the spawn points** (three spawn points: 2 + 1 + 1). Each boss that arrives costs 3 castle HP (`boss.castleDamage`), so 12 if all 4 get through.
- The boss walks the same route as a Grunt. Towers, Stun, Water slow, Frost, Lure, water and lava all work on it as on a Grunt. It is tuned in `boss` in `src/config.js`: health = 10 x a Grunt's health at that wave, the same walking speed as a Grunt (`speed` 1), and each of the 4 takes 3 castle HP if it arrives (a Grunt takes 1).
- The line under the tray warns in the wave before ("Next wave: a boss!") and during the boss wave.

## Bonus wave

- Right after every boss wave comes a **bonus wave**: ONE enemy that cannot be killed and does no damage to the castle. It **starts by itself** (no build phase, no Start button) and **the whole game runs at 16x speed until it is over** (`bonus.gameSpeed` in `src/config.js`; the speed button does not show it and keeps your 1x, 2x or 4x, which counts again afterwards).
- It is drawn as a teal target with the damage your towers have dealt to it written above it. It walks the route at half a Grunt's speed (`bonus.speed`) and disappears at the castle. Stun and slow work on it; lava does not hurt it.
- In roguelike mode **every spawn point sends one bonus enemy** and the damage done to all of them is added into one total (the picks go by that total). Endless mode sends one.
- In roguelike mode a **progress bar** over the tray fills up towards the next pick. When a pick is earned it shows full for a moment and then starts over (`updateBonusBar` in `src/main.js`, `bonus.barFullTime` in the config).
- Stun, Frost, Water slow and speed tiles work on the bonus enemy as on any other enemy.
- It is not a numbered wave: the wave counter and the score do not change. Because there is no build phase, the tower draw after the boss wave (endless mode, 2 towers) happens when the bonus wave is over. In roguelike mode the stage is cleared after the bonus wave and the damage is shown in the stage-cleared box.
- Only the damage total is kept, for now (`state.bonusDamage`, the latest bonus wave). Meta game elements around it come later.

## Enemy abilities (roguelike)

**Turned off for now** (`enemyAbilities.pool` is empty): the enemy does nothing after a wave. What follows is how they work when switched on. The checkpoint every Play map starts with is still there, at least 4 tiles from the route when there is room.

- When a wave ends and the stage is not over (not after the boss wave), the enemy uses **one ability** from a pool, picked at random from the map seed and the wave number (the same seed gives the same abilities). The line under the tray says what it did. Everything lasts until the stage ends; the next stage has a new map. An ability with no room left is left out of the draw. There are four abilities, but **for now the pool holds only the checkpoint**, to try it out (`enemyAbilities.pool`; the full pool is `['burn', 'spawn', 'speed', 'checkpoint']`). The code is `src/abilities.js`, the numbers are `enemyAbilities` in `src/config.js`, tests are in `src/abilities.test.js` and `src/checkpoint.test.js`.
- **Burn:** 5 random grass tiles with no tower on them turn **burnt** (very dark green). No towers can be built there; Grunts walk over them like grass. Tapping one says so.
- **New spawn point:** a new spawn point is placed by the map's own rules (`pickNewSpawn` in `src/generator.js`): on the edge in the top half, on grass, not next to rock, water or lava, 7 tiles from the castle, 4 from the other spawn points, with a route to the castle, and not under a tower. It attacks from the next wave and the Grunts are shared evenly.
- **Speed tiles:** 2 random grass tiles with no tower become **speed tiles** (pink with a lightning bolt, no towers). An enemy that steps on one walks 100% faster for 2 game seconds (`speed.boost`, `speed.duration`), so the same distance at every game speed, once per tile; the boss and the bonus enemy are boosted too. Grunts detour to a speed tile only when that gets them to the castle sooner: the normal route is compared with routes over one or more speed tiles, counting the boost (`quickestRoute` in `src/pathing.js`). On plain grass that is worth one extra step; more when the boost is used on water or lava. Lure towers still pull as before. A boosted enemy has a pink outline.
- **Checkpoint:** 1 random grass tile with no tower becomes a **checkpoint** (orange, no towers and no castle on it). **Every enemy must walk over every checkpoint** before it goes to the castle, bosses and bonus enemies included; they add up, so there are 4 by the boss wave. It is placed at least 2 tiles from every enemy route at that moment (`checkpoint.minRouteDistance`), so never next to a route or another checkpoint; if no tile is that far away, the farthest one is used. It is always a tile that the enemies can reach, and towers or the castle cannot close it off ("Path blocked"). Enemies do not walk through the castle to get to one.
- **Checkpoint from the start:** every new Play map already has one checkpoint (`enemyAbilities.checkpoint.atStart`), placed at least 4 tiles from the route (`minRouteDistance`), or as far as the map allows.
- **Order button (debug, roguelike only):** switches the order in which checkpoints are visited, in the build phase only. **Order: short** (flags) gives each spawn point the quickest trip over all of them; **Order: 1-2-3** (numbers) visits them in the order they appeared (`checkpoint.order`, `checkpointOrders` in `src/pathing.js`).

## Lava

- Lava damages every enemy (Grunt or boss) standing on it: `lava.damagePerSecond` in `src/config.js` (10) for every second at a Grunt's speed. The damage is scaled by the enemy's walking speed, so one lava tile deals the same damage at any speed (an enemy half as fast takes half as much per second but stands there twice as long). A Grunt crosses a lava tile in 1 second; a slowed or stunned enemy stands longer and takes more.

## Number of spawn points

- The **Spawns** button in the top bar steps through 1, 2 and 3 spawn points. It keeps the map (same seed, same terrain, same first spawn points) and restarts from wave 1, so you can compare. **New map** keeps the chosen number. The number is in the address too (`?seed=ABC123&spawns=2`).
- A map is always made with 3 spawn points; fewer just uses the first ones (`spread.count` in `src/config.js` is the most there can be: the most the settings are tested with). The schedule (1 attacking at once, 2 from wave 6, 3 from wave 12) is capped at the number of spawn points, and the "more spawn points attack" warning only shows when there really are more.

## Balance (after the first playtest)

- You start with 2 towers (2 more after each wave).
- Water and lava are rare now (about 3-4 and 2-3 tiles) but hit harder: water takes 2 seconds to cross (half speed; it was 3 for a while), and lava hurts (see Lava below).

## Tower variants (M4)

- There are seven tower types, all defined in `towerTypes` in `src/config.js` (a new type is a config entry plus a few lines of code). You start with 2 Arrow towers; when a wave ends, 2 towers are drawn at random (Arrow 35%, Mortar 20%, Buffing 15%, Stun 10%, Lure 10%, Water 10%; Frost is set to 0%, so it is never drawn, but the type still works). The draw comes from the map's seed, so Restart gives the same towers.
- Each type has its own shape, colour and letter, in the tray and on the map. Tap a tray tile, or drag or tap a tower on the map, to read what it does under the tray.

| Tower | Shape | What it does |
| --- | --- | --- |
| **A** Arrow | circle | 10 damage a second to the Grunt furthest along its route, range 2 |
| **M** Mortar | square | 20 damage to that Grunt and every Grunt within 1 tile of it, every 2 seconds, range 1 |
| **B** Buffing | hexagon | Arrow and Mortar towers on the 6 tiles around it do 25% more damage (they show a small gold **+**) |
| **F** Frost | diamond | Grunts within 2 tiles walk 40% slower (never drawn at the moment: weight 0) |
| **S** Stun | triangle | every 5 seconds, Grunts within 1 tile are stopped for 1 second (a stunned Grunt has a purple outline) |
| **L** Lure | star | never attacks. A route that comes within 3 tiles of it must first walk up to a tile next to it, then goes on to the castle |
| **W** Water | drop | 5 damage once a second (half an Arrow) to a Grunt and every Grunt within 1 tile of it, range 2. Every Grunt hit walks a third slower for 1.5 seconds (level 2: half, level 3: two thirds). Can only be built ON a water tile |

- Effects never stack: a tower gets only the strongest buff and a Grunt only the strongest slow, and a stun never extends a running stun. A buff tile gives every tower +1 range or radius (Buffing 2, Frost 3, Stun 2 on a buff tile).
- Buffing, Frost, Stun and Lure towers never attack, but they are walls like any tower.
- The Lure is a stop on the way with a pull zone (its tinted radius: 3 tiles). Each spawn point's cheapest route to the castle is checked: if it comes within the zone, the Grunts first walk to a tile NEXT to the Lure tower (the one that adds least to the trip), and from there take the cheapest way on, so they can be pulled by the next Lure tower too. A route that stays outside the zone is not bent, and a route that already passes right next to the tower counts as visited. A Lure tower that cannot be reached (walled in) is ignored. It never blocks anything, so it is allowed wherever a tower is. A buff tile does not widen it. Upgrading it (dropping another Lure on it) adds 1 to the zone (`radiusPerLevel`): level 2 is 4, level 3 is 5, so it pulls routes from further away, and they still walk right next to it. The route badge shows the real, longer length, and the Grunts walk at their normal speed.
- The Water tower is the only tower that can stand on water, and it is refused on any other tile ("A Water tower must be built on a water tile"). A map has 3 to 5 water tiles, so that is where it goes. It is a wall like any tower, so it can't close the last route. Moving it works the same way, and dropping a second Water tower on it is an upgrade as usual. The slow is on the Grunts it hits (they get a blue outline), not an aura: 1/3 at level 1, 1/2 at level 2 and 2/3 at level 3 (it was twice as strong, 2/3 at level 1, until a balance pass). `maxSlow` in `src/config.js` (90%) is still the ceiling for every slow.
- Selecting or dragging any tower tints every tile it reaches and outlines that area along the tile edges (blue for Arrow and Mortar, the tower's own colour for the others). Range is counted in tiles: a Grunt is in range when the tile it stands on is in the area (it changes tile halfway between two tile centres).

## Tower upgrades

- Every tower has a level from 1 to 3. To upgrade, drag a tower onto a placed tower **of the same type**: either one from the tray or one from the map. The tower you drag is used up and its level is added to the one underneath (a tower from the tray is level 1, so it adds 1; a level 2 tower from the map dropped on a level 1 tower makes level 3). Never above level 3. A level 3 tower refuses more ("Already level 3"), and so does a tower of another type.
- While you hover over a tower you can upgrade, a green message says "Upgrade to level N". Upgraded towers show one white dot per level (2 or 3 dots). Select a tower to read its level under the tray.
- Each level above 1 makes a tower 50% stronger (`levelBonus` in `src/config.js`): level 2 is x1.5 and level 3 is x2. That applies to damage (Arrow, Mortar), aura strength (Buffing +25% becomes 37.5% and 50%, Frost 40% becomes 60% and 80%) and Stun time (1 s becomes 1.5 s and 2 s). Range and radius do not grow (except the Lure tower, whose pull zone grows by 1 per level). A Buffing tower's bonus and a tower's own level multiply.
- An upgrade can never block a route. A map-to-map upgrade also frees the tile the dragged tower stood on, so it reshapes the maze.
- A moved tower keeps its level. An upgraded tower cannot be dragged back to the tray (the tray only remembers types, so the upgrade would be lost): the bar shows a message instead.

## Map generation (terrain)

- Each map is built from its seed in attempts (`seed#1`, `seed#2` ...); a candidate that breaks a rule is thrown away. Rock, water and lava start near the straight line from spawn to castle (to bend the route), then buff tiles are placed near the real route, and finally the other spawn points. Shares and sizes are in `generator` in `src/config.js`.
- A starting spawn point can be **anywhere in the top 3 rows** (`spread.startRows`), not only on the edge. Starting spawn points are at least 3 tiles apart (`startDistance`). The route the map is checked with must be at least 10 steps (`pathSteps`), from every starting spawn point.
- Play maps have 12 to 14 rock tiles (`roguelike.rockShare`), about as many as Endless maps (12 to 15). The **Rock tiles +3** pick card adds 3 to every later map, up to 9 extra (`rockStep`, `maxExtraRocks`).
- Rock comes in singles and pairs. Water, lava and buff are single tiles: each has only a 3% chance (`pairChance`) of being a touching pair, which happens on about 1 map in 4. Two tiles of the same terrain never touch otherwise, and a group of more than 2 is rejected.
- Buff tiles are rare: 4 or 5 per map (4-6% of the tiles), and at least 3 of them lie within 3 tiles of the starting route. They mostly keep off the edge of the map (`buffEdgeChance`), where they reach fewer tiles.
- The tiles next to every spawn point are plain ground or buff only: no rock, water or lava, so they can't be walled in or slowed down, and towers can be built there. Next to the castle there may be rock, but no water or lava.

## Working rules

- Each feature gets its own branch from an up-to-date `main`; `main` only holds approved work.
- The code is kept simple and commented.
