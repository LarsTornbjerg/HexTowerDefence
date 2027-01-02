// main.js - starts the game and connects the pieces:
//   config.js (numbers)      rng.js (seeded random)   generator.js (the map)
//   hex.js (maths)           pathing.js (routes)      towers.js (towers and rules)
//   render.js (drawing)      controller.js (what touches mean)   input.js (raw touches)
//   combat.js (waves, Grunts, shots)   run.js (main menu, characters, start and leave a run)

import { CONFIG } from './config.js';
import { randomSeed } from './rng.js';
import { createApp, beginRun, restartRun, leaveRun, choosePick, offersFor, stagesCleared, chooseCharacter, isUnlocked } from './run.js';
import { computeLayout, draw, setScroll } from './render.js';
import { createReveal, revealScroll, revealDone } from './reveal.js';
import { hexToPixel, mapRows } from './hex.js';
import { loadSprites } from './sprites.js';
import { createController } from './controller.js';
import { startWave, toggleSpeed, advance, lastWaveNotice, bossHealth } from './combat.js';
import { toggleCheckpointOrder } from './abilities.js';
import { towerTypeAt, levelAt, canBuild, incomeOf } from './towers.js';
import { typeOf, attacks, sortTray } from './towertypes.js';
import { tileKind, tileDescription } from './grid.js';
import { boosterSpawnIndex } from './spawns.js';
import { isTerrainOption, isRareOption, isLegendaryOption, describeTerrainOption, bonusProgress } from './picks.js';

const canvas = document.getElementById('game');
const stage = document.getElementById('stage');
const seedLabel = document.getElementById('seed-label');
const menuEl = document.getElementById('menu');
const playButton = document.getElementById('play-button');
const charactersEl = document.getElementById('characters');
const menuButton = document.getElementById('menu-button');
const speedButton = document.getElementById('speed-button');
const newMapButton = document.getElementById('new-map-button');
const orderButton = document.getElementById('order-button');
const messageEl = document.getElementById('message');
const bottomBar = document.getElementById('bottom-bar');
const tray = document.getElementById('tray');
const trayHint = document.getElementById('tray-hint');
const bonusBarEl = document.getElementById('bonus-bar');
const bonusFillEl = document.getElementById('bonus-fill');
const bonusTextEl = document.getElementById('bonus-text');
const hudWave = document.getElementById('hud-wave');
const hudHp = document.getElementById('hud-hp');
const goldValueEl = document.getElementById('gold-value');
const goldIncomeEl = document.getElementById('gold-income');
const actionButton = document.getElementById('action-button');
const gameOverEl = document.getElementById('game-over');
const gameOverScore = document.getElementById('game-over-score');
const restartButton = document.getElementById('restart-button');
const gameOverStages = document.getElementById('game-over-stages');
const stageClearedEl = document.getElementById('stage-cleared');
const stageClearedTitle = document.getElementById('stage-cleared-title');
const stageClearedInfo = document.getElementById('stage-cleared-info');
const pickHeadingEl = document.getElementById('pick-heading');
const incomeEl = document.getElementById('income-line');
const pickOptionsEl = document.getElementById('pick-options');
const towerListEl = document.getElementById('tower-list');
const terrainListEl = document.getElementById('terrain-list');
const ctx = canvas.getContext('2d');

// Which screen is showing and the run that is going (see run.js). The game starts on the main menu.
const app = createApp();

// The game: the map, the towers and the routes (see towers.js). It is app.state, or null on the
// main menu. Set by startGame(), restart and leaving a run.
let state = null;

// What the player currently sees on top of the game. The drawing code reads this.
const view = {
  selectedTower: null, // the tapped tower, or null
  previewRoutes: null, // routes shown while dragging, or null
  drag: null, // the tower being dragged, or null
  infoType: null, // the type of a tray tile the player tapped (its description is shown), or null
  infoTile: null, // the tile without a tower the player tapped (what it does is shown), or null
  reveal: null, // while a new tall map is appearing (see reveal.js), otherwise null
};

