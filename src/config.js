// config.js - the ONE place for tuning numbers.
// Change a number here and the whole game follows; no need to hunt through the code.
// (Later milestones add health growth, spawn waves and so on.)

export const CONFIG = {
  // --- Map size (GDD: 7 columns by 12 rows = 84 tiles) ---
  // mapRows is also how many rows fit on the screen: a taller map (roguelike.mapRows) scrolls.
  mapCols: 7,
  mapRows: 12,

  // --- Screen scaling ---
  // GDD: each hex is at least 40 px wide on a 360 px wide phone.
  // We only log a warning if the hexes get smaller than this.
  minHexWidth: 40,
  // Empty space around the map, in pixels
  mapMargin: 4,

  // --- Terrain (GDD: Terrain table) ---
  // The cost for an enemy to ENTER a tile, in "time units". Enemies take the cheapest route.
  // Infinity = impassable. (Water costs as much as the time it takes to cross it. Lava is 1 for
  // the step + 3 "avoidance penalty".)
  terrainCost: {
    normal: 1,
    buff: 1,
    water: 2,
    lava: 4,
    rock: Infinity,
    burnt: 1, // burnt grass (an enemy ability): walked like grass
    speed: 1, // speed tile (an enemy ability): walked like grass (Grunts detour to it when that pays off, see pathing.js)
    checkpoint: 1, // checkpoint (an enemy ability): walked like grass, but every enemy MUST visit it
  },

  // --- Map generation (GDD: Hex grid, map and castle). All numbers are first guesses. ---
  generator: {
    // How many times we try a new layout for one seed before giving up
    maxAttempts: 2000,
    // Share of the whole map for each terrain: [lowest, highest]
    // (Balance pass: water and lava are rare now, about 3 to 4 tiles each, but hit much harder.)
    share: {
      rock: [0.14, 0.18], // 12 to 15 tiles (a few more rocks, scattered as singles and pairs)
      water: [0.03, 0.05],
      lava: [0.02, 0.04],
      buff: [0.04, 0.06], // 4 to 5 tiles (fewer buff tiles: they were too common at 8-10%)
    },
    // Size of one cluster of rock: [smallest, biggest] number of tiles (scattered singles and pairs)
    clusterSize: {
      rock: [1, 2],
    },
    // Water, lava and buff are single tiles. Each one has this chance (0 to 1) of becoming a pair
    // of two touching tiles instead. Apart from those rare pairs, two tiles of the same terrain
    // never touch (that goes for rock too).
    pairChance: {
      water: 0.03,
      lava: 0.03,
      buff: 0.03,
    },
    // Without help, random rocks rarely make the route long enough. So each rock, water and
    // lava cluster starts near the direct line from spawn to castle with this chance (0 to 1),
    // and "near" means within `lineWidth` tiles of that line.
    lineBias: 0.5,
    lineWidth: 1,
    // The cheapest route from the first spawn must take this many steps: [fewest, most].
    // The other starting spawn points need at least the fewest too.
    pathSteps: [10, 20],
    // At least this many tiles must be buildable (normal or buff, not castle or spawn)
    minBuildable: 40,
    // At least `count` buff tiles must lie within `distance` tiles of the starting route
    buffNearPath: { count: 3, distance: 3 },
    // Special tiles (rock, water, lava, buff) are normally placed away from the edge of the map.
    // With this chance (0 to 1) one may go anywhere, the edge included.
    edgeChance: 0.1,
    // Rock, water and lava are spread out: each one is placed at least this many tiles from the
    // others when there is room (3 = two other tiles in between), else as far as there is room for.
    spacing: 3,
    // (Rock, water and lava are never placed on a tile that touches the castle or a spawn point: see generator.js)
    // The map has `count` spawn points in total (the first one included). Those the map starts
    // with may be anywhere in the top `startRows` rows, at least `startDistance` tiles from each
    // other. (With 4 tiles apart, three of them hardly fit in 3 rows and always took the same
    // columns.) A spawn point added later (the enemy ability) goes on the map edge in rows 0 to
    // `lastRow`, at least `minDistance` tiles from the others. All of them are at least
    // `minCastleDistance` tiles from the castle the map is built around.
    // `tries` = how many times we pick new places before we give the terrain up.
    // `spawnSchedule` (below) says how many of them send Grunts in each wave.
    // `count` is also the MOST spawn points the player can choose with the "Spawns" button: a map
    // is always made with `count` of them, and a smaller choice just uses the first ones (so the
    // terrain stays the same).
    spread: { count: 3, startRows: 3, startDistance: 3, lastRow: 5, minDistance: 4, minCastleDistance: 7, tries: 40 },
  },

  // --- Characters (the player picks one on the main menu) ---
  // `tiles` = how many buff, water and lava tiles every map of the run has to begin with (rock has
  // its own share, roguelike.rockShare). `checkpoints` = checkpoints every map has from the start.
  // A tile type a character starts without can still be added by the "more tiles" picks.
  // `locked` = cannot be chosen until the player has taken a checkpoint card in this visit
  // (nothing is saved, so reloading the page locks it again).
  characters: {
    lerry: { name: 'Lava Lerry', tiles: { buff: 0, water: 0, lava: 3 }, checkpoints: 0, description: 'Starts with 3 lava tiles.' },
    waldo: { name: 'Water Waldo', tiles: { buff: 0, water: 3, lava: 0 }, checkpoints: 0, description: 'Starts with 3 water tiles.' },
    bambi: { name: 'Buff Bambi', tiles: { buff: 3, water: 0, lava: 0 }, checkpoints: 0, description: 'Starts with 3 buff tiles.' },
    chuck: { name: 'Chuck Checkpoint', tiles: { buff: 0, water: 0, lava: 0 }, checkpoints: 1, locked: true, description: 'Starts with a checkpoint.' },
  },

  // --- The run (GDD: Meta game) ---
  // A run is a chain of stages. A stage is `stageWaves` waves long and ends when its last wave
  // ends with the castle still standing.
  // There is a gold economy: the player starts a stage with `income` gold, gets `income` more when
  // a wave ends, and pays a tower's `cost` (towerTypes below) to build it. 15 gold = 3 Arrow towers.
  // `spawnStages` = the first stage that uses 1, 2 and 3 spawn points: [1, 4, 11] means 1 spawn
  // point in stages 1 to 3, 2 from stage 4 and 3 from stage 11. The second one is the booster's
  // (see booster below).
  // Difficulty: the wave number that sets a wave's size and a Grunt's health starts again at 1 in
  // every stage. A Grunt's health in wave w of stage s is
  //   (gruntStartHp + gruntStartHpPerStage x (s - 1)) x (1 + growth) ^ (w - 1)
  // where growth = gruntWaveGrowth + gruntWaveGrowthPerStage x (s - 1), all times healthMultiplier.
  // So the start is 12, 13, 14 ... and the growth per wave is 22%, 24%, 26% ... The boss follows
  // (10 x a Grunt).
  roguelike: {
    // Play maps are half as tall again as the screen, and the player scrolls up and down.
    mapRows: 18,
    // ...so the starting route must be longer than generator.pathSteps: [fewest, most] steps
    pathSteps: [16, 30],

    // Rock tiles, as a share of a 12-row map: [lowest, highest]. 12 to 14 tiles. A taller map gets the same number of tiles.
    rockShare: [0.14, 0.17],

    stageWaves: 5,
    income: 15, // gold at the start of a stage, and again after every wave
    // One wave of a stage stands for this many steps of the old difficulty curve (the one with
    // 10 waves per stage): its Grunt count is the sum of those waves' counts, and its Grunt health
    // is their average, so the total health is the same as before. With 2, waves 1 to 4 are the old
    // waves 1+2, 3+4, 5+6 and 7+8, and the boss (wave 5) has the health of the old wave 10.
    wavesMerged: 2,
    spawnStages: [1, 4, 11],
    // All enemy health in this mode (Grunts and bosses) is multiplied by this: the difficulty
    // dial. 1 = the numbers below as they are, 2 = twice as strong.
    healthMultiplier: 0.72,
    gruntStartHp: 12,
    gruntStartHpPerStage: 1,
    gruntWaveGrowth: 0.22,
    gruntWaveGrowthPerStage: 0.02,
    // The pick after each stage: `offers` different cards are shown and the player takes one.
    offers: 3,
    // The cards come from three buckets. Every time cards are offered there is a `legendaryChance`
    // (0 to 1) that they come from the LEGENDARY bucket: a normal card with `legendarySteps` times
    // the effect, offered only when all those steps fit under the limit. Otherwise there is a
    // `rareChance` that they come from the RARE bucket instead of the normal one: a new tower type to unlock
    // (the still locked `unlockTypes`), one more checkpoint, or a DOUBLE card
    // (two steps at once: tiles, income or tower damage only, and only while both steps fit). All rare cards have the
    // same chance. When the rare bucket has fewer than `offers` cards left, normal cards fill the other spots. A run starts with `startTowers`
    // unlocked. (Lure, Water and Frost cannot be unlocked, so they are not in the game at the moment.)
    startTowers: ['arrow'],
    rareChance: 0.25,
    legendaryChance: 0.01,
    legendarySteps: 5,
    unlockTypes: ['mortar', 'buffing', 'stun'],
    // Terrain picks (the pick screen also offers these, mixed in with the towers above).
    // Each character says how many buff, water and lava tiles a run starts with (see characters
    // above; rock has its own share, rockShare). A "more tiles" pick adds `tileStep`
    // to one of the three counts for all later stages, up to `maxTiles` (so the map generator
    // always has room). A "stronger" pick raises the strength of one terrain by one level, up to
    // `maxBoost` levels (lava has no limit), and adds `boostStep` of that terrain for every level:
    //   buff  = extra tiles of range for a tower on a buff tile (on top of tower.buffRangeBonus)
    //   water = extra seconds a Grunt needs to cross a water tile (on top of walkTime.water)
    //   lava  = extra damage per second on a lava tile (on top of lava.damagePerSecond)
    tileStep: 1,
    // The "more rocks" pick: every later map gets `rockStep` more rock tiles (on top of rockShare),
    // up to `maxExtraRocks` in all.
    rockStep: 3,
    maxExtraRocks: 9,
    maxTiles: 8,
    maxBoost: 3,
    boostStep: { buff: 1, water: 1, lava: 12 },
    // The "income" pick: `incomeStep` more gold at the start of a stage and after every wave, for
    // the rest of the run, with no limit.
    incomeStep: 2,
    // The "tower damage" pick: every tower does `damageStep` per cent more damage for the rest of
    // the run. The picks add up (10%, 20%, 30% ...), with no limit.
    damageStep: 10,
    // The "checkpoint" pick: every later map starts with one more checkpoint (on top of
    // enemyAbilities.checkpoint.atStart), up to `maxExtraCheckpoints` more. Every order of the
    // checkpoints is tried to find the route, so keep the total small.
    maxExtraCheckpoints: 3,
    // The bonus wave decides how many picks a cleared stage gives (the player always gets 1).
    // The damage the towers deal to the bonus enemy is compared with the boss's full health in that
    // stage: at least `times` x that gives `picks` picks. The highest tier reached counts.
    bonusPicks: [
      { times: 3, picks: 2 },
      { times: 6, picks: 3 },
    ],
  },

  // --- Enemy abilities (GDD: Enemy abilities) ---
  // When a wave ends (and the stage is not over), the enemy uses ONE ability from `pool`, picked at
  // random from the map's seed and the wave number. An ability that cannot be used right now (no
  // room left) is left out of the draw. Burnt and speed tiles last until the stage ends.
  //   burn    `tiles` grass tiles with no tower on them become burnt: no tower can be built there
  //   spawn   a new spawn point is placed by the same rules as the map's own (see generator.js
  //           pickNewSpawn); every Grunt of a wave is shared out evenly between all spawn points
  //   speed   `tiles` grass tiles with no tower on them become speed tiles (no towers there
  //           either): an enemy that steps on one walks `boost` faster (1 = 100% faster, twice the
  //           speed) for `duration` game seconds (so the same distance at every game speed). Grunts
  //           take a detour to one only when that gets them to the castle sooner (see pathing.js)
  //   checkpoint  a random grass tile with no tower on it, at least `minRouteDistance` tiles from every
  //           enemy route at that moment (1 = not on a route, but right next to one is fine; 2 =
  //           one tile in between), becomes a checkpoint (no towers there): every
  //           enemy must walk over ALL checkpoints of the map before it goes to the castle. `order`:
  //             'shortest'  each spawn point visits them in the order that gives the shortest trip
  //             'fixed'     every enemy visits them in the order they appeared (1, 2, 3 ...)
  //           The "Order" debug button in the top bar switches between the two.
  enemyAbilities: {
    // OFF: the enemy uses no abilities. The full pool is ['burn', 'spawn', 'speed', 'checkpoint'].
    pool: [],
    burn: { tiles: 5 },
    speed: { tiles: 2, boost: 1, duration: 2 },
    // `atStart` = how many checkpoints every new map already has (the ability adds more).
    checkpoint: { order: 'shortest', minRouteDistance: 4, atStart: 0 },
  },

  // --- Towers (GDD: Towers, Tower variants, Economy) ---
  tower: {
    buffRangeBonus: 1, // extra range for a tower on a buff tile (not the Lure)
    // A tower on a buff tile also attacks this much faster (0.5 = 50%, one and a half times as often): shots, and
    // the pulses of a Stun tower.
    buffSpeedBonus: 0.5,
    // Upgrades: drop a tower on another of the same type to raise its level by 1.
    maxLevel: 3, // every tower has levels 1, 2 and 3
    // Each level above 1 makes a tower this much stronger (0.5: level 2 = x1.5, level 3 = x2).
    // It applies to damage, the Frost slow and Stun time. (The Buffing tower's speed grows by its
    // full speedBonus per level instead.)
    // Range and radius do NOT grow with the level (the Lure tower is the exception, see below).
    levelBonus: 0.5,
    // A Grunt is never slowed by more than this (0.9 = 90%), however high the level. Without it
    // a strong slow (Frost 40% x 2 at level 3 = 80%) could come close to stopping Grunts.
    maxSlow: 0.9,
  },
  // One entry per tower type (M4). The ORDER here is the order of the tray. A type is
  // described by which of these it has:
  //   damage + shotsPerSecond + range   it ATTACKS: it shoots the Grunt furthest along its route.
  //                                     splash = also hurts Grunts within that many tiles of the target.
  //   aura                              it never attacks, it changes things within `radius` tiles:
  //                                       speedBonus  = the towers there attack (and pulse) this much faster
  //                                                     (1 = +100%); level 2 gives 2x this, level 3 3x
  //                                       slow        = Grunts there walk this much slower (0.4 = 40%)
  //   lure                              it never attacks. `radius` is its PULL ZONE: a route that
  //                                     comes within that many tiles of it must first walk up to a
  //                                     tile NEXT to it, and then goes on to the castle. Routes that
  //                                     stay outside the zone are not bent. A Lure tower that cannot
  //                                     be reached is ignored. A buff tile does NOT widen it. Each
  //                                     level above 1 adds `radiusPerLevel` to the radius (the one
  //                                     exception to "range does not grow"): a bigger pull zone.
  //   slowOnHit                         (an attacker) every Grunt its shot hits walks `amount` slower
  //                                     (1/3 = a third slower) for `duration` seconds,
  //                                     counted from the last hit. A higher level slows more (to maxSlow).
  //   needsWater: true                  the tower may only be built ON a water tile
  //   pulse                             every `every` seconds, Grunts within `radius` tiles are
  //                                     stunned for `duration` seconds
  // cost = the gold it takes to build one.
  // shape and letter are only for the debug art. A buff tile adds +1 to every type's range or radius.
  towerTypes: {
    arrow: {
      name: 'Arrow', letter: 'A', shape: 'circle', cost: 5,
      damage: 10, shotsPerSecond: 1, range: 2, splash: 0,
      description: 'Arrow: shoots one Grunt for 10 damage every second. Range 2.',
    },
    mortar: {
      name: 'Mortar', letter: 'M', shape: 'square', cost: 10,
      damage: 20, shotsPerSecond: 0.5, range: 1, splash: 1,
      description: 'Mortar: 20 damage to a Grunt and every Grunt next to it, every 2 seconds. Range 1.',
    },
    buffing: {
      name: 'Buffing', letter: 'B', shape: 'hexagon', cost: 10,
      aura: { radius: 1, speedBonus: 1 }, // 1 = 100% faster at level 1, 200% at level 2, 300% at level 3
      description: 'Buffing: towers on the 6 tiles around it attack 100% faster (Stun towers pulse 100% more often).',
    },
    frost: {
      name: 'Frost', letter: 'F', shape: 'diamond', cost: 10,
      aura: { radius: 2, slow: 0.4 },
      description: 'Frost: Grunts within 2 tiles walk 40% slower.',
    },
    stun: {
      name: 'Stun', letter: 'S', shape: 'triangle', cost: 10,
      pulse: { radius: 1, every: 5, duration: 1 },
      description: 'Stun: every 5 seconds, Grunts next to it are stopped for 1 second.',
    },
    lure: {
      name: 'Lure', letter: 'L', shape: 'star', cost: 10,
      lure: { radius: 3, radiusPerLevel: 1 },
      description: 'Lure: a route that comes within 3 tiles of it must first walk up to a tile next to it. An upgrade adds 1 to the radius.',
    },
    water: {
      name: 'Water', letter: 'W', shape: 'drop', cost: 10,
      damage: 5, shotsPerSecond: 1, range: 2, splash: 1, // half an Arrow's damage, splash like a Mortar
      // Every Grunt a shot hits walks a third slower (a water tile slows by 1/2; the tower's
      // slow is its own number, set in a balance pass) for 1.5 seconds after the last hit (it
      // shoots once a second, so the slow has no gaps between two hits). Level 2 slows 50%,
      // level 3 slows 67%.
      slowOnHit: { amount: 1 / 3, duration: 1.5 },
      needsWater: true, // can only be built ON a water tile (and nothing else can be built there)
      description: 'Water: 5 damage every second to a Grunt and every Grunt next to it, and they walk a third slower for 1.5 seconds. Range 2. Build it on a water tile.',
    },
  },

  // --- Enemies and waves (GDD: Enemies and waves) ---
  castleHp: 20,
  grunt: {
    tilesPerSecond: 1, // speed on normal ground
    castleDamage: 1, // castle HP lost per Grunt that arrives
  },
  // How long a Grunt needs to cross ONE tile at speed 1, in seconds. This is NOT the same as
  // terrainCost: the cost only decides which way enemies go. Water is half the speed. Lava is
  // walked at full speed (its cost of 4 includes a +3 "avoid it" penalty, see GDD: Terrain).
  walkTime: {
    normal: 1,
    buff: 1,
    water: 2,
    lava: 1,
    rock: Infinity,
    burnt: 1,
    speed: 1,
    checkpoint: 1,
  },
  wave: {
    // How many Grunts a wave has: firstWaveGrunts in wave 1 of a stage, and perWaveGrunts more in
    // every later wave of the stage (14, 18, 22, 26, 30).
    firstWaveGrunts: 14,
    perWaveGrunts: 4,
    // The difficulty curve: a step of it is worth baseCount + perWave * step number Grunts. This
    // only sets the TOTAL health of a wave, which is then shared between the Grunts above.
    baseCount: 4,
    perWave: 2,
    spawnInterval: 0.5, // seconds between Grunts from one spawn point
  },
  // Lava: every enemy standing on a lava tile (Grunt or boss, but not the bonus enemy) takes this
  // much damage for every second it stands there at a Grunt's speed, so a lava tile deals the same
  // damage to a Grunt, the boss and any other speed (an enemy half as fast takes half as much per
  // second, but stands there twice as long). A slowed or stunned enemy stands longer, so it takes
  // more. (A Grunt crosses a lava tile in 1 second.)
  lava: {
    damagePerSecond: 12,
  },
  // The boss: a big enemy that comes with the booster spawn (below). It takes the same kind of route
  // as a Grunt, and towers, stuns, slows and lava work on it as on a Grunt. Its health is also the
  // yardstick for the bonus picks (roguelike.bonusPicks).
  boss: {
    hpMultiplier: 10, // its health = this many Grunts' health at that wave
    castleDamage: 3, // castle HP lost when it arrives (a Grunt costs 1)
  },
  // The booster: the spawn point number `spawnIndex` (1 = the second, there from stage 4, see
  // roguelike.spawnStages) sends no Grunts. From wave `fromWave` of the run it sends ONE boss in every
  // wave. That boss walks at `speed` of a Grunt's speed, and every `every` game seconds it boosts every
  // Grunt on its own tile and the tiles within `radius`: they walk `boost` faster (0.5 = 50%) for
  // `duration` game seconds. Boosts do not add up, and a stunned boss does not boost. Its health is
  // `gruntsWorth` times a Grunt's health in the same wave.
  booster: { fromWave: 16, spawnIndex: 1, speed: 0.75, every: 1, radius: 1, boost: 0.5, duration: 2, gruntsWorth: 5 },
  // The bonus wave: right after the last wave of every stage, before the stage is cleared, one extra enemy per
  // spawn point comes that cannot be killed and never hurts the castle. It starts by
  // itself, with no build phase in between, and walks the route until it disappears at the castle.
  // The game only counts the damage the towers deal to it. It is not a numbered wave (the wave
  // counter does not change).
  bonus: {
    speed: 0.5, // its walking speed as a share of a Grunt's (slow, so towers get more shots)
    gameSpeed: 16, // the game runs at this speed during the bonus wave, whatever the speed button says (the button does not show it)
    barFullTime: 0.5, // real seconds the progress bar stays full when a new pick is earned
  },
  speedOptions: [1, 2, 4], // the speeds the speed button switches between
  defaultSpeed: 2, // the speed when the page opens (the player's choice is then kept for the whole visit)

  // --- Scrolling and the reveal of a tall map ---
  scroll: {
    edgeZone: 1.5, // dragging a tower this close to the top or bottom (in hex sizes) scrolls
    edgeSpeed: 9, // ...this fast, in hex sizes per second
  },
  // A new tall map appears row by row from the enemy spawns down to the castle, and the camera
  // follows. A tap skips it.
  reveal: {
    rowsPerSecond: 10,
    colDelay: 0.02, // each tile of a row comes this many seconds after the one to its left
    fade: 0.175, // seconds a tile takes to appear
  },

  // --- Route line ---
  routeShift: 0.12, // how far each direction of a two-way stretch is moved aside, in hex sizes
  routeFlow: 0.5, // how fast its dashes move towards the castle, in hex sizes per second

  // --- Simulation and effects ---
  tick: 1 / 60, // the game logic moves in steps of this many seconds (same result on every phone)
  shotDuration: 0.12, // how long the line of a shot stays visible, in game seconds
  ringDuration: 0.35, // how long a blast ring or stun pulse ring stays visible, in game seconds
  hitFlash: 0.12, // how long a Grunt or the castle flashes after a hit, in game seconds

  // --- Touch feel ---
  // A press that moves less than this many pixels counts as a tap, not a drag
  dragThreshold: 8,

  // --- Colours. A tile's colour is its ground; terrain.js adds the picture or shape on top ---
  colors: {
    background: '#14181f',
    scrollBar: 'rgba(223, 230, 238, 0.45)', // shows where you are on a tall map
    tileOutline: 'rgba(11, 14, 19, 0.35)',
    normal: '#27ae60', // grass green (the same as the grass picture)
    rock: '#6d6d72', // grey
    water: '#2f86cc', // blue
    lava: '#b93a1c', // dark red
    buff: '#d1b84a', // gold
    burnt: '#1e3a1b', // burnt grass: a very dark green
    speed: '#d96a8c', // speed tile: pink (an enemy runs faster after stepping on it)
    speedMark: '#ffffff', // the bolt on a speed tile
    checkpoint: '#d9731c', // checkpoint: an orange chequered tile (every enemy must walk over it)
    checkpointEdge: '#5a2f08', // the dark edge around the flag
    checkpointMark: '#ee9338', // the light squares on a checkpoint tile
    boosted: '#ff9ad0', // the ring and the outline of an enemy that has a speed boost
    buffMark: '#5c4708', // the "+1" and its ring on a buff tile
    lavaCrack: '#ffc23d', // the glowing cracks on lava
    castle: '#e8dfc8', // the pale stone floor the castle stands on
    castleEdge: '#6b5a3a',
    spawn: '#ff4655', // red: the portal of a spawn point that sends Grunts this wave
    spawnGlow: 'rgba(255, 70, 85, 0.35)', // the glow around such a portal
    spawnInside: '#2a0d18', // the dark inside of a portal
    spawnIdle: '#8a6a72', // a portal that is not sending Grunts this wave (dim)
    routeIdle: '#a9b0bb', // the thin grey route from a spawn point that is idle this wave
    selected: '#ffffff', // outline of the selected tower
    tower: '#e9e2cf', // tower body (Arrow)
    towerOutline: '#2b2b30',
    towerTypes: {
      arrow: '#e9e2cf',
      mortar: '#e0a35a',
      buffing: '#f0d24a',
      frost: '#7fd6f0',
      stun: '#c58be8',
      lure: '#ff8fb8',
      water: '#d6ecff', // pale, so it stands out on the blue water tile it is built on
    },
    // The tiles a tower reaches are tinted while it is dragged or selected
    rangeTint: {
      arrow: 'rgba(90, 170, 255, 0.28)',
      mortar: 'rgba(255, 170, 70, 0.28)',
      buffing: 'rgba(240, 210, 74, 0.45)',
      frost: 'rgba(127, 214, 240, 0.40)',
      stun: 'rgba(197, 139, 232, 0.45)',
      lure: 'rgba(255, 143, 184, 0.40)',
      water: 'rgba(79, 140, 255, 0.28)',
    },
    blast: '#ffb04a', // the ring of a Mortar shell
    waterBlast: '#7fc8ff', // the ring of a Water tower shot
    slowed: '#7fc8ff', // outline of a Grunt slowed by a Water tower
    pulse: '#d9a8ff', // the ring of a Stun pulse
    stunned: '#c58be8', // outline of a stunned Grunt
    rangeOutline: '#9fd0ff', // the circle's bright outline
    rangeOutlineShadow: 'rgba(11, 14, 19, 0.85)', // dark line under it, for contrast
    valid: 'rgba(60, 200, 90, 0.45)', // target tile where a tower may be dropped
    invalid: 'rgba(230, 60, 60, 0.50)', // target tile where a tower is refused
    ghostValid: 'rgba(120, 235, 150, 0.9)',
    ghostInvalid: 'rgba(240, 90, 90, 0.9)',
    ghostNeutral: 'rgba(233, 226, 207, 0.75)',
    route: '#ffffff', // the route line (the brightest thing on the map)
    routeOutline: 'rgba(11, 14, 19, 0.85)',
    badgeFill: '#ffffff',
    badgeText: '#0b0e13',
    grunt: '#f2c14e', // the enemy (yellow, so it stands out on green, blue and orange)
    gruntOutline: '#2b2b30',
    bonus: '#3fc6b7', // the bonus enemy: a big teal target
    bonusRing: '#f4fffd', // the rings of its target
    bonusText: '#ffffff', // the damage number above it
    boss: '#ffd21f', // the boss: a big angry smiley, a brighter yellow than a Grunt
    booster: '#b6f25c', // the booster boss: a light lime smiley with a white double arrow
    boosterPortal: '#b6f25c', // the portal it comes from
    boostWave: '#7dffb0', // the ring of its speed boost
    bossBrow: '#b3141c', // its slanted angry eyebrows
    bossFace: '#2b2b30', // its eyes and mouth
    gruntHpBack: 'rgba(11, 14, 19, 0.85)', // health bar background
    gruntHpFill: '#5fe08a',
    flash: '#ffffff', // a Grunt that was just hit
    shot: '#ffffff',
    castleHit: 'rgba(255, 60, 60, 0.7)', // the castle flashes this colour when a Grunt arrives
  },
};
