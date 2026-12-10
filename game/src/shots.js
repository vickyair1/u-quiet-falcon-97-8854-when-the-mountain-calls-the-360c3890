// Screenshot scenes (?shot=cover|map|return|end). Each scene is reached by
// really playing the game with the solver bot — the cover is the best priced
// encounter the bot actually walked into, the return is the changed pass on
// the way home, the end is a hurried run played to its outcome. Same seed,
// same frames, every time.

import { step, focusEnemy } from './world.js';
import { botAction, pathAction } from './solver.js';
import { priceVerbs } from './combat.js';

/**
 * How cover-worthy a frame is: priced choices that genuinely trade against
 * each other, live lanes, real tension. A free kill at full health shows a
 * price table but no decision, so aggression that costs HP, a second lane
 * to price against, and a wounded climber all raise the score — the cover
 * must show an ordinary encounter where the best verb is not obvious.
 */
export function coverScore(world) {
  const focus = focusEnemy(world);
  if (!focus) return -1;
  const verbs = priceVerbs(world, focus);
  const vectors = new Set(verbs.map((v) => `${v.hpDelta}|${v.enemyHpDelta}|${v.gearSpent}|${v.footingDelta}|${v.lootKept}|${v.x},${v.y}`));
  const lanes = world.enemies.filter((e) => e.region === world.player.region && e.hp > 0
    && e.intent && e.intent.tiles.some((t) => t.x === world.player.x && t.y === world.player.y)).length;
  const adjacent = Math.abs(focus.x - world.player.x) + Math.abs(focus.y - world.player.y) === 1 ? 3 : 0;
  const tension = world.player.hp <= 10 ? 3 : 0;
  const costlyAggression = verbs.some((v) => (v.id === 'strike' || v.id === 'shove') && v.hpDelta < 0) ? 4 : 0;
  const freeKill = verbs.some((v) => v.id === 'strike' && v.enemyDies && v.hpDelta === 0) ? -5 : 0;
  const gearChoice = verbs.some((v) => v.gearSpent) ? 2 : 0;
  return vectors.size * 2 + lanes * 3 + adjacent + tension + costlyAggression + freeKill + gearChoice + (world.clueRead ? 1 : 0);
}

function snapshot(world) {
  return JSON.parse(JSON.stringify({
    seed: world.seed, turn: world.turn, phase: world.phase,
    questDone: world.questDone, channelTurns: world.channelTurns,
    clueRead: world.clueRead, litTurns: world.litTurns, blockedGate: world.blockedGate,
    over: world.over, log: world.log, stats: world.stats,
    player: world.player, enemies: world.enemies, gearOnGround: world.gearOnGround,
    regions: world.pass.regions.map((r) => ({ tiles: r.tiles })),
  }));
}

function restore(world, snap) {
  world.turn = snap.turn;
  world.phase = snap.phase;
  world.questDone = snap.questDone;
  world.channelTurns = snap.channelTurns;
  world.clueRead = snap.clueRead;
  world.litTurns = snap.litTurns;
  world.blockedGate = snap.blockedGate;
  world.over = snap.over;
  world.log = snap.log;
  world.stats = snap.stats;
  world.player = snap.player;
  world.enemies = snap.enemies;
  world.gearOnGround = snap.gearOnGround;
  snap.regions.forEach((saved, i) => {
    world.pass.regions[i].tiles = saved.tiles;
  });
}

/** A hurried player for the end scene: strikes, never pins, eats late. */
function hurriedAction(world) {
  const focus = focusEnemy(world);
  const adjacent = focus && Math.abs(focus.x - world.player.x) + Math.abs(focus.y - world.player.y) === 1;
  if (adjacent) return { verb: 'strike', target: focus };
  const action = botAction(world);
  if (action.verb === 'pin' || action.verb === 'flare' || action.verb === 'brace') {
    return { move: 'east' };
  }
  return action;
}

/**
 * Play `world` to the named scene and return the view to render:
 * cover (best priced encounter), map (nine-region overview after the clue),
 * return (the changed pass on the way home), end (a run played out).
 */
export function stageShot(name, world) {
  if (name === 'cover') {
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < 500 && !world.over; i += 1) {
      const score = coverScore(world);
      if (score > bestScore) {
        bestScore = score;
        best = snapshot(world);
      }
      if (bestScore >= 24) break;
      const focus = focusEnemy(world);
      const adjacent = focus && Math.abs(focus.x - world.player.x) + Math.abs(focus.y - world.player.y) === 1;
      if (focus && !adjacent && world.clueRead) {
        const seek = pathAction(world, { region: focus.region, x: focus.x, y: focus.y });
        step(world, seek || botAction(world));
      } else {
        step(world, botAction(world));
      }
    }
    if (best) restore(world, best);
    return { view: 'play', coverScore: bestScore };
  }
  if (name === 'map') {
    for (let i = 0; i < 300 && !world.over && !(world.clueRead && world.player.region !== world.pass.startRegion); i += 1) {
      step(world, botAction(world));
    }
    return { view: 'map' };
  }
  if (name === 'return') {
    for (let i = 0; i < 900 && !world.over; i += 1) {
      if (world.phase === 'back' && (world.player.region === world.pass.chasmRegion || world.player.region === world.pass.iceRegion)) break;
      step(world, botAction(world));
    }
    return { view: 'play' };
  }
  if (name === 'end') {
    for (let i = 0; i < 900 && !world.over; i += 1) {
      step(world, hurriedAction(world));
    }
    for (let i = 0; i < 2000 && !world.over; i += 1) {
      step(world, botAction(world));
    }
    return { view: 'play' };
  }
  return { view: 'play' };
}