// The game speed the player has chosen (1 or 2). It starts at CONFIG.defaultSpeed and stays the
// same for new waves, stages and runs; only the speed button changes it. updateUi() copies it into
// every new game state.
let gameSpeed = CONFIG.defaultSpeed;

// Canvas size in CSS pixels and the map layout. Set by resize().
let width = 0;
let height = 0;
let layout = null;

// --- Sizing -----------------------------------------------------------------

// Make the canvas fill the stage and sharp on high-resolution (retina) phone screens.
function resize() {
  const box = stage.getBoundingClientRect();
  width = box.width;
  height = box.height;

  // devicePixelRatio is how many real screen pixels make up one CSS pixel.
  // Phones often have 2 or 3. We draw at that finer resolution to avoid a blurry map.
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0); // after this we can keep using CSS pixels

  layoutMap(layout ? layout.scrollY / layout.size : 0);
  redraw();
}

// Work out the layout again (the window or the height of the map changed). `scroll` = how far down
// to be, in hex sizes.
function layoutMap(scroll) {
  layout = computeLayout(width, height);
  setScroll(layout, scroll * layout.size);
}

// How far down the map is scrolled to have the castle near the bottom of the screen.
function castleScroll() {
  const castle = hexToPixel(state.map.castle.col, state.map.castle.row, layout.size);
  return castle.y - layout.viewHeight * 0.75;
}

// A new map is on the screen. A tall one appears from the enemy spawns down to the castle.
function showNewMap() {
  layoutMap(0);
  view.reveal = mapRows() > CONFIG.mapRows ? createReveal(mapRows(), performance.now()) : null;
}

// Move the reveal on, and the camera with it.
function updateReveal(now) {
  if (revealDone(view.reveal, now)) {
    endReveal();
    return;
  }
  view.reveal.time = (now - view.reveal.start) / 1000;
  setScroll(layout, Math.min(revealScroll(view.reveal, layout), castleScroll()));
}

function endReveal() {
  view.reveal = null;
  setScroll(layout, castleScroll());
  refresh();
}

// A tap while the map is appearing jumps to the end. Returns true if it did.
function skipReveal() {
  if (!view.reveal) return false;
  endReveal();
  return true;
}

function scrollBy(pixels) {
  if (!layout || layout.maxScroll === 0) return;
  setScroll(layout, layout.scrollY + pixels);
  redraw();
}

function redraw() {
  if (!state || !layout) return;
  draw(ctx, width, height, layout, state, view);
}

loadSprites(redraw); // the map is drawn again as the pictures arrive

// --- Screen updates ------------------------------------------------------------

// What a tower's level means, for the hint under the tray (GDD: Tower upgrades).
function levelText(level, typeId) {
  const max = CONFIG.tower.maxLevel;
  // A Lure tower does not get stronger: its radius grows
  const lure = typeOf(typeId).lure;
  const speed = typeOf(typeId).aura?.speedBonus;
  const stronger = lure
    ? 'radius ' + (lure.radius + (level - 1) * lure.radiusPerLevel)
    : speed ? Math.round(speed * level * 100) + '% faster'
    : Math.round(CONFIG.tower.levelBonus * (level - 1) * 100) + '% stronger';
  if (level >= max) return 'Level ' + level + ' of ' + max + ' (max): ' + stronger + '.';
  if (level === 1) return 'Level 1 of ' + max + '. Drop another one of the same type on it to upgrade.';
  return 'Level ' + level + ' of ' + max + ': ' + stronger + '. One more upgrade is possible.';
}

