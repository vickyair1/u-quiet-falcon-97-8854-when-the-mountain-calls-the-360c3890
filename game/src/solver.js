// The solver bot: a careful player written against the same priced verbs a
// human sees. It stages the screenshots by really playing, and it measures
// the game in validation — win rate over seeds, verb dominance, unwinnable
// passes. It paths with Dijkstra over the whole pass, gates included, spends
// rope on chasms, channels the curse, and fights by the price table.

import { REGION_W, REGION_H, regionPath } from './passgen.js';

/** Region-graph distance between two regions. */
export function regionDistance(a, b) {
  return Math.max(0, regionPath(a, b).length - 1);
}
import { step, focusEnemy, runReport } from './world.js';
import { priceVerbs, verbScore, previewDamage, stepOutcome } from './combat.js';
import { makeRng } from './rng.js';
import { packPieces } from './gear.js';

const DIRS = [
  { name: 'east', x: 1, y: 0 }, { name: 'west', x: -1, y: 0 },
  { name: 'south', x: 0, y: 1 }, { name: 'north', x: 0, y: -1 },
];

function tileWalkable(world, ch) {
  if (ch === '#' || ch === undefined) return false;
  if (ch === 'S' && world.phase === 'back') return false;
  return true;
}

function enemyBlocks(world, region, x, y) {
  return world.enemies.some((e) => e.region === region && e.x === x && e.y === y && e.hp > 0);
}

/**
 * Dijkstra from the player to a target tile; returns the first action.
 * `penalty` optionally prices specific tiles (key "r:x,y") higher — used to
 * break two-tile cycles without destabilising ordinary pathing.
 */
export function pathAction(world, target, penalty = null) {
  const player = world.player;
  const key = (r, x, y) => `${r}:${x},${y}`;
  const gearTiles = new Set(world.gearOnGround.filter((g) => !g.taken).map((g) => key(g.region, g.x, g.y)));
  const threatDamage = new Map();
  for (const enemy of world.enemies) {
    if (enemy.region !== player.region || enemy.hp <= 0 || !enemy.intent) continue;
    for (const t of enemy.intent.tiles) {
      const k = key(player.region, t.x, t.y);
      threatDamage.set(k, (threatDamage.get(k) || 0) + enemy.damage);
    }
  }
  const dist = new Map([[key(player.region, player.x, player.y), 0]]);
  const first = new Map();
  const heap = [{ r: player.region, x: player.x, y: player.y, d: 0 }];
  const pushHeap = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (heap[parent].d <= heap[i].d) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heap.length && heap[left].d < heap[smallest].d) smallest = left;
        if (right < heap.length && heap[right].d < heap[smallest].d) smallest = right;
        if (smallest === i) break;
        [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
        i = smallest;
      }
    }
    return top;
  };
  while (heap.length > 0) {
    const here = popHeap();
    if (here.d > (dist.get(key(here.r, here.x, here.y)) ?? Infinity)) continue;
    if (here.r === target.region && here.x === target.x && here.y === target.y) {
      return first.get(key(here.r, here.x, here.y)) || null;
    }
    const region = world.pass.regions[here.r];
    for (const dir of DIRS) {
      const nx = here.x + dir.x;
      const ny = here.y + dir.y;
      if (nx < 0 || ny < 0 || nx >= REGION_W || ny >= REGION_H) continue;
      const ch = region.tiles[ny][nx];
      let nr = here.r;
      let tx = nx;
      let ty = ny;
      let cost = 1;
      let action = { move: dir.name };
      if (ch === ' ') {
        // Bridging turns the chasm tile itself into a rope bridge, so the
        // search reaches that tile (cost: the bridge turn plus the step).
        // The first action returned is the bridge; the next turn's search
        // then walks over the finished bridge.
        if (player.pack.rope <= 0) continue;
        cost = 3;
        action = { bridge: dir.name };
      } else if (!tileWalkable(world, ch)) {
        continue;
      } else {
        // Land where the real step lands: without crampons an ice tile
        // slides you one tile further (stepOutcome's rule), so the search
        // must price the landing tile, not the ice tile it passes over —
        // pricing the ice tile plans stops the slide never makes.
        if (ch === '=' && player.pack.crampons === 0 && !enemyBlocks(world, here.r, nx, ny)) {
          const sx = nx + dir.x;
          const sy = ny + dir.y;
          const sch = region.tiles[sy] && region.tiles[sy][sx];
          if (sch !== undefined && sch !== '#' && sch !== ' ' && !enemyBlocks(world, here.r, sx, sy)) {
            tx = sx;
            ty = sy;
          }
        }
        if (region.tiles[ty][tx] === '+') {
          const gate = region.gates.find((g) => g.x === tx && g.y === ty);
          if (!gate || world.blockedGate === gate.id) continue;
          const back = world.pass.regions[gate.to].gates.find((g) => g.to === here.r);
          nr = gate.to;
          tx = back.x;
          ty = back.y;
        }
      }
      if (enemyBlocks(world, nr, tx, ty) && !(nr === target.region && tx === target.x && ty === target.y)) {
        cost += 6;
      }
      const hurt = nr === player.region ? (threatDamage.get(key(nr, tx, ty)) || 0) : 0;
      // While committing, lanes are priced as tolls, not walls: pushing
      // through a crow's lane ends the dance that caution prolongs.
      cost += hurt * ((world._commit || 0) > 0 ? 1 : 3);
      if (ch === '=' && player.pack.crampons === 0) cost += 1;
      if (ch === ',' || ch === '~') cost += 0.5;
      if (gearTiles.has(key(nr, tx, ty))) cost = Math.max(0.2, cost - 2.5);
      if (penalty) cost += penalty.get(key(nr, tx, ty)) || 0;
      // No trail penalty here: pricing recently-visited tiles makes the
      // cheapest first step flip as the trail moves, and the bot paces
      // between two tiles forever. The trail disciplines combat choices
      // (botAction), where retreat is the failure mode; geography stays
      // stable so a shortest path's first step stays its first step.
      const k = key(nr, tx, ty);
      const nd = here.d + cost;
      if (dist.get(k) === undefined || nd < dist.get(k)) {
        dist.set(k, nd);
        const origin = first.get(key(here.r, here.x, here.y));
        first.set(k, origin || action);
        pushHeap({ r: nr, x: tx, y: ty, d: nd });
      }
    }
  }
  return null;
}

