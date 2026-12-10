// The seeded mountain pass: nine connected regions on a 3x3 grid, one quest,
// one true clue, and gear placed so the dangers on the quest route are gated
// by what the pass itself gives you. Generation proves its own promises: the
// outbound route and the changed return route are both walked by a flood fill
// before a pass is accepted, and the clue is written from the real placement.

import { makeRng } from './rng.js';

export const REGION_W = 36;
export const REGION_H = 20;

/** Region names, by grid position, so the clue and the map can speak plainly. */
export const REGION_NAMES = [
  'Northwest Cairns', 'High Saddle', 'Summit Teeth',
  'West Ledges', 'The Middle Span', 'East Scree',
  'Foothill Gate', 'Meltwater Steps', 'Southeast Pines',
];

/** The three quests a seed can set. */
export const QUESTS = {
  relic: { verb: 'Recover the relic', noun: 'the Sun Relic', done: 'Relic recovered' },
  curse: { verb: 'Break the curse', noun: 'the Curse Stone', done: 'Curse broken' },
  beast: { verb: 'Drive out the beast', noun: 'the Pass Beast', done: 'Beast driven out' },
};

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Grid neighbours of a region (0..8, row-major). */
export function regionNeighbours(id) {
  const col = id % 3;
  const row = Math.floor(id / 3);
  const out = [];
  if (col > 0) out.push(id - 1);
  if (col < 2) out.push(id + 1);
  if (row > 0) out.push(id - 3);
  if (row < 2) out.push(id + 3);
  return out;
}

/** Shortest region path from a to b (list of region ids, both ends included). */
export function regionPath(a, b) {
  const prev = new Map([[a, -1]]);
  const queue = [a];
  while (queue.length > 0) {
    const here = queue.shift();
    if (here === b) break;
    for (const next of regionNeighbours(here)) {
      if (!prev.has(next)) {
        prev.set(next, here);
        queue.push(next);
      }
    }
  }
  const path = [];
  let at = b;
  while (at !== -1 && at !== undefined) {
    path.unshift(at);
    at = prev.get(at);
  }
  return path;
}

function blankRegion() {
  const tiles = [];
  for (let y = 0; y < REGION_H; y += 1) tiles.push(new Array(REGION_W).fill('#'));
  return tiles;
}

function carveRect(tiles, x, y, w, h, ch) {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) {
      if (xx > 0 && yy > 0 && xx < REGION_W - 1 && yy < REGION_H - 1) tiles[yy][xx] = ch;
    }
  }
}

function carveCorridor(tiles, x1, y1, x2, y2, ch) {
  let x = x1;
  let y = y1;
  while (x !== x2) {
    if (x > 0 && y > 0 && x < REGION_W - 1 && y < REGION_H - 1) tiles[y][x] = ch;
    x += Math.sign(x2 - x);
  }
  while (y !== y2) {
    if (x > 0 && y > 0 && x < REGION_W - 1 && y < REGION_H - 1) tiles[y][x] = ch;
    y += Math.sign(y2 - y);
  }
  if (x > 0 && y > 0 && x < REGION_W - 1 && y < REGION_H - 1) tiles[y][x] = ch;
}

/** Tiles a walker may stand on, outbound (span whole, every gate open). */
export function walkableOutbound(ch) {
  return ch !== '#' && ch !== ' ';
}

/** Tiles a walker may stand on once the pass has changed for the return. */
export function walkableReturn(ch) {
  return ch !== '#' && ch !== ' ' && ch !== 'S';
}

/**
 * Flood-fill proof: can a walker go from the start tile to the quest tile?
 * Gates step between regions at the matching edge tile. `phase` is 'out' or
 * 'back'; the return phase also respects the avalanche-blocked gate.
 */
