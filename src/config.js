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
  // Infinity = impassable. (Lava is 1 for the step + 3 "avoidance penalty".)
  terrainCost: {
    normal: 1,
    buff: 1,
    water: 2,
    lava: 4,
    rock: Infinity,
  },

  // --- Map generation (GDD: Hex grid, map and castle). All numbers are first guesses. ---
  generator: {
    // How many times we try a new layout for one seed before giving up
    maxAttempts: 2000,
    // Share of the whole map for each terrain: [lowest, highest]
    share: {
      rock: [0.1, 0.14],
      water: [0.08, 0.1],
      lava: [0.05, 0.07],
      buff: [0.08, 0.1],
    },
    // Size of one cluster of each terrain: [smallest, biggest] number of tiles
    clusterSize: {
      rock: [1, 2], // scattered singles and pairs
      water: [2, 5],
      lava: [2, 4],
      buff: [1, 2], // singles and pairs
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
    buffNearPath: { count: 4, distance: 3 },
    // M3 will add spawn points on the map edge, at least `minDistance` tiles from each other.
    // So a valid map must leave room for `count` spawn points in total (the first one included).
    spread: { count: 4, minDistance: 5 },
  },

  // --- Towers (GDD: Towers, Economy) ---
  startingTowers: 8,
  tower: {
    range: 3, // hex distance
    buffRangeBonus: 1, // extra range for a tower standing on a buff tile
  },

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
    spawn: '#b8323c', // red
    selected: '#ffffff', // outline of the selected tower
    coordText: '#0b0e13',
    tower: '#e9e2cf', // tower body
    towerOutline: '#2b2b30',
    range: 'rgba(90, 170, 255, 0.22)', // light fill inside the range circle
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
  },
};
