# HexTowerDefence

A mobile-first tower defence game on a hex grid, built around mazing: towers are the walls, and the player stretches the enemies' route to the castle. New enemy spawn points force the player to rebuild the maze.

This is a web (HTML5/JS) prototype. The first playable uses debug art and no sound.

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

## Working rules

- Each feature gets its own branch from an up-to-date `main`; `main` only holds approved work.
- The code is kept simple and commented.