export function passConnects(pass, phase) {
  const walk = phase === 'back' ? walkableReturn : walkableOutbound;
  const key = (r, x, y) => `${r}:${x},${y}`;
  const seen = new Set([key(pass.start.region, pass.start.x, pass.start.y)]);
  const queue = [[pass.start.region, pass.start.x, pass.start.y]];
  while (queue.length > 0) {
    const [r, x, y] = queue.pop();
    if (r === pass.questTile.region && x === pass.questTile.x && y === pass.questTile.y) return true;
    const region = pass.regions[r];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= REGION_W || ny >= REGION_H) continue;
      const ch = region.tiles[ny][nx];
      if (!walk(ch)) continue;
      if (ch === '+') {
        const gate = region.gates.find((g) => g.x === nx && g.y === ny);
        if (!gate) continue;
        if (phase === 'back' && pass.avalancheGate && gate.id === pass.avalancheGate) continue;
        const other = pass.regions[gate.to];
        const back = other.gates.find((g) => g.to === r);
        if (!back) continue;
        const k = key(gate.to, back.x, back.y);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push([gate.to, back.x, back.y]);
        }
      } else {
        const k = key(r, nx, ny);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push([r, nx, ny]);
        }
      }
    }
  }
  return false;
}

function buildRegion(rng, id, gates) {
  const tiles = blankRegion();
  const rooms = [];
  const roomCount = rng.int(3, 5);
  for (let i = 0; i < roomCount; i += 1) {
    const w = rng.int(6, 11);
    const h = rng.int(4, 7);
    const x = rng.int(2, REGION_W - w - 2);
    const y = rng.int(2, REGION_H - h - 2);
    carveRect(tiles, x, y, w, h, '.');
    rooms.push({ x: x + Math.floor(w / 2), y: y + Math.floor(h / 2) });
  }
  const hubs = rooms.concat(gates.map((g) => ({ x: g.x, y: g.y })));
  for (let i = 1; i < hubs.length; i += 1) {
    carveCorridor(tiles, hubs[0].x, hubs[0].y, hubs[i].x, hubs[i].y, '.');
  }
  for (const g of gates) tiles[g.y][g.x] = '+';
  return { id, name: REGION_NAMES[id], tiles, gates, dark: false, role: 'wild' };
}

function freeTiles(region, rng) {
  const out = [];
  for (let y = 1; y < REGION_H - 1; y += 1) {
    for (let x = 1; x < REGION_W - 1; x += 1) {
      if (region.tiles[y][x] === '.') out.push({ x, y });
    }
  }
  return rng.shuffled(out);
}

/**
 * Generate the whole pass for a seed. Returns regions with tiles, the quest,
 * the true clue, gear and enemy placements, and the return-phase changes
 * (avalanche gate, broken span, meltwater ford) the world applies later.
 */
