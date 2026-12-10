// Priced combat: every verb against a telegraphed intent is previewed with
// its exact outcome before the player commits — HP, gear, footing, loot and
// position. The preview and the resolution run the same arithmetic, so the
// price table never lies, and no verb wins on every axis: strike trades HP,
// shove trades footing and terrain, pin and flare trade scarce gear, brace
// and rations trade turns against the storm clock.

import { ENEMIES, threatens } from './enemies.js';

export const PLAYER_MAX_HP = 16;
export const STRIKE_DAMAGE = 2;
export const RATION_HEAL = 6;
export const STORM_PERIOD = 20;

const DIRS = {
  north: { x: 0, y: -1 }, south: { x: 0, y: 1 },
  west: { x: -1, y: 0 }, east: { x: 1, y: 0 },
};

/** The tiles of the player's current region. */
export function regionTiles(world) {
  return world.pass.regions[world.player.region].tiles;
}

/** True when a pine or rock stands between a crow and a tile, blocking its shot. */
export function shotBlocked(tiles, fromX, fromY, toX, toY) {
  const stepX = Math.sign(toX - fromX);
  const stepY = Math.sign(toY - fromY);
  let x = fromX + stepX;
  let y = fromY + stepY;
  while (x !== toX || y !== toY) {
    if (tiles[y] && (tiles[y][x] === 'T' || tiles[y][x] === '#')) return true;
    x += stepX;
    y += stepY;
  }
  return false;
}

/**
 * Damage the player would take this enemy phase standing on (x, y), with the
 * given enemies already resolved (dead, rooted or blind ones deal nothing).
 * Braced damage is reduced by 2, never below 0.
 */
export function previewDamage(world, x, y, braced, resolved) {
  const tiles = regionTiles(world);
  let total = 0;
  const sources = [];
  for (const enemy of world.enemies) {
    if (enemy.region !== world.player.region || enemy.hp <= 0) continue;
    if (resolved && resolved.has(enemy)) continue;
    if (!enemy.intent || enemy.intent.kind === 'held' || enemy.intent.kind === 'prowl') continue;
    if (enemy.intent.kind === 'call' || enemy.intent.kind === 'aim') continue;
    if (enemy.intent.kind === 'drain') {
      total += 1;
      sources.push(`${ENEMIES[enemy.kind].name} drain 1`);
      continue;
    }
    if (!threatens(enemy, x, y)) continue;
    if (enemy.intent.kind === 'shot' && shotBlocked(tiles, enemy.x, enemy.y, x, y)) continue;
    const raw = enemy.flinched ? Math.max(0, enemy.damage - 1) : enemy.damage;
    const dealt = braced ? Math.max(0, raw - 2) : raw;
    total += dealt;
    sources.push(`${ENEMIES[enemy.kind].name} ${enemy.intent.kind} ${dealt}`);
  }
  return { total, sources };
}

/** Where a shove sends an enemy: one tile, sliding on ice, dying in a chasm. */
export function shoveOutcome(world, enemy) {
  const tiles = regionTiles(world);
  const player = world.player;
  const dx = Math.sign(enemy.x - player.x);
  const dy = Math.sign(enemy.y - player.y);
  let x = enemy.x + dx;
  let y = enemy.y + dy;
  if (x < 0 || y < 0 || y >= tiles.length || x >= tiles[0].length) {
    return { x: enemy.x, y: enemy.y, dies: false, soaked: false, dmg: 2, stun: true, note: 'pinned against the rock — 2 damage, stunned' };
  }
  const first = tiles[y][x];
  if (first === '#') return { x: enemy.x, y: enemy.y, dies: false, soaked: false, dmg: 2, stun: true, note: 'slams the rock — 2 damage, stunned' };
  if (first === ' ') return { x, y, dies: true, soaked: false, note: 'falls into the chasm — its loot is lost' };
  if (first === '=') {
    let slides = 0;
    while (tiles[y] && tiles[y][x] === '=' && slides < 3) {
      const nx = x + dx;
      const ny = y + dy;
      if (!tiles[ny] || tiles[ny][nx] === '#' || tiles[ny][nx] === undefined) break;
      x = nx;
      y = ny;
      slides += 1;
      if (tiles[y][x] === ' ') return { x, y, dies: true, soaked: false, note: 'slides off the ice into the chasm — loot lost' };
    }
    return { x, y, dies: false, soaked: false, note: `slides ${slides + 1} tiles on the ice` };
  }
  if (first === '~') return { x, y, dies: false, soaked: true, note: 'lands in meltwater, soaked — intent cancelled' };
  if (first === ',') return { x, y, dies: false, soaked: false, note: 'crashes through scree — noise wakes the region' };
  return { x, y, dies: false, soaked: false, note: 'shoved one tile' };
}