// The text on the screen around the map: the HUD, the tray, the big button, the game over box.
// The tray has one tile for every tower that is left, and the bar lights up when a tower from
// the map is dragged over it.
function updateUi() {
  if (!state) return; // on the main menu
  const building = state.phase === 'build';

  // The speed button shows the chosen speed, and a new game state gets it too
  state.speed = gameSpeed;
  // (the bonus wave runs at its own speed, see gameSpeedOf; the button never shows that one)
  speedButton.textContent = 'Speed: ' + gameSpeed + '\u00d7';

  // HUD (plain text)
  // Debug: the order in which checkpoints are visited (it cannot change while enemies are out)
  orderButton.disabled = !building;
  orderButton.textContent = CONFIG.enemyAbilities.checkpoint.order === 'fixed' ? 'Order: 1-2-3' : 'Order: short';
  // A cleared stage already counts the wave after it, so show the wave that was last played
  const shownWave = state.phase === 'stagecleared' ? state.wavesSurvived : state.wave;
  // The bonus wave is not a numbered wave
  const waveText = state.bonus && state.phase !== 'gameover' ? 'Bonus' : 'Wave ' + shownWave;
  hudWave.textContent = 'Stage ' + state.stage + ' \u00b7 ' + waveText;
  hudHp.textContent = 'Castle ' + state.castleHp + '/' + CONFIG.castleHp;
  goldValueEl.textContent = state.gold;
  goldIncomeEl.textContent = '+' + incomeOf(state) + ' / wave';

  // The shop: one tile per unlocked type with its price. Only rebuilt when the towers change, greyed
  // out and locked while the enemies are out.
  const trayIds = sortTray([...state.unlocked]);
  const trayKey = trayIds.join(',');
  if (tray.dataset.key !== trayKey) {
    tray.dataset.key = trayKey;
    tray.replaceChildren();
    for (const id of trayIds) {
      const type = typeOf(id);
      const tile = document.createElement('div');
      tile.className = 'tray-tower';
      tile.dataset.type = id; // the controller reads this to know which tower is dragged
      tile.setAttribute('aria-label', type.name + ' tower, ' + type.cost + ' gold');
      tile.appendChild(makeIcon(id));
      const price = document.createElement('span');
      price.className = 'price';
      price.textContent = type.cost;
      tile.appendChild(price);
      tray.appendChild(tile);
    }
  }
  // A tower the player cannot pay for is faded (a tap still says what it does)
  for (const tile of tray.children) tile.classList.toggle('poor', !canBuild(state, tile.dataset.type));
  bottomBar.classList.toggle('locked', !building);
  bottomBar.classList.toggle('drop-target', !!(view.drag && view.drag.fromTile && view.drag.overTray));
  // The hint says what the tower being dragged, selected or tapped does. Otherwise, in the build
  // phase it warns when more spawn points attack at once, or says how to play.
  const shownType = (view.drag && view.drag.type) ||
    (view.selectedTower && towerTypeAt(state, view.selectedTower)) ||
    view.infoType;
  if (shownType) {
    // A tower on the map (selected, or picked up) also says which level it is
    const levelTile = view.drag ? view.drag.fromTile : view.selectedTower;
    trayHint.textContent = typeOf(shownType).description + ' Costs ' + typeOf(shownType).cost + ' gold.' + (levelTile ? ' ' + levelText(levelAt(state, levelTile), shownType) : '') +
      (state.damagePicks > 0 && attacks(shownType) ? ' Damage +' + state.damagePicks * CONFIG.roguelike.damageStep + '% from picks.' : '');
  } else if (view.infoTile) {
    // A tapped tile without a tower: what that kind of tile does (any phase)
    const kind = tileKind(state.map, view.infoTile.col, view.infoTile.row);
    const booster = state.map.spawns[boosterSpawnIndex(state.map)];
    trayHint.textContent = booster && booster.col === view.infoTile.col && booster.row === view.infoTile.row
      ? 'Booster spawn: one boss per wave from wave ' + CONFIG.booster.fromWave + '. It is slower than a Grunt, and every second it speeds up the Grunts on its tile and the tiles around it. No towers.'
      : tileDescription(kind, state.map);
  } else if (building) {
    // Every spawn point of the stage attacks in every wave, so say so once there is more than one
    const spawns = state.map.spawns.length;
    let spawnLine = null;
    const hasBooster = boosterSpawnIndex(state.map) >= 0;
    const boosterLine = !hasBooster || state.wave < CONFIG.booster.fromWave ? null
      : state.wave === CONFIG.booster.fromWave ? 'The booster boss comes this wave! ' : null;
    if (hasBooster) {
      spawnLine = state.wave < CONFIG.booster.fromWave
        ? 'The green portal opens for a booster boss at wave ' + CONFIG.booster.fromWave + '.'
        : 'Stage ' + state.stage + ': the green portal sends a booster boss in every wave.';
    } else if (spawns > 1) {
      spawnLine = 'Stage ' + state.stage + ': all ' + spawns + ' spawn points attack in every wave.';
    }
    // What the last bonus wave scored stays in the hint until the next one
    const lastBonus = state.bonusDamage > 0 ? ' Last bonus wave: ' + Math.round(state.bonusDamage) + ' damage.' : '';
    // What the enemy did when the last wave ended (see abilities.js)
    const ability = state.lastAbility ? state.lastAbility.text + ' ' : '';
    trayHint.textContent = ability + (boosterLine || '') + (lastWaveNotice(state.wave) || spawnLine ||
      'Drag a tower onto the map to buy it. Drag it back here to sell it.') + lastBonus;
  }
  else if (state.phase === 'enemy' && state.bonus) {
    trayHint.textContent = 'Bonus wave: ' + (state.spawners.length > 1 ? 'enemies that cannot be killed' : 'an enemy that cannot be killed') + '. ' + Math.round(state.bonusDamage) + ' damage dealt.' + bonusGoalText();
  }
  else if (state.phase === 'enemy') trayHint.textContent = 'Towers are locked while enemies are out.';
  else if (state.phase === 'stagecleared') trayHint.textContent = 'Stage cleared!';
  else trayHint.textContent = 'The castle has fallen.';

  updateBonusBar();

  // The wave button (Start) is only there in the build phase; the speed button is in the top bar
  actionButton.hidden = !building;
  actionButton.disabled = !!view.reveal; // not before the whole map is there

  // Game over box
  gameOverEl.hidden = state.phase !== 'gameover';
  gameOverScore.textContent = 'Waves survived: ' + state.wavesSurvived;
  gameOverStages.textContent = 'Stages cleared: ' + stagesCleared(state);

  // The pick screen: the stage is cleared and the player takes one option
  stageClearedEl.hidden = state.phase !== 'stagecleared';
  stageClearedTitle.textContent = 'Stage ' + state.stage + ' cleared!';
  stageClearedInfo.textContent = 'Castle ' + state.castleHp + '/' + CONFIG.castleHp +
    ' \u00b7 Waves survived: ' + state.wavesSurvived +
    '\nBonus damage: ' + Math.round(state.bonusDamage) + ' (' + (state.bonusDamage / (state.bossHealth || 1)).toFixed(1) +
    '\u00d7 the boss\'s health)';
  // One pick, or more when the bonus wave went well; the heading counts them
  // One pick, or more when the bonus wave went well; the heading counts them (and showPick adds
  // "Rare!" when the cards are from the rare bucket)
  pickHeadingEl.textContent = state.picksTotal > 1 ? 'Pick ' + (state.picksTaken + 1) + ' of ' + state.picksTotal : 'Pick one';
  if (state.phase === 'stagecleared' && offersFor(state).some(isRareOption)) {
    pickHeadingEl.textContent = 'Rare! ' + pickHeadingEl.textContent;
  }
  if (state.phase === 'stagecleared' && offersFor(state).some(isLegendaryOption)) {
    pickHeadingEl.textContent = 'Legendary! ' + pickHeadingEl.textContent;
  }
  if (state.phase === 'stagecleared') showPick();
}

