// Boot: read the seed (and screenshot scene) from the address, build the
// world, render it, and wire the keyboard. The game itself lives in world.js;
// this file only connects it to the page.

import { createWorld, step } from './world.js';
import { renderWorld } from './render.js';
import { bindKeys } from './input.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const seed = params.get('seed') || '732';
const shot = params.get('shot');
const root = document.getElementById('app');
const status = document.getElementById('status');

let world = createWorld(seed);
const view = { name: 'play', seen: new Set() };

if (shot) {
  const staged = stageShot(shot, world);
  view.name = staged.view;
}

function draw() {
  root.innerHTML = renderWorld(world, view.name === 'map' ? 'map' : view);
  status.textContent = world.log[world.log.length - 1] || '';
}

bindKeys((action) => {
  if (action.log) {
    world.log.push(action.log);
    draw();
    return;
  }
  if (action.toggleMap) {
    view.name = view.name === 'map' ? 'play' : 'map';
    draw();
    return;
  }
  if (action.restart) {
    world = createWorld(seed);
    view.seen = new Set();
    view.name = 'play';
    draw();
    return;
  }
  step(world, action);
  draw();
});

draw();