/** The tile a step ends on, after ice slides and terrain footing costs. */
export function stepOutcome(world, dirName) {
  const tiles = regionTiles(world);
  const player = world.player;
  const dir = DIRS[dirName];
  let x = player.x + dir.x;
  let y = player.y + dir.y;
  if (!tiles[y] || tiles[y][x] === undefined || tiles[y][x] === '#') {
    return { ok: false, x: player.x, y: player.y, footingDelta: 0, note: 'rock blocks the step' };
  }
  if (tiles[y][x] === ' ') {
    return { ok: false, x: player.x, y: player.y, footingDelta: 0, note: 'chasm — needs a rope bridge' };
  }
  let footingDelta = 0;
  let note = `step ${dirName}`;
  if (tiles[y][x] === '=' && player.pack.crampons === 0) {
    footingDelta = -1;
    const nx = x + dir.x;
    const ny = y + dir.y;
    // A slide stops short of a beast: you never end a step sharing its tile.
    const beastThere = world.enemies.some((e) => e.region === player.region && e.x === nx && e.y === ny && e.hp > 0);
    if (tiles[ny] && tiles[ny][nx] !== '#' && tiles[ny][nx] !== ' ' && tiles[ny][nx] !== undefined && !beastThere) {
      x = nx;
      y = ny;
      note = `step ${dirName}, slide on ice (no crampons)`;
    } else {
      note = `step ${dirName} onto ice (no crampons)`;
    }
  } else if (tiles[y][x] === ',') {
    footingDelta = -1;
    note = `step ${dirName} through scree`;
  } else if (tiles[y][x] === '~') {
    footingDelta = -1;
    note = `step ${dirName} through meltwater`;
  }
  return { ok: true, x, y, footingDelta, note };
}

function verbLine(id, label, outcome) {
  return { id, label, ...outcome };
}

/**
 * Price every verb against the focused enemy. Each entry carries the exact
 * outcome vector the resolver will produce: player HP change after the enemy
 * phase, enemy HP change, gear spent, footing change, loot kept or lost, and
 * the resulting position. The UI prints these; the solver bot chooses by them.
 */