// What the bonus wave is aiming for, as text for the hint: the next number of picks and the damage it takes
function bonusGoalText() {
  const progress = bonusProgress(state.bonusDamage, bossHealth(CONFIG.roguelike.stageWaves, state.stage));
  if (!progress.next) return ' ' + progress.picks + ' picks earned!';
  return ' ' + progress.next.picks + ' picks at ' + Math.round(progress.next.damage) + ' (' + progress.next.times + '\u00d7 the boss).';
}

// The progress bar of the bonus wave. It fills up towards the next pick, stays
// full for a moment when that pick is earned, and then starts over.
let barPicks = 1; // the picks the bar has celebrated so far (the first pick is free)
let barFullUntil = 0; // until this time (ms) the bar is shown full

function updateBonusBar() {
  const shown = state.phase === 'enemy' && state.bonus;
  bonusBarEl.hidden = !shown;
  if (!shown) {
    barPicks = 1;
    barFullUntil = 0;
    return;
  }
  const progress = bonusProgress(state.bonusDamage, bossHealth(CONFIG.roguelike.stageWaves, state.stage));
  const now = performance.now();
  if (progress.picks > barPicks) {
    barPicks = progress.picks;
    barFullUntil = now + CONFIG.bonus.barFullTime * 1000;
  }
  const celebrating = now < barFullUntil;
  const part = celebrating ? 1 : progress.fraction;
  bonusFillEl.style.width = (part * 100).toFixed(1) + '%';
  if (!progress.next) bonusTextEl.textContent = progress.picks + ' picks earned, the most there is!';
  else if (celebrating) bonusTextEl.textContent = 'New pick! ' + progress.picks + ' picks earned';
  else bonusTextEl.textContent = 'Pick ' + progress.next.picks + ': ' + Math.floor(part * 100) + '%';
}