function gearTarget(world, kind) {
  const spot = world.gearOnGround.find((g) => !g.taken && g.kind === kind);
  return spot ? { region: spot.region, x: spot.x, y: spot.y } : null;
}

/** The bot's current objective tile, in the order a careful run needs them. */
export function botObjective(world) {
  const pass = world.pass;
  if (world.phase === 'back') {
    // The changed pass is the deadliest leg: a wounded climber detours one
    // region for food rather than limping home through fresh beasts.
    if (world.player.hp <= 6 && world.player.pack.ration === 0) {
      const spot = world.gearOnGround.find((g) => !g.taken && g.kind === 'ration'
        && regionDistance(world.player.region, g.region) <= 1);
      if (spot) return { region: spot.region, x: spot.x, y: spot.y, label: 'ration' };
    }
    return { region: pass.start.region, x: pass.start.x, y: pass.start.y, label: 'home' };
  }
  if (!world.clueRead) return { region: pass.cairn.region, x: pass.cairn.x, y: pass.cairn.y, label: 'clue' };
  if (world.player.pack.crampons === 0 && !(world._skipGear && world._skipGear.crampons)) {
    const spot = gearTarget(world, 'crampons');
    if (spot) return { ...spot, label: 'crampons' };
  }
  if (world.player.pack.rope === 0 && !(world._skipGear && world._skipGear.rope)) {
    const spot = gearTarget(world, 'rope');
    if (spot) return { ...spot, label: 'rope' };
  }
  if (world.player.hp <= 7 && world.player.pack.ration === 0) {
    // A wounded climber detours for food up to two regions away; pressing on
    // at 3 HP into a beast's lane is how runs end.
    const spot = world.gearOnGround
      .filter((g) => !g.taken && g.kind === 'ration' && regionDistance(world.player.region, g.region) <= 2)
      .sort((a, b) => regionDistance(world.player.region, a.region) - regionDistance(world.player.region, b.region))[0];
    if (spot) return { region: spot.region, x: spot.x, y: spot.y, label: 'ration' };
  }
  if (pass.questKind === 'beast' && world.player.region === pass.questRegion) {
    const beast = world.enemies.find((e) => e.kind === 'beast' && e.hp > 0);
    if (beast) return { region: beast.region, x: beast.x, y: beast.y, label: 'beast' };
  }
  return { region: pass.questTile.region, x: pass.questTile.x, y: pass.questTile.y, label: 'quest' };
}