export function priceVerbs(world, target) {
  const player = world.player;
  const verbs = [];
  const adjacent = target && Math.abs(target.x - player.x) + Math.abs(target.y - player.y) === 1;

  if (target && adjacent) {
    const kills = target.hp <= STRIKE_DAMAGE;
    const resolved = kills ? new Set([target]) : null;
    target.flinched = true;
    const hurt = previewDamage(world, player.x, player.y, false, resolved);
    target.flinched = false;
    verbs.push(verbLine('strike', `STRIKE ${ENEMIES[target.kind].name}`, {
      hpDelta: -hurt.total, enemyHpDelta: -STRIKE_DAMAGE, enemyDies: kills,
      gearSpent: null, footingDelta: 0, lootKept: true, x: player.x, y: player.y,
      text: kills
        ? `deals ${STRIKE_DAMAGE} — ${ENEMIES[target.kind].name} dies, loot kept${hurt.total > 0 ? ` · other intents hit you for ${hurt.total}` : ' · you take nothing'}`
        : `deals ${STRIKE_DAMAGE} (HP ${target.hp}→${target.hp - STRIKE_DAMAGE}) · you take ${hurt.total} (${hurt.sources.join(', ') || 'no intent lands'})`,
    }));

    const shove = shoveOutcome(world, target);
    const shoveDmg = shove.dmg || 0;
    const shoveKills = shove.dies || target.hp <= shoveDmg;
    const shoveResolved = shove.dies || shove.soaked || shove.stun || shoveKills ? new Set([target]) : null;
    const shoveHurt = player.footing >= 1
      ? previewDamage(world, player.x, player.y, false, shoveResolved)
      : { total: 1, sources: ['you slip'] };
    verbs.push(verbLine('shove', `SHOVE ${ENEMIES[target.kind].name}`, {
      hpDelta: -shoveHurt.total, enemyHpDelta: shove.dies ? -target.hp : -shoveDmg, enemyDies: shoveKills,
      gearSpent: null, footingDelta: player.footing >= 1 ? -1 : 0, lootKept: !shove.dies,
      x: player.x, y: player.y, shove,
      text: player.footing >= 1
        ? `${shove.note} · footing ${player.footing}→${player.footing - 1} · you take ${shoveHurt.total}`
        : 'no footing — you slip and take 1; BRACE first to regain footing',
    }));

    if (player.pack.piton > 0) {
      const pinHurt = previewDamage(world, player.x, player.y, false, new Set([target]));
      verbs.push(verbLine('pin', `PIN ${ENEMIES[target.kind].name} (piton)`, {
        hpDelta: -pinHurt.total, enemyHpDelta: 0, enemyDies: false,
        gearSpent: 'piton', footingDelta: 0, lootKept: true, x: player.x, y: player.y,
        text: `intent cancelled, rooted 1 turn · pitons ${player.pack.piton}→${player.pack.piton - 1} · you take ${pinHurt.total}`,
      }));
    }
  }

  if (target && player.pack.flare > 0) {
    const flareHurt = previewDamage(world, player.x, player.y, false, new Set([target]));
    verbs.push(verbLine('flare', `FLARE ${ENEMIES[target.kind].name}`, {
      hpDelta: -flareHurt.total, enemyHpDelta: 0, enemyDies: false,
      gearSpent: 'flare', footingDelta: 0, lootKept: true, x: player.x, y: player.y,
      text: `blinded 2 turns, intent cancelled · flares ${player.pack.flare}→${player.pack.flare - 1} · you take ${flareHurt.total}`,
    }));
  }

  if (target && player.pack.oil > 0) {
    const oilHurt = previewDamage(world, player.x, player.y, false, new Set([target]));
    verbs.push(verbLine('oil', `OIL ${ENEMIES[target.kind].name}`, {
      hpDelta: -oilHurt.total, enemyHpDelta: 0, enemyDies: false,
      gearSpent: 'oil', footingDelta: 0, lootKept: true, x: player.x, y: player.y,
      text: `scared off its intent, retreats · oil ${player.pack.oil}→${player.pack.oil - 1} · you take ${oilHurt.total}`,
    }));
  }

  const braceHurt = previewDamage(world, player.x, player.y, true, null);
  verbs.push(verbLine('brace', 'BRACE', {
    hpDelta: -braceHurt.total, enemyHpDelta: 0, enemyDies: false,
    gearSpent: null, footingDelta: Math.min(3, player.footing + 1) - player.footing,
    lootKept: true, x: player.x, y: player.y,
    text: `damage cut by 2 per hit · footing ${player.footing}→${Math.min(3, player.footing + 1)} · you take ${braceHurt.total} · storm ${world.turn % STORM_PERIOD}/${STORM_PERIOD}`,
  }));

  for (const dirName of Object.keys(DIRS)) {
    const step = stepOutcome(world, dirName);
    if (!step.ok) continue;
    const stepHurt = previewDamage(world, step.x, step.y, false, null);
    verbs.push(verbLine(`step-${dirName}`, `STEP ${dirName}`, {
      hpDelta: -stepHurt.total, enemyHpDelta: 0, enemyDies: false,
      gearSpent: null, footingDelta: step.footingDelta, lootKept: true, x: step.x, y: step.y,
      text: `${step.note} · you take ${stepHurt.total}${stepHurt.sources.length > 0 ? ` (${stepHurt.sources.join(', ')})` : ' — clear of every lane'}`,
    }));
  }

  if (player.pack.ration > 0 && player.hp < PLAYER_MAX_HP) {
    const eatHurt = previewDamage(world, player.x, player.y, false, null);
    const healed = Math.min(RATION_HEAL, PLAYER_MAX_HP - player.hp);
    verbs.push(verbLine('ration', 'EAT ration', {
      hpDelta: healed - eatHurt.total, enemyHpDelta: 0, enemyDies: false,
      gearSpent: 'ration', footingDelta: 0, lootKept: true, x: player.x, y: player.y,
      text: `+${healed} HP · intents still fire for ${eatHurt.total} · net ${healed - eatHurt.total >= 0 ? '+' : ''}${healed - eatHurt.total} HP`,
    }));
  }

  return verbs;
}

/**
 * One number for comparing priced verbs over two turns: this turn's HP and
 * progress, plus next turn's price. A kill, a pin or a soak ends the threat's
 * future prices; a strike brings the kill closer; bracing or stepping leaves
 * the threat alive to price you again, so they pay a persistence cost. Death
 * is catastrophic. Because the terms read live HP, footing, gear, terrain
 * and the enemy's remaining health, the best verb moves with the state
 * instead of settling on one answer.
 */
export function verbScore(world, verb, target) {
  const player = world.player;
  const hpAfter = player.hp + verb.hpDelta;
  if (hpAfter <= 0) return -1000 + hpAfter;
  let score = verb.hpDelta * 3;
  score += -verb.enemyHpDelta * 1.7;
  if (verb.enemyDies) score += 5;
  if (verb.gearSpent) score -= 1.3;
  score += verb.footingDelta * 0.6;
  if (!verb.lootKept) score -= 1.8;
  if (target) {
    const resolved = verb.enemyDies || verb.id === 'pin' || verb.id === 'flare' || verb.id === 'oil'
      || (verb.id === 'shove' && verb.shove && (verb.shove.soaked || verb.shove.dies || verb.shove.stun));
    const resolvedSet = resolved ? new Set([target]) : null;
    let nextThreat = previewDamage(world, verb.x, verb.y, false, resolvedSet).total;
    if (verb.id === 'strike' && !verb.enemyDies) nextThreat = Math.max(0, nextThreat - target.damage * 0.5);
    score -= nextThreat * 0.9;
    if (verb.enemyDies && target.loot && verb.lootKept) score += 1.5;
  }
  return score;
}