// A small icon for a terrain option: a hexagon in the colour of the tile, with a mark on it
function makeTileIcon(terrain) {
  const icon = document.createElement('span');
  icon.className = 'tower-icon shape-hexagon tile-icon';
  icon.style.background = CONFIG.colors[terrain];
  icon.textContent = { buff: '+', water: '~', lava: '^', rock: '', checkpoint: '\u2691' }[terrain];
  return icon;
}

// A small tower icon, the same look as in the tray: the type's picture (Arrow) or its shape,
// colour and letter
// (`letter` replaces the type's own letter, for the "income" and "tower damage" cards)
function makeIcon(id, letter = null) {
  const type = typeOf(id);
  const icon = document.createElement('span');
  if (id === 'arrow' && !letter) {
    icon.className = 'tower-icon art-arrow'; // the picture is set in style.css
    return icon;
  }
  icon.className = 'tower-icon shape-' + type.shape;
  icon.style.background = CONFIG.colors.towerTypes[id];
  icon.textContent = letter || type.letter;
  return icon;
}

// Fill the pick screen: one card per option (icon and what it does) and, under them, the towers
// that can be bought, the income and the terrain. Only rebuilt when something of that changes, so a
// tap is never lost to a rebuild.
function showPick() {
  const key = [state.runSeed, state.stage, state.picksTaken, state.unlocked,
    state.incomePicks, state.damagePicks, state.extraCheckpoints, JSON.stringify(state.map.terrain)].join(':');
  if (pickOptionsEl.dataset.key === key) return;
  pickOptionsEl.dataset.key = key;

  pickOptionsEl.replaceChildren();
  for (const option of offersFor(state)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'pick-card';
    const text = document.createElement('span');
    text.className = 'pick-text';
    text.innerHTML = '<span class="pick-change"></span><span class="pick-kind"></span>';
    if (isRareOption(option)) card.classList.add('strong');
    if (option.kind === 'unlock') {
      const type = typeOf(option.type);
      card.appendChild(makeIcon(option.type));
      text.children[0].textContent = 'Unlock ' + type.name + ' (' + type.cost + ' gold)';
      text.children[1].textContent = type.description;
    } else if (option.kind === 'income') {
      card.appendChild(makeIcon('arrow', '$'));
      text.children[0].textContent = 'Income ' + option.from + ' \u2192 ' + option.to + ' gold';
      text.children[1].textContent = 'More gold after every wave';
    } else if (option.kind === 'damage') {
      card.appendChild(makeIcon('arrow', '%'));
      text.children[0].textContent = 'Damage +' + option.from + '% \u2192 +' + option.to + '%';
      text.children[1].textContent = 'All towers, for the rest of the run';
    } else if (option.kind === 'checkpoint') {
      card.appendChild(makeTileIcon('checkpoint'));
      text.children[0].textContent = 'Checkpoints ' + option.from + ' \u2192 ' + option.to;
      text.children[1].textContent = 'One more on every new map';
    } else if (isTerrainOption(option)) {
      // Terrain: one more tile on the later maps, or a stronger tile
      const words = describeTerrainOption(option);
      card.appendChild(makeTileIcon(option.terrain));
      text.children[0].textContent = words.title;
      text.children[1].textContent = words.subtitle;
    }
    if (option.rare) text.children[1].textContent = 'Double effect: ' + text.children[1].textContent;
    if (option.legendary) {
      card.classList.add('legendary');
      text.children[1].textContent = CONFIG.roguelike.legendarySteps + '\u00d7 effect: ' + text.children[1].textContent;
    }
    card.appendChild(text);
    card.addEventListener('click', () => takePick(option));
    pickOptionsEl.appendChild(card);
  }

  towerListEl.replaceChildren();
  for (const id of sortTray([...state.unlocked])) {
    const entry = document.createElement('span');
    entry.className = 'pool-entry';
    entry.appendChild(makeIcon(id));
    entry.append(typeOf(id).cost + ' gold');
    towerListEl.appendChild(entry);
  }

  incomeEl.textContent = 'Income: ' + incomeOf(state) + ' gold per wave' +
    (state.damagePicks > 0 ? ', tower damage +' + state.damagePicks * CONFIG.roguelike.damageStep + '%' : '');

  // The terrain of the later maps: how many tiles of each, with a mark for every stronger pick
  terrainListEl.replaceChildren();
  for (const id of ['buff', 'water', 'lava']) {
    const entry = document.createElement('span');
    entry.className = 'pool-entry';
    entry.appendChild(makeTileIcon(id));
    const boost = state.map.terrain.boost[id];
    entry.append(state.map.terrain.counts[id] + (boost > 0 ? ' (+' + boost + ')' : ''));
    terrainListEl.appendChild(entry);
  }
  // Rock is not a fixed count, so only the extra tiles from the picks are shown
  if (state.map.terrain.rocks > 0) {
    const entry = document.createElement('span');
    entry.className = 'pool-entry';
    entry.appendChild(makeTileIcon('rock'));
    entry.append('+' + state.map.terrain.rocks);
    terrainListEl.appendChild(entry);
  }
}