/**
 * A copy of the world for lookahead; the copy's rng is reseeded. Only the
 * mutable state is copied field by field: the pass itself is shared, and
 * tile rows are backed up only for the regions a lookahead step can change
 * (the player's region, where a rope bridge lands, plus the chasm and ice
 * regions the quest completion rewrites). Intent tile lists are never
 * mutated in place, so clones may share them.
 */
export function cloneWorld(world) {
  const player = world.player;
  const copy = {
    seed: world.seed, turn: world.turn, phase: world.phase,
    questDone: world.questDone, channelTurns: world.channelTurns,
    clueRead: world.clueRead, litTurns: world.litTurns, blockedGate: world.blockedGate,
    stormBonus: world.stormBonus || 0,
    over: world.over ? { ...world.over } : null,
    log: [], stats: { ...world.stats },
    player: { ...player, pack: { ...player.pack } },
    enemies: world.enemies.map((e) => ({
      ...e, facing: { ...e.facing },
      intent: e.intent ? { ...e.intent } : null,
    })),
    gearOnGround: world.gearOnGround.map((g) => ({ ...g })),
    _skipGear: world._skipGear ? { ...world._skipGear } : undefined,
  };
  copy.pass = world.pass;
  const mutable = [...new Set([player.region, world.pass.chasmRegion, world.pass.iceRegion])];
  copy.tilesBackup = mutable.map((id) => ({
    id, rows: world.pass.regions[id].tiles.map((row) => row.slice()),
  }));
  copy.rng = makeRng(`clone:${world.seed}:${world.turn}`);
  return copy;
}

function restoreTiles(world) {
  if (!world.tilesBackup) return;
  for (const saved of world.tilesBackup) {
    world.pass.regions[saved.id].tiles = saved.rows.map((row) => row.slice());
  }
}

/** How good a world state is: survival, progress, resources, objective range. */
export function stateScore(world) {
  if (world.over) return world.over.won ? 10000 : -10000;
  const player = world.player;
  const objective = botObjective(world);
  const regionHops = objective.region === player.region
    ? 0
    : (world.pass.route.length > 0 ? regionDistance(player.region, objective.region) : 1);
  const range = regionHops * 24
    + (objective.region === player.region
      ? Math.abs(objective.x - player.x) + Math.abs(objective.y - player.y)
      : 9);
  // A rooted, blind or stunned beast is a threat paused, not a threat at
  // full price: counting it at 40% is what makes PIN and FLARE worth their
  // gear in the search. Standing in a telegraphed lane costs beyond this
  // turn's damage, because the beast re-aims from there.
  const enemyHp = world.enemies
    .filter((e) => e.region === player.region && e.hp > 0)
    .reduce((sum, e) => sum + e.hp * ((e.rooted > 0 || e.blind > 0 || e.stunned > 0) ? 0.4 : 1), 0);
  const exposure = previewDamage(world, player.x, player.y, false, null).total;
  const beast = world.enemies.find((e) => e.kind === 'beast' && e.hp > 0);
  const beastTerm = world.pass.questKind === 'beast' && beast ? -beast.hp * 6 : 0;
  return player.hp * 3.4 - enemyHp * 2.2 - exposure * 2.0 + beastTerm + (world.questDone ? 40 : 0)
    + player.footing * 0.6 + packPieces(player.pack) * 1.1 - range * 1.1 - world.turn * 0.07;
}

/**
 * Two-ply verb evaluation: play the verb in a cloned world, then take the
 * best follow-up verb there. This sees the kill two strikes away and the
 * brace loop that never ends, which one-ply pricing cannot.
 */
