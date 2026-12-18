// config.js - the ONE place for tuning numbers.
// Change a number here and the whole game follows; no need to hunt through the code.
// (Only numbers needed so far are here. Later milestones add tower stock,
// health growth, spawn waves and so on.)

export const CONFIG = {
  // --- Map size (GDD: 8 columns by 12 rows = 96 tiles) ---
  mapCols: 8,
  mapRows: 12,

  // --- Screen scaling ---
  // GDD: each hex is at least 40 px wide on a 360 px wide phone.
  // We only log a warning if the hexes get smaller than this.
  minHexWidth: 40,
  // Empty space around the map, in pixels
  mapMargin: 4,

  // --- Debug art: one flat colour per tile type (no sprites in the first playable) ---
  colors: {
    background: '#14181f',
    tileOutline: '#0b0e13',
    normal: '#6b8f5a', // grass green
    rock: '#6d6d72', // grey
    water: '#3d7fc4', // blue
    lava: '#d4552c', // orange-red
    buff: '#d1b84a', // gold
    castle: '#8a4fb3', // purple
    spawn: '#b8323c', // red
    selected: '#ffffff', // outline of the tapped tile
    trail: 'rgba(255, 255, 255, 0.35)', // tiles passed over while dragging
    coordText: '#0b0e13',
  },
};
