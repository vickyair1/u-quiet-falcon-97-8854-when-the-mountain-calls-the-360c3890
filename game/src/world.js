// The run itself: one @ adventurer crossing the seeded pass on keyboard
// turns. The world owns the turn order — player verb, enemy intents fire,
// beasts reposition, new intents telegraph, the storm ticks — plus the quest,
// the changed return journey, and the run's end. Death ends the run.

import { generatePass, regionPath, REGION_W, REGION_H } from './passgen.js';
import { emptyPack, takeGear, spendGear, packLine } from './gear.js';
import { spawnEnemy, telegraphIntent, ENEMIES } from './enemies.js';
import { priceVerbs, previewDamage, shoveOutcome, stepOutcome, PLAYER_MAX_HP, RATION_HEAL, STORM_PERIOD } from './combat.js';
import { makeRng } from './rng.js';

const DIRS = { north: { x: 0, y: -1 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 }, east: { x: 1, y: 0 } };

/** Start a fresh run on a seed. */
export function createWorld(seed) {
  const pass = generatePass(seed);
  const depthOf = (regionId) => regionPath(pass.startRegion, regionId).length - 1;
  const enemies = pass.enemySpots.map((spot) => spawnEnemy(spot.kind, spot.region, spot.x, spot.y, spot.loot, depthOf(spot.region)));
  const world = {
    seed: String(seed),
    pass,
    player: {
      region: pass.start.region, x: pass.start.x, y: pass.start.y,
      hp: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP, footing: 2, pack: emptyPack(),
    },
    enemies,
    gearOnGround: pass.gearSpots.map((g) => ({ ...g, taken: false })),
    turn: 0,
    phase: 'out',
    questDone: false,
    channelTurns: 0,
    clueRead: false,
    litTurns: 0,
    blockedGate: null,
    over: null,
    log: [`The mountain calls. Seed ${seed}. Find the cairn clue, then ${pass.quest.verb.toLowerCase()}.`],
    stats: { strikes: 0, shoves: 0, pins: 0, braces: 0, steps: 0, gearSpent: 0, kills: 0, lootLost: 0 },
    rng: makeRng(`run:${seed}`),
  };
  refreshIntents(world);
  return world;
}

/** Storm level 0..5: rises every 20 turns, and jumps when the return begins. */
export function stormLevel(world) {
  return Math.min(5, Math.floor((world.turn + (world.stormBonus || 0)) / STORM_PERIOD) + (world.phase === 'back' ? 2 : 0));
}

function say(world, line) {
  world.log.push(line);
  if (world.log.length > 30) world.log.shift();
}

function tilesOf(world) {
  return world.pass.regions[world.player.region].tiles;
}

function enemyAt(world, region, x, y) {
  return world.enemies.find((e) => e.region === region && e.x === x && e.y === y && e.hp > 0);
}

function refreshIntents(world) {
  const tiles = tilesOf(world);
  for (const enemy of world.enemies) {
    if (enemy.hp > 0) telegraphIntent(enemy, world.player, world.pass.regions[enemy.region].tiles);
  }
  void tiles;
}