export function evaluateVerb(world, verb, focus) {
  const clone = cloneWorld(world);
  const action = verb.id.startsWith('step-')
    ? { move: verb.id.slice(5) }
    : { verb: verb.id, target: clone.enemies.find((e) => e.region === focus.region && e.x === focus.x && e.y === focus.y && e.kind === focus.kind) };
  step(clone, action);
  restoreTiles(clone);
  if (clone.over) return clone.over.won ? 10000 : -10000;
  const firstScore = stateScore(clone);
  let bestSecond = firstScore;
  const cloneFocus = focusEnemy(clone);
  if (cloneFocus) {
    // Second ply over the three follow-ups the one-ply price ranks highest:
    // the deep search still sees the kill two strikes away, at a third of
    // the clones.
    const follows = priceVerbs(clone, cloneFocus)
      .sort((a, b) => verbScore(clone, b, cloneFocus) - verbScore(clone, a, cloneFocus))
      .slice(0, 3);
    for (const follow of follows) {
      const second = cloneWorld(clone);
      const followAction = follow.id.startsWith('step-')
        ? { move: follow.id.slice(5) }
        : { verb: follow.id, target: second.enemies.find((e) => e.region === cloneFocus.region && e.x === cloneFocus.x && e.y === cloneFocus.y && e.kind === cloneFocus.kind) };
      step(second, followAction);
      restoreTiles(second);
      const value = second.over ? (second.over.won ? 10000 : -10000) : stateScore(second);
      if (value > bestSecond) bestSecond = value;
    }
  }
  return firstScore * 0.45 + bestSecond * 0.55;
}

/** Where an action leaves the player, as a "region:x,y" key (gates included). */
function landingKey(world, action) {
  const player = world.player;
  if (!action || !action.move) return `${player.region}:${player.x},${player.y}`;
  const outcome = stepOutcome(world, action.move);
  if (!outcome.ok) return `${player.region}:${player.x},${player.y}`;
  const region = world.pass.regions[player.region];
  if (region.tiles[outcome.y][outcome.x] === '+') {
    const gate = region.gates.find((g) => g.x === outcome.x && g.y === outcome.y);
    if (gate && world.blockedGate !== gate.id) {
      const back = world.pass.regions[gate.to].gates.find((g) => g.to === player.region);
      return `${gate.to}:${back.x},${back.y}`;
    }
  }
  return `${player.region}:${outcome.x},${outcome.y}`;
}

