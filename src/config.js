// config.js - the ONE place for tuning numbers.
// Change a number here and the whole game follows; no need to hunt through the code.
// (Later milestones add health growth, spawn waves and so on.)

export const CONFIG = {
  // --- Map size (GDD: 7 columns by 12 rows = 84 tiles) ---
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
    water: 3,
    lava: 4,
    rock: Infinity,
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
    lineBias: 0.9,
    lineWidth: 1,
    // The cheapest route from the first spawn must take this many steps: [fewest, most]
    pathSteps: [14, 20],
    // At least this many tiles must be buildable (normal or buff, not castle or spawn)
    minBuildable: 40,
    // At least `count` buff tiles must lie within `distance` tiles of the starting route
    buffNearPath: { count: 3, distance: 3 },
    // (Rock, water and lava are never placed on a tile that touches the castle or a spawn point: see generator.js)
    // The map has `count` spawn points in total (the first one included), all on the map edge and
    // all in the top half of the map: only rows 0 to `lastRow` (rows 0 to 5 of 12).
    // They are at least `minDistance` tiles from each other and at least `minCastleDistance`
    // tiles from the castle, so no route is trivially short. (The GDD said 5 tiles apart, but
    // in the top half of a 7-wide map only 2 layouts fit that AND stay 7 from the castle, so it
    // is 4 now.)
    // `tries` = how many times we pick new places before we give the terrain up.
    // `spawnSchedule` (below) says how many of them send Grunts in each wave.
    spread: { count: 3, lastRow: 5, minDistance: 4, minCastleDistance: 7, tries: 40 },
  },

  // --- Which spawn points send Grunts (M3, balance pass) ---
  // All spawn points are marked on the map from the start, but in each wave only SOME of them
  // send Grunts, and which ones changes from wave to wave (see spawns.js). The first wave always
  // uses the first spawn point. `active` = how many send Grunts from wave `wave` onwards.
  spawnSchedule: [
    { wave: 1, active: 1 },
    { wave: 6, active: 2 },
    { wave: 12, active: 3 },
  ],

  // --- Towers (GDD: Towers, Tower variants, Economy) ---
  startingTowers: 2, // all Arrow towers
  towersPerWave: 2, // towers drawn at random into the tray when a wave ends
  tower: {
    buffRangeBonus: 1, // extra range for an Arrow or Mortar tower standing on a buff tile
    // Upgrades: drop a tower on another of the same type to raise its level by 1.
    maxLevel: 3, // every tower has levels 1, 2 and 3
    // Each level above 1 makes a tower this much stronger (0.5: level 2 = x1.5, level 3 = x2).
    // It applies to damage, aura strength (Buffing bonus, Frost slow) and Stun time.
    // Range and radius do NOT grow with the level.
    levelBonus: 0.5,
  },
  // One entry per tower type (M4). The ORDER here is the order of the tray. A type is
  // described by which of these it has:
  //   damage + shotsPerSecond + range   it ATTACKS: it shoots the Grunt furthest along its route.
  //                                     splash = also hurts Grunts within that many tiles of the target.
  //   aura                              it never attacks, it changes things within `radius` tiles:
  //                                       damageBonus = extra damage for the towers there (0.25 = +25%)
  //                                       slow        = Grunts there walk this much slower (0.4 = 40%)
  //   pulse                             every `every` seconds, Grunts within `radius` tiles are
  //                                     stunned for `duration` seconds
  // weight = the chance (in %) that a tower of this type is drawn when a wave ends.
  // shape and letter are only for the debug art. A buff tile adds +1 to every type's range or radius.
  towerTypes: {
    arrow: {
      name: 'Arrow', letter: 'A', shape: 'circle', weight: 40,
      damage: 10, shotsPerSecond: 1, range: 2, splash: 0,
      description: 'Arrow: shoots one Grunt for 10 damage every second. Range 2.',
    },
    mortar: {
      name: 'Mortar', letter: 'M', shape: 'square', weight: 20,
      damage: 20, shotsPerSecond: 0.5, range: 1, splash: 1,
      description: 'Mortar: 20 damage to a Grunt and every Grunt next to it, every 2 seconds. Range 1.',
    },
    buffing: {
      name: 'Buffing', letter: 'B', shape: 'hexagon', weight: 15,
      aura: { radius: 1, damageBonus: 0.25 },
      description: 'Buffing: Arrow and Mortar towers on the 6 tiles around it do 25% more damage.',
    },
    frost: {
      name: 'Frost', letter: 'F', shape: 'diamond', weight: 15,
      aura: { radius: 2, slow: 0.4 },
      description: 'Frost: Grunts within 2 tiles walk 40% slower.',
    },
    stun: {
      name: 'Stun', letter: 'S', shape: 'triangle', weight: 10,
      pulse: { radius: 1, every: 5, duration: 1 },
      description: 'Stun: every 5 seconds, Grunts next to it are stopped for 1 second.',
    },
  },

  // --- Enemies and waves (GDD: Enemies and waves) ---
  castleHp: 20,
  grunt: {
    hp: 30, // health at wave 1
    hpGrowth: 0.14, // each wave the health grows by this share (compound)
    tilesPerSecond: 1, // speed on normal ground
    lavaDamage: 0.3, // share of max HP lost on entering each lava tile
    castleDamage: 1, // castle HP lost per Grunt that arrives
  },
  // How long a Grunt needs to cross ONE tile at speed 1, in seconds. This is NOT the same as
  // terrainCost: the cost only decides which way enemies go. Water is a third of the speed. Lava is
  // walked at full speed (its cost of 4 includes a +3 "avoid it" penalty, see GDD: Terrain).
  walkTime: {
    normal: 1,
    buff: 1,
    water: 3,
    lava: 1,
    rock: Infinity,
  },
  wave: {
    baseCount: 6, // Grunts in a wave: baseCount + perWave * wave number
    perWave: 2,
    spawnInterval: 0.8, // seconds between Grunts from one spawn point
  },
  speedOptions: [1, 2], // the speed toggle during the enemy phase

  // --- Simulation and effects ---
  tick: 1 / 60, // the game logic moves in steps of this many seconds (same result on every phone)
  shotDuration: 0.12, // how long the line of a shot stays visible, in game seconds
  ringDuration: 0.35, // how long a blast ring or stun pulse ring stays visible, in game seconds
  hitFlash: 0.12, // how long a Grunt or the castle flashes after a hit, in game seconds

  // --- Touch feel ---
  // A press that moves less than this many pixels counts as a tap, not a drag
  dragThreshold: 8,

  // --- Debug art: one flat colour per tile type (no sprites in the first playable) ---
  colors: {
    background: '#14181f',
    tileOutline: '#0b0e13',
    normal: '#6b8f5a', // grass green
    rock: '#6d6d72', // grey
    water: '#3d7fc4', // blue
    lava: '#d4552c', // orange-red
    buff: '#d1b84a', // gold
    buffMark: '#7a5f0f', // the "+" on a buff tile
    castle: '#8a4fb3', // purple
    spawn: '#b8323c', // red: a spawn point that sends Grunts this wave
    spawnIdle: '#5b3a40', // a spawn point that is not sending Grunts this wave (dim)
    routeIdle: '#a9b0bb', // the thin grey route from a spawn point that is idle this wave
    selected: '#ffffff', // outline of the selected tower
    coordText: '#0b0e13',
    tower: '#e9e2cf', // tower body (Arrow)
    towerOutline: '#2b2b30',
    towerTypes: {
      arrow: '#e9e2cf',
      mortar: '#e0a35a',
      buffing: '#f0d24a',
      frost: '#7fd6f0',
      stun: '#c58be8',
    },
    // The tiles a tower reaches are tinted while it is dragged or selected
    rangeTint: {
      arrow: 'rgba(90, 170, 255, 0.28)',
      mortar: 'rgba(255, 170, 70, 0.28)',
      buffing: 'rgba(240, 210, 74, 0.45)',
      frost: 'rgba(127, 214, 240, 0.40)',
      stun: 'rgba(197, 139, 232, 0.45)',
    },
    blast: '#ffb04a', // the ring of a Mortar shell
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
    gruntHpBack: 'rgba(11, 14, 19, 0.85)', // health bar background
    gruntHpFill: '#5fe08a',
    flash: '#ffffff', // a Grunt that was just hit
    shot: '#ffffff',
    castleHit: 'rgba(255, 60, 60, 0.7)', // the castle flashes this colour when a Grunt arrives
  },
};