export function generatePass(seed) {
  const rng = makeRng(`pass:${seed}`);
  const corners = [0, 2, 6, 8];
  const startRegion = rng.pick(corners);
  const far = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((id) => regionPath(startRegion, id).length >= 4);
  const questRegion = rng.pick(far);
  const questKind = rng.pick(Object.keys(QUESTS));
  const route = regionPath(startRegion, questRegion);
  const clueRegion = route[1];
  const middle = route.slice(1, -1);
  const iceRegion = middle[0];
  const chasmRegion = middle.length > 1 ? middle[1] : questRegion;
  const darkRegion = rng.pick([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((id) => id !== startRegion && id !== questRegion));

  const gatesByRegion = new Map();
  let gateSeq = 0;
  for (let id = 0; id < 9; id += 1) {
    if (!gatesByRegion.has(id)) gatesByRegion.set(id, []);
    for (const to of regionNeighbours(id)) {
      if (to < id) continue;
      const horizontal = Math.abs(to - id) === 1;
      const at = rng.int(5, horizontal ? REGION_H - 6 : REGION_W - 6);
      const a = horizontal
        ? { x: to > id ? REGION_W - 2 : 1, y: at }
        : { x: at, y: to > id ? REGION_H - 2 : 1 };
      const b = horizontal
        ? { x: to > id ? 1 : REGION_W - 2, y: at }
        : { x: at, y: to > id ? 1 : REGION_H - 2 };
      gateSeq += 1;
      gatesByRegion.get(id).push({ id: gateSeq, x: a.x, y: a.y, to });
      if (!gatesByRegion.has(to)) gatesByRegion.set(to, []);
      gatesByRegion.get(to).push({ id: gateSeq, x: b.x, y: b.y, to: id });
    }
  }

  const regions = [];
  for (let id = 0; id < 9; id += 1) regions.push(buildRegion(rng, id, gatesByRegion.get(id)));
  regions[darkRegion].dark = true;

  const gearSpots = [];
  const enemySpots = [];
  const place = (regionId, kind) => {
    const spots = freeTiles(regions[regionId], rng);
    if (spots.length > 0) gearSpots.push({ region: regionId, x: spots[0].x, y: spots[0].y, kind });
  };

  const startSpots = freeTiles(regions[startRegion], rng);
  const start = { region: startRegion, x: startSpots[0].x, y: startSpots[0].y };
  regions[startRegion].tiles[start.y][start.x] = '>';
  regions[startRegion].role = 'start';
  place(startRegion, 'ration');

  const clueSpots = freeTiles(regions[clueRegion], rng);
  const cairn = { region: clueRegion, x: clueSpots[0].x, y: clueSpots[0].y };
  regions[clueRegion].tiles[cairn.y][cairn.x] = 'C';
  regions[clueRegion].role = 'clue';
  place(clueRegion, 'crampons');
  place(clueRegion, 'piton');
  place(clueRegion, 'ration');

  const questSpots = freeTiles(regions[questRegion], rng);
  const questTile = { region: questRegion, x: questSpots[0].x, y: questSpots[0].y };
  regions[questRegion].tiles[questTile.y][questTile.x] = '*';
  regions[questRegion].role = 'quest';

  // Ice gates the through-route: a sheet across the ice region's middle.
  const ice = regions[iceRegion];
  ice.role = 'ice';
  for (let y = 3; y < REGION_H - 3; y += 1) {
    for (let x = Math.floor(REGION_W / 2) - 3; x <= Math.floor(REGION_W / 2) + 3; x += 1) {
      if (ice.tiles[y][x] === '.') ice.tiles[y][x] = '=';
    }
  }
  place(iceRegion, 'oil');

  // The sheet is laid after the clue region's gear was placed, so it can
  // freeze the tile under a piece of gear — and a crampon pair on open ice
  // is unreachable, because every step onto ice slides past it. Move any
  // gear the sheet froze back onto stone; the crampons go to the stone
  // nearest the gate the climber enters by, so they are in hand before the
  // first slide.
  const entryGate = ice.gates.find((g) => g.to === startRegion) || ice.gates[0];
  for (const spot of gearSpots) {
    if (spot.region !== iceRegion || ice.tiles[spot.y][spot.x] !== '=') continue;
    const occupied = new Set(gearSpots.filter((g) => g.region === iceRegion).map((g) => `${g.x},${g.y}`));
    occupied.add(`${cairn.x},${cairn.y}`);
    const stone = freeTiles(ice, rng).filter((t) => !occupied.has(`${t.x},${t.y}`));
    if (stone.length === 0) continue;
    const pick = spot.kind === 'crampons' && entryGate
      ? stone.sort((a, b) => (Math.abs(a.x - entryGate.x) + Math.abs(a.y - entryGate.y))
        - (Math.abs(b.x - entryGate.x) + Math.abs(b.y - entryGate.y)))[0]
      : stone[0];
    spot.x = pick.x;
    spot.y = pick.y;
  }

  // A chasm band with one span and a meltwater ford below it.
  const chasm = regions[chasmRegion];
  if (chasmRegion !== questRegion) chasm.role = 'chasm';
  const bandX = Math.floor(REGION_W / 2);
  const spanY = rng.int(4, 8);
  for (let y = 1; y < REGION_H - 1; y += 1) {
    for (let x = bandX - 1; x <= bandX + 1; x += 1) chasm.tiles[y][x] = ' ';
  }
  chasm.tiles[spanY][bandX - 1] = 'S';
  chasm.tiles[spanY][bandX] = 'S';
  chasm.tiles[spanY][bandX + 1] = 'S';
  chasm.tiles[spanY][bandX - 2] = '.';
  chasm.tiles[spanY][bandX + 2] = '.';
  const fordY = REGION_H - 3;
  chasm.tiles[fordY][bandX - 1] = '~';
  chasm.tiles[fordY][bandX] = '~';
  chasm.tiles[fordY][bandX + 1] = '~';
  chasm.tiles[fordY][bandX - 2] = '.';
  chasm.tiles[fordY][bandX + 2] = '.';
  carveCorridor(chasm.tiles, bandX - 2, spanY, bandX - 2, fordY, '.');
  carveCorridor(chasm.tiles, bandX + 2, spanY, bandX + 2, fordY, '.');
  const ropeRegion = route[Math.max(0, route.indexOf(chasmRegion) - 1)];
  place(ropeRegion, 'rope');
  place(chasmRegion, 'piton');

  // Scree, pines and spare gear in the wild regions.
  for (const region of regions) {
    const spots = freeTiles(region, rng);
    let used = 0;
    for (const spot of spots) {
      if (used >= 10) break;
      const roll = rng.next();
      if (roll < 0.35) region.tiles[spot.y][spot.x] = ',';
      else if (roll < 0.55) region.tiles[spot.y][spot.x] = 'T';
      used += 1;
    }
  }
  place(darkRegion, 'flare');
  place(rng.pick(middle.length > 0 ? middle : [clueRegion]), 'flare');
  place(rng.pick(route.slice(1)), 'ration');
  place(rng.pick(route.slice(1)), 'oil');
  place(rng.pick(route.slice(1)), 'piton');

  // Enemies scale with graph depth from the start; loot rides on some.
  for (const region of regions) {
    if (region.id === startRegion) continue;
    const depth = regionPath(startRegion, region.id).length - 1;
    const spots = freeTiles(region, rng);
    const kinds = [];
    if (region.id === questRegion && questKind === 'beast') kinds.push('beast');
    if (region.id === questRegion && questKind === 'curse') kinds.push('wraith', 'wraith');
    if (depth >= 1) kinds.push('crow');
    if (depth >= 2) kinds.push('hookjaw');
    if (depth >= 3 && region.id !== questRegion) kinds.push('ram');
    kinds.forEach((kind, i) => {
      if (spots[i]) {
        enemySpots.push({
          region: region.id, x: spots[i].x, y: spots[i].y, kind,
          loot: i === 0 && kind !== 'beast' ? rng.pick(['ration', 'piton', 'flare']) : null,
        });
      }
    });
  }

  const routeGates = [];
  for (let i = 0; i + 1 < route.length; i += 1) {
    const gate = regions[route[i]].gates.find((g) => g.to === route[i + 1]);
    if (gate) routeGates.push(gate.id);
  }
  const quest = QUESTS[questKind];
  const bearing = questRegion % 3 > startRegion % 3 ? 'east' : questRegion % 3 < startRegion % 3 ? 'west' : 'on';
  const climb = Math.floor(questRegion / 3) < Math.floor(startRegion / 3) ? 'north' : 'south';
  const clue = {
    text: `Cairn carving: "${quest.noun} waits in ${REGION_NAMES[questRegion]}, ${route.length - 1} regions ${climb}${bearing === 'on' ? '' : `-${bearing}`} of ${REGION_NAMES[startRegion]}. Ice guards the way — crampons. A span crosses the chasm; carry rope for the way home."`,
    questRegion,
    route,
  };

  const pass = {
    seed: String(seed), regions, start, questTile, cairn, questKind, quest,
    startRegion, questRegion, clueRegion, iceRegion, chasmRegion, darkRegion,
    route, gearSpots, enemySpots, clue, avalancheGate: null,
    span: { region: chasmRegion, x: bandX, y: spanY },
  };
  // The avalanche blocks a route gate only when the changed pass still
  // connects home by another way — the return is harder, never impossible.
  for (const gateId of routeGates) {
    pass.avalancheGate = gateId;
    if (passConnects(pass, 'back')) break;
    pass.avalancheGate = null;
  }
  pass.connectedOut = passConnects(pass, 'out');
  pass.connectedBack = passConnects(pass, 'back');
  return pass;
}