// The player took an option; after the last pick of the stage the next stage starts
function takePick(option) {
  if (!choosePick(app, option)) return;
  // More picks to come keep the same map; the last pick starts the next stage on a new one
  const newMap = app.state !== state;
  state = app.state;
  pickOptionsEl.dataset.key = '';
  controller.reset();
  hideMessage();
  if (newMap) showNewMap();
  refresh();
}

// The message over the map ("Path blocked", "Cannot build here"). It shows while the
// dragged tower hovers over a tile that is refused, and goes away when that stops.
// `good` = true makes it green (used for "Upgrade to level 2"); refusals are red.
function showMessage(text, good = false) {
  messageEl.textContent = text;
  messageEl.classList.toggle('good', good);
  messageEl.classList.add('visible');
}

function hideMessage() {
  messageEl.classList.remove('visible');
}

function refresh() {
  redraw();
  updateUi();
}

// --- The frame loop ---------------------------------------------------------------

// While a wave is running we redraw about 60 times a second and let the game move forward.
// In the build phase nothing moves, so we only redraw when something changes (saves battery).
let looping = false;
let lastFrame = 0;

function frame(now) {
  if (!state) { // the player left the run
    looping = false;
    return;
  }
  const seconds = (now - lastFrame) / 1000;
  lastFrame = now;
  advance(state, seconds); // does nothing unless a wave is running
  refresh();
  if (state.phase === 'enemy') requestAnimationFrame(frame);
  else looping = false;
}

