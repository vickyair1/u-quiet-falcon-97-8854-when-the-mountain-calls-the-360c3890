// Keyboard turns: one keypress, one turn. Movement keys step (bumping a
// beast strikes it), verb keys spend the priced verbs, R arms a rope bridge
// for the next direction, M toggles the nine-region pass map.

const MOVES = {
  arrowup: 'north', w: 'north', arrowdown: 'south', s: 'south',
  arrowleft: 'west', a: 'west', arrowright: 'east', d: 'east',
};

/** Map a keyboard event to a world action, or a view toggle. */
export function actionForKey(key, bridgeArmed) {
  const lower = String(key).toLowerCase();
  if (bridgeArmed && MOVES[lower]) return { bridge: MOVES[lower] };
  if (MOVES[lower]) return { move: MOVES[lower] };
  if (lower === ' ' || lower === 'spacebar') return { verb: 'strike' };
  if (lower === 'v') return { verb: 'shove' };
  if (lower === 'p') return { verb: 'pin' };
  if (lower === 'f') return { verb: 'flare' };
  if (lower === 'o') return { verb: 'oil' };
  if (lower === 'b') return { verb: 'brace' };
  if (lower === 'e') return { verb: 'ration' };
  if (lower === 'x') return { channel: true };
  if (lower === '.') return { wait: true };
  if (lower === 'r') return { armBridge: true };
  if (lower === 'm') return { toggleMap: true };
  if (lower === 'enter') return { restart: true };
  return null;
}

/** Attach the keyboard listener; `onAction` receives each mapped action. */
export function bindKeys(onAction) {
  let bridgeArmed = false;
  window.addEventListener('keydown', (event) => {
    const action = actionForKey(event.key, bridgeArmed);
    if (!action) return;
    event.preventDefault();
    if (action.armBridge) {
      bridgeArmed = true;
      onAction({ log: 'Rope bridge armed: press a direction toward a chasm.' });
      return;
    }
    bridgeArmed = false;
    onAction(action);
  });
}
