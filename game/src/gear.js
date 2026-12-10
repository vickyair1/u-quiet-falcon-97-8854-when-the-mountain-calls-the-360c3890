// The gear found in the pass, and how each piece gates a danger. Gear is the
// currency of the game's decisions: every strong verb spends a piece, a footing
// point or a turn, and the pass is stocked so the quest route needs gear while
// the return route needs what is left of it.

/** Every gear kind: its glyph, name, stack size and the danger it answers. */
export const GEAR = {
  crampons: { glyph: 'c', name: 'crampons', stack: 1, answers: 'ice: walk it without sliding or losing footing' },
  piton: { glyph: 'i', name: 'piton', stack: 3, answers: 'a telegraphed lunge or charge: PIN cancels it and roots the beast' },
  rope: { glyph: 'r', name: 'rope', stack: 2, answers: 'a broken span or chasm: bridge one tile, or anchor against wind' },
  flare: { glyph: 'f', name: 'flare', stack: 2, answers: 'a crow lane or a wraith: blind it for two turns; light the dark region' },
  oil: { glyph: 'o', name: 'oil flask', stack: 2, answers: 'ice and beasts: melt an ice tile to water, or scare a beast off its intent' },
  ration: { glyph: 'e', name: 'ration', stack: 2, answers: 'wounds: eat for +6 HP, but the turn still lets every intent fire' },
};

/** A fresh, empty pack. */
export function emptyPack() {
  return { crampons: 0, piton: 0, rope: 0, flare: 0, oil: 0, ration: 0 };
}

/** Add one piece to the pack; returns false when the stack is already full. */
export function takeGear(pack, kind) {
  if (pack[kind] >= GEAR[kind].stack) return false;
  pack[kind] += 1;
  return true;
}

/** Spend one piece; returns false when the pack holds none. */
export function spendGear(pack, kind) {
  if (pack[kind] <= 0) return false;
  pack[kind] -= 1;
  return true;
}

/** The pack as one readable line, e.g. "crampons · piton x2 · rope x1". */
export function packLine(pack) {
  const parts = [];
  for (const kind of Object.keys(GEAR)) {
    if (pack[kind] > 0) parts.push(pack[kind] > 1 ? `${GEAR[kind].name} x${pack[kind]}` : GEAR[kind].name);
  }
  return parts.length > 0 ? parts.join(' · ') : 'empty pack';
}

/** Total spendable pieces, the pack's remaining decision budget. */
export function packPieces(pack) {
  return pack.piton + pack.rope + pack.flare + pack.oil + pack.ration;
}
