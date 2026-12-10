// The pass's ordinary beasts. Each one telegraphs its next intent a full turn
// ahead — a lunge lane, a shot lane, a charge line — so every ordinary
// encounter is a priced decision, never a dice roll the player cannot see.

/** Enemy kinds: glyph, health, base damage and the intent it telegraphs. */
export const ENEMIES = {
  hookjaw: { glyph: 'h', name: 'Hookjaw', hp: 4, damage: 3, intent: 'lunge', blurb: 'lunges two tiles along its facing' },
  crow: { glyph: 'c', name: 'Scree Crow', hp: 2, damage: 2, intent: 'shot', blurb: 'shoots along its row or column; pines and rock block it' },
  ram: { glyph: 'r', name: 'Crag Ram', hp: 4, damage: 3, intent: 'charge', blurb: 'charges four tiles straight; rock stuns it, a side shove turns it' },
  wraith: { glyph: 'w', name: 'Curse Wraith', hp: 3, damage: 1, intent: 'drain', blurb: 'drains 1 HP and feeds the storm unless flared' },
  beast: { glyph: 'B', name: 'Pass Beast', hp: 8, damage: 3, intent: 'cycle', blurb: 'cycles lunge, sweep and a crow-call' },
};

/** Damage grows with depth into the pass, so prices rise as the run deepens. */
export function scaledDamage(kind, depth) {
  return ENEMIES[kind].damage + (depth >= 4 ? 1 : 0);
}

/** Create one enemy at a tile, carrying optional loot that a chasm shove loses. */
export function spawnEnemy(kind, region, x, y, loot, depth) {
  return {
    kind, region, x, y, loot: loot || null,
    hp: ENEMIES[kind].hp, maxHp: ENEMIES[kind].hp,
    damage: scaledDamage(kind, depth),
    facing: { x: -1, y: 0 },
    rooted: 0, blind: 0, stunned: 0, cycle: 0,
    intent: null,
  };
}

/**
 * Telegraph what this enemy will do next turn, aimed at the player when the
 * player shares its region. Returns the intent with its threatened tiles, so
 * the renderer can draw the lane and the price table can price against it.
 */
export function telegraphIntent(enemy, player, tiles) {
  if (enemy.rooted > 0 || enemy.stunned > 0 || enemy.blind > 0) {
    enemy.intent = { kind: 'held', tiles: [], text: `${ENEMIES[enemy.kind].name} is held` };
    return enemy.intent;
  }
  const dx = Math.sign(player.x - enemy.x);
  const dy = Math.sign(player.y - enemy.y);
  const sameRegion = player.region === enemy.region;
  const lane = (stepX, stepY, length) => {
    const out = [];
    for (let i = 1; i <= length; i += 1) {
      const x = enemy.x + stepX * i;
      const y = enemy.y + stepY * i;
      if (x < 0 || y < 0 || y >= tiles.length || x >= tiles[0].length) break;
      if (tiles[y][x] === '#') break;
      out.push({ x, y });
    }
    return out;
  };
  let kind = ENEMIES[enemy.kind].intent;
  if (kind === 'cycle') kind = ['lunge', 'sweep', 'call'][enemy.cycle % 3];
  if (!sameRegion || (dx === 0 && dy === 0)) {
    enemy.intent = { kind: 'prowl', tiles: [], text: `${ENEMIES[enemy.kind].name} prowls` };
    return enemy.intent;
  }
  if (kind === 'lunge') {
    const horizontal = Math.abs(player.x - enemy.x) >= Math.abs(player.y - enemy.y);
    enemy.facing = horizontal ? { x: dx, y: 0 } : { x: 0, y: dy };
    enemy.intent = {
      kind, tiles: lane(enemy.facing.x, enemy.facing.y, 2),
      text: `${ENEMIES[enemy.kind].name} will LUNGE ${enemy.damage}`,
    };
  } else if (kind === 'shot') {
    const horizontal = Math.abs(player.x - enemy.x) >= Math.abs(player.y - enemy.y);
    enemy.facing = horizontal ? { x: dx, y: 0 } : { x: 0, y: dy };
    if ((enemy.cooldown || 0) > 0) {
      enemy.intent = {
        kind: 'aim', tiles: lane(enemy.facing.x, enemy.facing.y, 8),
        text: `${ENEMIES[enemy.kind].name} is AIMING — shot fires next turn, cross now`,
      };
    } else {
      enemy.intent = {
        kind, tiles: lane(enemy.facing.x, enemy.facing.y, 8),
        text: `${ENEMIES[enemy.kind].name} will SHOOT ${enemy.damage} down its lane`,
      };
    }
  } else if (kind === 'charge') {
    const horizontal = Math.abs(player.x - enemy.x) >= Math.abs(player.y - enemy.y);
    enemy.facing = horizontal ? { x: dx, y: 0 } : { x: 0, y: dy };
    enemy.intent = {
      kind, tiles: lane(enemy.facing.x, enemy.facing.y, 4),
      text: `${ENEMIES[enemy.kind].name} will CHARGE ${enemy.damage} + knockback`,
    };
  } else if (kind === 'sweep') {
    const tilesAround = [];
    for (let yy = -1; yy <= 1; yy += 1) {
      for (let xx = -1; xx <= 1; xx += 1) {
        if (xx !== 0 || yy !== 0) tilesAround.push({ x: enemy.x + xx, y: enemy.y + yy });
      }
    }
    enemy.intent = { kind, tiles: tilesAround, text: `${ENEMIES[enemy.kind].name} will SWEEP ${enemy.damage} all around` };
  } else if (kind === 'call') {
    enemy.intent = { kind, tiles: [], text: `${ENEMIES[enemy.kind].name} will CALL a crow` };
  } else if (Math.abs(player.x - enemy.x) + Math.abs(player.y - enemy.y) <= 5) {
    enemy.intent = {
      kind: 'drain', tiles: [{ x: player.x, y: player.y }],
      text: `${ENEMIES[enemy.kind].name} will DRAIN 1 HP + storm`,
    };
  } else {
    enemy.intent = { kind: 'prowl', tiles: [], text: `${ENEMIES[enemy.kind].name} drifts closer` };
  }
  return enemy.intent;
}

/** True when a tile is threatened by this enemy's telegraphed intent. */
export function threatens(enemy, x, y) {
  if (!enemy.intent) return false;
  return enemy.intent.tiles.some((t) => t.x === x && t.y === y);
}