/** One bot decision: fight by two-ply priced search when threatened, else path. */
export function botAction(world) {
  const player = world.player;
  world._trail = world._trail || [];
  world._trail.push(`${player.region}:${player.x},${player.y}`);
  if (world._trail.length > 14) world._trail.shift();
  world._recent = world._recent || [];
  world._recent.push(`${player.region}:${player.x},${player.y}`);
  if (world._recent.length > 8) world._recent.shift();
  // Progress means a new region, a kill, the clue, or the quest settled —
  // not a changed HP total. Chip damage while fleeing a beast must not
  // reset the stall clock, or the bot flees forever.
  const signature = `${player.region}|${world.questDone}|${world.clueRead}|${world.stats.kills}|${world.phase}`;
  if (world._signature !== signature) {
    world._signature = signature;
    world._stall = 0;
    world._commit = 0;
  } else {
    world._stall = (world._stall || 0) + 1;
    if (world._stall > 40) world._commit = 25;
  }
  const committing = (world._commit || 0) > 0;
  if (committing) world._commit -= 1;
  const tiles = world.pass.regions[player.region].tiles;
  if (tiles[player.y][player.x] === '*' && world.pass.questKind === 'curse' && !world.questDone) {
    return { channel: true };
  }
  const focus = focusEnemy(world);
  const threatened = focus && focus.intent
    && focus.intent.tiles.some((t) => t.x === player.x && t.y === player.y);
  const adjacent = focus && Math.abs(focus.x - player.x) + Math.abs(focus.y - player.y) === 1;
  const anyThreat = world.enemies.some((e) => e.region === player.region && e.hp > 0 && e.intent
    && e.intent.tiles.some((t) => t.x === player.x && t.y === player.y));
  const focusDist = focus ? Math.abs(focus.x - player.x) + Math.abs(focus.y - player.y) : Infinity;
  const nearFocus = focus && focusDist <= 4;
  // Eat before the next fight, not during it: a ration spent while no lane
  // covers you is pure health; the same ration mid-lane trades against fire.
  if (player.hp <= 6 && player.pack.ration > 0 && !anyThreat) {
    return { verb: 'ration' };
  }
  // A crow at two tiles is bait: it kites at your speed and the chase never
  // ends. Fight crows when adjacent or when their lane actually covers
  // you; otherwise walk the route and let the lane prices steer you.
  const crowBait = focus && focus.kind === 'crow' && !adjacent && !anyThreat;
  // Interrupt the route only when damage would actually land this turn (an
  // aiming crow threatens nothing yet — the route step itself may leave
  // the lane, and interrupting for aim is half the corridor dance).
  const damagingThreat = previewDamage(world, player.x, player.y, false, null).total > 0;
  if (focus && !crowBait && (damagingThreat || adjacent || focusDist <= 2 || (committing && nearFocus))) {
    const verbs = priceVerbs(world, focus);
    const trail = world._trail || [];
    let best = null;
    let bestScore = -Infinity;
    for (const verb of verbs) {
      // Two-ply search alone prefers stepping away forever: it cannot see
      // the chip damage of being chased across three regions. The one-ply
      // price knows a kill ends the threat's future prices, so blend it in.
      let score = evaluateVerb(world, verb, focus) + verbScore(world, verb, focus) * 2;
      // Retreating onto ground just covered is how a wounded bot oscillates
      // in a lane forever; while committing, that retreat costs real score.
      // Only steps retreat — bracing or striking in place is not retreat,
      // even though the tile underfoot is on the trail.
      if (verb.id.startsWith('step-') && trail.includes(`${player.region}:${verb.x},${verb.y}`)) {
        score -= committing ? 10 : 2.5;
      }
      if (committing && ['strike', 'pin', 'oil', 'flare', 'shove'].includes(verb.id)) score += 4;
      if (score > bestScore) {
        bestScore = score;
        best = verb;
      }
    }
    // When every step still eats the lane (a crow covering a corridor),
    // stepping out and back in dances forever; a flare blinds the shooter
    // and the corridor opens. Spend it unless a strike already ends this.
    const stepsSafe = verbs.some((v) => v.id.startsWith('step-') && v.hpDelta === 0);
    const flare = verbs.find((v) => v.id === 'flare');
    const killingStrike = verbs.find((v) => v.id === 'strike' && v.enemyDies);
    if (anyThreat && focus.kind === 'crow' && !stepsSafe && flare && !killingStrike) {
      return { verb: 'flare', target: focus };
    }
    // Committing against a crow: the safe step is the retreat that caused
    // the stall. Blind it and walk the corridor while it cannot shoot.
    if (committing && focus.kind === 'crow' && flare && !killingStrike) {
      return { verb: 'flare', target: focus };
    }
    if (best && !(best.id === 'brace' && !anyThreat)) {
      if (best.id.startsWith('step-')) return { move: best.id.slice(5) };
      return { verb: best.id, target: focus };
    }
  }
  let objective = botObjective(world);
  let action = pathAction(world, objective);
  if (action && action.move) {
    // Threat prices move every turn, so the cheapest first step can flip
    // back onto the tile just left and pace there forever. When it does,
    // re-price with recent ground penalised and take the route that
    // actually goes somewhere.
    const recent = world._recent || [];
    const landing = landingKey(world, action);
    if (recent.includes(landing)) {
      const penalty = new Map(recent.map((k) => [k, 6]));
      penalty.set(landing, 10);
      const rerouted = pathAction(world, objective, penalty);
      if (rerouted) action = rerouted;
    }
  }
  if (!action && (objective.label === 'crampons' || objective.label === 'rope')) {
    // The gear cannot be reached from here (slide physics or a blocked
    // gate): stop wanting it and press on — wanting it forever is a stall.
    world._skipGear = world._skipGear || {};
    world._skipGear[objective.label] = true;
    objective = botObjective(world);
    action = pathAction(world, objective);
  }
  if (action) return action;
  if (focus && adjacent) return { verb: 'strike', target: focus };
  // No route prices out (a gate is blocked and the ford needs a bridge the
  // search cannot see, say): take the safest priced step instead of waiting
  // forever, so the run keeps moving and the search re-prices next turn.
  const steps = priceVerbs(world, focus).filter((v) => v.id.startsWith('step-'));
  if (steps.length > 0) {
    steps.sort((a, b) => verbScore(world, b, focus) - verbScore(world, a, focus));
    return { move: steps[0].id.slice(5) };
  }
  return { wait: true };
}

/** Play a whole run with the bot; returns the report plus every verb chosen. */
export function playBotRun(world, maxTurns = 900) {
  const choices = [];
  while (!world.over && world.turn < maxTurns) {
    const action = botAction(world);
    if (action.verb) choices.push(action.verb);
    step(world, action);
  }
  return { report: runReport(world), choices };
}
