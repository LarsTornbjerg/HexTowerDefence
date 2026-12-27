// sprites.js - the pictures used to draw the map.
// The art is by Kenney (www.kenney.nl), licence CC0: see assets/license.txt.

import grassUrl from './assets/grass.png';
import rockUrl from './assets/rock.png';
import waveUrl from './assets/wave-water.png';
import castleUrl from './assets/castle.png';
import plateUrl from './assets/tower-base.png';
import turretUrl from './assets/arrow-turret.png';
import turret2Url from './assets/arrow-turret-2.png';

const urls = { grass: grassUrl, rock: rockUrl, wave: waveUrl, castle: castleUrl, plate: plateUrl, turret: turretUrl, turret2: turret2Url };
const images = {};

// Start loading the pictures. They arrive a little later, so `onLoad` is called for each one
// (to draw the map again).
export function loadSprites(onLoad) {
  for (const [name, url] of Object.entries(urls)) {
    const image = new Image();
    image.onload = onLoad;
    image.src = url;
    images[name] = image;
  }
}

// The picture with this name, or null if it has not arrived yet (the map is then drawn with flat
// colours only, which also happens in the tests: they have no pictures).
export function sprite(name) {
  const image = images[name];
  return image && image.complete && image.naturalWidth > 0 ? image : null;
}