function startLoop() {
  if (looping) return;
  looping = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

// In the build phase nothing else redraws the map, but the dashes of the route must keep moving.
// (During a wave the game loop above does the redrawing.) It also moves the reveal of a new map and
// scrolls when a tower is held near an edge.
let lastIdleFrame = 0;
function animateRoute(now) {
  const seconds = Math.min(0.1, (now - lastIdleFrame) / 1000);
  lastIdleFrame = now;
  if (state && state.phase === 'build') {
    if (view.reveal) updateReveal(now);
    else controller.autoScroll(seconds);
    redraw();
  }
  requestAnimationFrame(animateRoute);
}
requestAnimationFrame(animateRoute);

// --- Input -------------------------------------------------------------------

const controller = createController({
  canvas,
  trayEl: tray,
  bottomBarEl: bottomBar,
  getState: () => state,
  getLayout: () => layout,
  view,
  ui: { refresh, showMessage, hideMessage, scrollBy, skipReveal },
});

// --- Starting a game -----------------------------------------------------------

// Start a fresh run with the chosen character on the map for `seed` with an empty maze. The seed
// goes into the address bar, so the page can be reloaded or shared and gives the same map.
function startGame(seed) {
  beginRun(app, seed);
  state = app.state;
  seed = state.map.seed; // the seed that was really used
  menuEl.hidden = true;
  controller.reset();
  hideMessage();
  showNewMap();
  seedLabel.textContent = 'Seed: ' + seed;

  const url = new URL(window.location.href);
  url.searchParams.set('seed', seed);
  window.history.replaceState(null, '', url);

  refresh();
}

// The character cards of the main menu. Built again every time, because one may have been unlocked.
function showCharacters() {
  charactersEl.replaceChildren();
  for (const [id, character] of Object.entries(CONFIG.characters)) {
    const open = isUnlocked(app, id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'character';
    card.classList.toggle('chosen', app.character === id);
    card.setAttribute('aria-pressed', String(app.character === id));
    card.disabled = !open;
    // The icon is the tile the character starts with (Chuck: a checkpoint)
    const terrain = ['lava', 'water', 'buff'].find((t) => character.tiles[t] > 0) || 'checkpoint';
    card.appendChild(makeTileIcon(terrain));
    const name = document.createElement('span');
    name.className = 'character-name';
    name.textContent = character.name;
    const text = document.createElement('span');
    text.className = 'character-text';
    text.textContent = open ? character.description : 'Locked: take a checkpoint card in a run to unlock.';
    card.append(name, text);
    card.addEventListener('click', () => {
      chooseCharacter(app, id);
      showCharacters();
    });
    charactersEl.appendChild(card);
  }
}

// The Menu button: end the run and show the main menu. Nothing is saved (GDD).
function showMenu() {
  leaveRun(app);
  state = null;
  view.selectedTower = null;
  view.drag = null;
  view.infoType = null;
  view.infoTile = null;
  view.reveal = null;
  controller.reset();
  hideMessage();
  showCharacters();
  menuEl.hidden = false;

  // The address no longer describes a game
  const url = new URL(window.location.href);
  url.searchParams.delete('seed');
  window.history.replaceState(null, '', url);
}

// A seed from the address (?seed=...) is used for the first run only; after that every run is new.
let seedFromUrl = (new URLSearchParams(window.location.search).get('seed') || '').trim().slice(0, 20);

playButton.addEventListener('click', () => {
  startGame(seedFromUrl || randomSeed());
  seedFromUrl = '';
});
menuButton.addEventListener('click', showMenu);

// The Start button: begin the wave.
actionButton.addEventListener('click', () => {
  if (state.phase === 'build') {
    startWave(state);
    controller.reset(); // forget any half-finished drag or selected tower
    hideMessage();
    startLoop();
  }
  refresh();
});

// Restart plays the current run again: the same map from wave 1 (the New map button makes a
// different one).
restartButton.addEventListener('click', () => {
  restartRun(app);
  state = app.state;
  controller.reset();
  hideMessage();
  showNewMap();
  refresh();
});

// The buttons in the top bar.
// The speed button: 2x <-> 1x, in any phase. It also changes the speed of a wave that is running.
speedButton.addEventListener('click', () => {
  if (!state) return;
  gameSpeed = toggleSpeed(state);
  refresh();
});

// The Order button (debug): enemies visit checkpoints by the shortest trip, or in the order 1, 2, 3.
orderButton.addEventListener('click', () => {
  if (!state) return;
  toggleCheckpointOrder(state);
  refresh();
});

newMapButton.addEventListener('click', () => startGame(randomSeed()));

// Redraw whenever the window changes size (or the phone is rotated).
window.addEventListener('resize', resize);

// The game opens on the main menu (index.html); a run starts when a button is pressed.
showCharacters();
resize();