/** The enemy the price table focuses: adjacent first, else the nearest threat. */
export function focusEnemy(world) {
  const player = world.player;
  let best = null;
  let bestScore = Infinity;
  for (const enemy of world.enemies) {
    if (enemy.region !== player.region || enemy.hp <= 0) continue;
    const dist = Math.abs(enemy.x - player.x) + Math.abs(enemy.y - player.y);
    const score = dist - (enemy.intent && enemy.intent.tiles.some((t) => t.x === player.x && t.y === player.y) ? 2 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
}

function hurtPlayer(world, amount, cause) {
  if (amount <= 0) return;
  world.player.hp -= amount;
  say(world, `You take ${amount} (${cause}). HP ${Math.max(0, world.player.hp)}/${world.player.maxHp}.`);
  if (world.player.hp <= 0 && !world.over) {
    world.over = { won: false, cause: `Slain by ${cause} in ${world.pass.regions[world.player.region].name}, turn ${world.turn}.` };
    say(world, 'Death ends the run.');
  }
}

function killEnemy(world, enemy, lootKept) {
  enemy.hp = 0;
  world.stats.kills += 1;
  say(world, `${ENEMIES[enemy.kind].name} dies.`);
  if (enemy.loot) {
    if (lootKept) {
      world.gearOnGround.push({ region: enemy.region, x: enemy.x, y: enemy.y, kind: enemy.loot, taken: false });
      say(world, `It drops a ${enemy.loot}.`);
    } else {
      world.stats.lootLost += 1;
      say(world, `Its ${enemy.loot} is lost with it.`);
    }
  }
  if (enemy.kind === 'beast' && world.pass.questKind === 'beast' && !world.questDone) {
    completeQuest(world);
  }
}

/** The quest is settled: the pass changes behind you for the way home. */
export function completeQuest(world) {
  world.questDone = true;
  world.phase = 'back';
  const pass = world.pass;
  const chasm = pass.regions[pass.chasmRegion];
  for (let y = 0; y < REGION_H; y += 1) {
    for (let x = 0; x < REGION_W; x += 1) {
      if (chasm.tiles[y][x] === 'S') chasm.tiles[y][x] = ' ';
    }
  }
  world.blockedGate = pass.avalancheGate;
  const ice = pass.regions[pass.iceRegion];
  for (let y = 0; y < REGION_H; y += 1) {
    for (let x = 0; x < REGION_W; x += 1) {
      if (ice.tiles[y][x] === '=' && world.rng.chance(0.45)) ice.tiles[y][x] = '~';
    }
  }
  for (const regionId of pass.route.slice(1, -1).slice(0, 2)) {
    const region = pass.regions[regionId];
    for (let tries = 0; tries < 40; tries += 1) {
      const x = world.rng.int(2, REGION_W - 3);
      const y = world.rng.int(2, REGION_H - 3);
      if (region.tiles[y][x] === '.' && !enemyAt(world, regionId, x, y)) {
        world.enemies.push(spawnEnemy('hookjaw', regionId, x, y, null, regionPath(pass.startRegion, regionId).length - 1));
        break;
      }
    }
  }
  say(world, `${pass.quest.done}. THE PASS HAS CHANGED: the span is broken, an avalanche blocks a gate, ice melts, beasts wake. Get home.`);
}

function pickupHere(world) {
  const player = world.player;
  for (const gear of world.gearOnGround) {
    if (!gear.taken && gear.region === player.region && gear.x === player.x && gear.y === player.y) {
      if (takeGear(player.pack, gear.kind)) {
        gear.taken = true;
        say(world, `Picked up ${gear.kind}. Pack: ${packLine(player.pack)}.`);
      }
    }
  }
  const tiles = tilesOf(world);
  const here = tiles[player.y][player.x];
  if (here === 'C' && !world.clueRead) {
    world.clueRead = true;
    say(world, world.pass.clue.text);
  }
  if (here === '*' && !world.questDone) {
    if (world.pass.questKind === 'relic') {
      say(world, 'You lift the Sun Relic from its shrine.');
      completeQuest(world);
    } else if (world.pass.questKind === 'curse') {
      say(world, 'The Curse Stone hums. Stand here and CHANNEL (X) twice to break it.');
    } else {
      say(world, 'The Pass Beast lairs here. Drive it out.');
    }
  }
  if (here === '>' && world.phase === 'back' && world.questDone && !world.over) {
    world.over = { won: true, cause: `${world.pass.quest.done}, and you crossed the changed pass home in ${world.turn} turns.` };
    say(world, 'You are home. The mountain lets you go.');
  }
}

/** Breadth-first distances from the player over one region's walkable tiles. */
function playerDistances(world, regionId) {
  const tiles = world.pass.regions[regionId].tiles;
  const dist = new Map([[`${world.player.x},${world.player.y}`, 0]]);
  const queue = [{ x: world.player.x, y: world.player.y }];
  while (queue.length > 0) {
    const here = queue.shift();
    const d = dist.get(`${here.x},${here.y}`);
    for (const dir of Object.values(DIRS)) {
      const nx = here.x + dir.x;
      const ny = here.y + dir.y;
      if (!tiles[ny] || tiles[ny][nx] === undefined || tiles[ny][nx] === '#' || tiles[ny][nx] === ' ') continue;
      const k = `${nx},${ny}`;
      if (!dist.has(k)) {
        dist.set(k, d + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

function moveEnemyToward(world, enemy) {
  const player = world.player;
  if (enemy.region !== player.region || enemy.rooted > 0 || enemy.stunned > 0) return;
  if (enemy.kind === 'crow' && enemy.intent && enemy.intent.kind === 'shot') return;
  const tiles = world.pass.regions[enemy.region].tiles;
  const dist = playerDistances(world, enemy.region);
  const here = dist.get(`${enemy.x},${enemy.y}`);
  if (here === undefined) return;
  const neighbours = Object.values(DIRS)
    .map((dir) => ({ x: enemy.x + dir.x, y: enemy.y + dir.y }))
    .filter((spot) => tiles[spot.y] && tiles[spot.y][spot.x] !== '#' && tiles[spot.y][spot.x] !== ' '
      && !(spot.x === player.x && spot.y === player.y) && !enemyAt(world, enemy.region, spot.x, spot.y)
      && dist.has(`${spot.x},${spot.y}`));
  if (neighbours.length === 0) return;
  let chosen = null;
  if (enemy.kind === 'crow') {
    if (here <= 2) chosen = neighbours.sort((a, b) => dist.get(`${b.x},${b.y}`) - dist.get(`${a.x},${a.y}`))[0];
    else if (here > 5) chosen = neighbours.sort((a, b) => dist.get(`${a.x},${a.y}`) - dist.get(`${b.x},${b.y}`))[0];
    else chosen = neighbours.find((spot) => dist.get(`${spot.x},${spot.y}`) === here) || null;
  } else if (here > 1) {
    chosen = neighbours.sort((a, b) => dist.get(`${a.x},${a.y}`) - dist.get(`${b.x},${b.y}`))[0];
  }
  if (chosen) {
    enemy.x = chosen.x;
    enemy.y = chosen.y;
  }
}

function enemyPhase(world, braced) {
  const player = world.player;
  const hurt = previewDamage(world, player.x, player.y, braced, null);
  for (const enemy of world.enemies) {
    if (enemy.region !== player.region || enemy.hp <= 0 || !enemy.intent) continue;
    if (enemy.intent.kind === 'call' && enemy.rooted === 0 && enemy.blind === 0
      && world.enemies.filter((e) => e.kind === 'crow' && e.hp > 0 && e.region === enemy.region).length < 2) {
      const tiles = tilesOf(world);
      const spot = [{ x: enemy.x + 2, y: enemy.y }, { x: enemy.x - 2, y: enemy.y }, { x: enemy.x, y: enemy.y + 2 }]
        .find((s) => tiles[s.y] && tiles[s.y][s.x] !== '#' && tiles[s.y][s.x] !== ' ');
      if (spot) {
        world.enemies.push(spawnEnemy('crow', enemy.region, spot.x, spot.y, null, 2));
        say(world, 'The Beast calls a Scree Crow.');
      }
    }
    if (enemy.intent.kind === 'charge' && enemy.intent.tiles.some((t) => t.x === player.x && t.y === player.y)) {
      const tiles = tilesOf(world);
      const nx = player.x + enemy.facing.x;
      const ny = player.y + enemy.facing.y;
      if (tiles[ny] && tiles[ny][nx] !== '#' && tiles[ny][nx] !== ' ' && !enemyAt(world, player.region, nx, ny)) {
        player.x = nx;
        player.y = ny;
        say(world, 'The charge knocks you back.');
      } else if (tiles[ny] && tiles[ny][nx] === ' ') {
        hurtPlayer(world, 2, 'the chasm edge');
        player.footing = 0;
        say(world, 'You catch the chasm edge, footing gone.');
      }
      const ramNext = { x: enemy.x + enemy.facing.x * 2, y: enemy.y + enemy.facing.y * 2 };
      if (tiles[ramNext.y] && tiles[ramNext.y][ramNext.x] === '#') {
        enemy.stunned = 1;
        say(world, 'The Ram slams the rock and stuns itself.');
      }
    }
    if (enemy.intent.kind === 'drain' && enemy.blind === 0 && enemy.rooted === 0) {
      world.stormBonus = (world.stormBonus || 0) + 3;
      say(world, 'The wraith feeds the storm (+3 storm turns).');
    }
  }
  if (hurt.total > 0) hurtPlayer(world, hurt.total, hurt.sources.join(', '));
  for (const enemy of world.enemies) {
    if (enemy.hp <= 0) continue;
    enemy.flinched = false;
    if (enemy.intent && enemy.intent.kind === 'shot') enemy.cooldown = 1;
    else if (enemy.intent && enemy.intent.kind === 'aim') enemy.cooldown = 0;
    moveEnemyToward(world, enemy);
    if (enemy.rooted > 0) enemy.rooted -= 1;
    if (enemy.blind > 0) enemy.blind -= 1;
    if (enemy.stunned > 0) enemy.stunned -= 1;
    if (enemy.kind === 'beast') enemy.cycle += 1;
  }
  if (stormLevel(world) >= 2 && world.turn % 3 === 0 && !world.over) {
    const tiles = tilesOf(world);
    const here = tiles[player.y][player.x];
    const sheltered = here === 'T' || here === 'S' || here === 'R'
      || tiles[player.y - 1]?.[player.x] === '#' || tiles[player.y + 1]?.[player.x] === '#'
      || tiles[player.y]?.[player.x - 1] === '#' || tiles[player.y]?.[player.x + 1] === '#';
    const nx = player.x + 1;
    if (!sheltered && tiles[player.y][nx] !== '#' && tiles[player.y][nx] !== ' ' && !enemyAt(world, player.region, nx, player.y)) {
      player.x = nx;
      say(world, 'Storm wind pushes you east. Pines and rock give shelter.');
    }
  }
}

/**
 * Play one turn. Actions: {verb: 'strike'|'shove'|'pin'|'flare'|'oil'|'brace'|'ration'},
 * {move: 'north'|'south'|'west'|'east'} (bump a beast to strike it),
 * {bridge: dirName} spends a rope on an adjacent chasm, {channel: true} on
 * the Curse Stone, {wait: true}. Returns the priced verbs that were on offer.
 */
export function step(world, action) {
  if (world.over) return [];
  const player = world.player;
  const target = focusEnemy(world);
  const offered = priceVerbs(world, target);
  let braced = false;
  world.turn += 1;

  if (action.move) {
    const dir = DIRS[action.move];
    const nx = player.x + dir.x;
    const ny = player.y + dir.y;
    const bumped = enemyAt(world, player.region, nx, ny);
    if (bumped) {
      world.stats.strikes += 1;
      bumped.hp -= 2;
      bumped.flinched = true;
      say(world, `You strike the ${ENEMIES[bumped.kind].name} for 2 — it flinches, its intent spoiled by 1.`);
      if (bumped.hp <= 0) killEnemy(world, bumped, true);
      if (world.litTurns > 0) world.litTurns -= 1;
      pickupHere(world);
      if (!world.over) enemyPhase(world, false);
      pickupHere(world);
      refreshIntents(world);
      return offered;
    }
    const outcome = stepOutcome(world, action.move);
    if (!outcome.ok) {
      say(world, outcome.note);
      world.turn -= 1;
      return offered;
    }
    player.x = outcome.x;
    player.y = outcome.y;
    player.footing = Math.max(0, Math.min(3, player.footing + outcome.footingDelta));
    world.stats.steps += 1;
    const tiles = tilesOf(world);
    if (tiles[player.y][player.x] === '+') {
      const gate = world.pass.regions[player.region].gates.find((g) => g.x === player.x && g.y === player.y);
      if (gate && world.blockedGate === gate.id) {
        say(world, 'An avalanche blocks this gate. The pass has changed — find another way.');
        player.x -= dir.x;
        player.y -= dir.y;
      } else if (gate) {
        const back = world.pass.regions[gate.to].gates.find((g) => g.to === player.region);
        player.region = gate.to;
        player.x = back.x;
        player.y = back.y;
        say(world, `Region ${player.region + 1}/9: ${world.pass.regions[player.region].name}${world.pass.regions[player.region].dark ? ' (dark — FOV 3, flare lights it)' : ''}.`);
      }
    }
  } else if (action.bridge) {
    const dir = DIRS[action.bridge];
    const tiles = tilesOf(world);
    const nx = player.x + dir.x;
    const ny = player.y + dir.y;
    if (tiles[ny] && tiles[ny][nx] === ' ' && spendGear(player.pack, 'rope')) {
      tiles[ny][nx] = 'R';
      world.stats.gearSpent += 1;
      say(world, 'You bridge the chasm with rope.');
    } else {
      say(world, 'No chasm there, or no rope.');
      world.turn -= 1;
      return offered;
    }
  } else if (action.channel) {
    const tiles = tilesOf(world);
    if (tiles[player.y][player.x] === '*' && world.pass.questKind === 'curse' && !world.questDone) {
      world.channelTurns += 1;
      say(world, `Channeling the Curse Stone… ${world.channelTurns}/2.`);
      if (world.channelTurns >= 2) completeQuest(world);
    } else {
      say(world, 'Nothing to channel here.');
      world.turn -= 1;
      return offered;
    }
  } else if (action.wait) {
    player.footing = Math.min(3, player.footing + 1);
    say(world, 'You wait and regain footing.');
  } else if (action.verb) {
    const focus = action.target || target;
    const priced = offered.find((v) => v.id === action.verb);
    if (action.verb === 'strike' && focus) {
      world.stats.strikes += 1;
      focus.hp -= 2;
      focus.flinched = true;
      say(world, `You strike the ${ENEMIES[focus.kind].name} for 2 — it flinches, its intent spoiled by 1.`);
      if (focus.hp <= 0) killEnemy(world, focus, true);
    } else if (action.verb === 'shove' && focus) {
      world.stats.shoves += 1;
      if (player.footing >= 1) {
        player.footing -= 1;
        const shove = shoveOutcome(world, focus);
        say(world, `You shove the ${ENEMIES[focus.kind].name}: ${shove.note}.`);
        if (shove.dies) killEnemy(world, focus, false);
        else {
          focus.x = shove.x;
          focus.y = shove.y;
          if (shove.soaked) focus.rooted = 1;
          if (shove.dmg) focus.hp -= shove.dmg;
          if (shove.stun) focus.stunned = 1;
          if (focus.hp <= 0) killEnemy(world, focus, true);
        }
      } else {
        hurtPlayer(world, 1, 'a slipped shove');
      }
    } else if (action.verb === 'pin' && focus && spendGear(player.pack, 'piton')) {
      world.stats.pins += 1;
      world.stats.gearSpent += 1;
      focus.rooted = 2;
      say(world, `You pin the ${ENEMIES[focus.kind].name}. Its intent is cancelled.`);
    } else if (action.verb === 'flare' && focus && spendGear(player.pack, 'flare')) {
      world.stats.gearSpent += 1;
      focus.blind = 2;
      world.litTurns = 12;
      say(world, `Flare! The ${ENEMIES[focus.kind].name} is blinded; the dark lifts.`);
    } else if (action.verb === 'oil' && focus && spendGear(player.pack, 'oil')) {
      world.stats.gearSpent += 1;
      focus.rooted = 1;
      world.litTurns = 8;
      say(world, `Oil fire scares the ${ENEMIES[focus.kind].name} off its intent.`);
    } else if (action.verb === 'brace') {
      braced = true;
      world.stats.braces += 1;
      player.footing = Math.min(3, player.footing + 1);
      say(world, 'You brace behind your footing.');
    } else if (action.verb === 'ration' && spendGear(player.pack, 'ration')) {
      world.stats.gearSpent += 1;
      player.hp = Math.min(player.maxHp, player.hp + RATION_HEAL);
      say(world, `You eat. HP ${player.hp}/${player.maxHp}.`);
    } else if (priced && priced.id.startsWith('step-')) {
      return step(world, { move: priced.id.slice(5) });
    } else {
      say(world, 'That verb is not on offer here.');
      world.turn -= 1;
      return offered;
    }
  }

  if (world.litTurns > 0) world.litTurns -= 1;
  pickupHere(world);
  if (!world.over) enemyPhase(world, braced);
  pickupHere(world);
  refreshIntents(world);
  return offered;
}

/** The run's outcome report, shown at the end and read by the solver. */
export function runReport(world) {
  const won = world.over ? world.over.won : false;
  return {
    seed: world.seed,
    won,
    over: Boolean(world.over),
    cause: world.over ? world.over.cause : 'still climbing',
    quest: world.pass.quest.verb,
    questDone: world.questDone,
    turns: world.turn,
    hp: Math.max(0, world.player.hp),
    region: world.player.region + 1,
    pack: packLine(world.player.pack),
    stats: { ...world.stats },
  };
}
