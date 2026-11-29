// Runs a scene (see scenes/*.js): Play, Pause, Step, Back, Reset, speed, the scene's own parameters and actions.
// The scene owns the logic; the player owns the clock, the history (for Back) and the DOM around the SVG.
import { el } from '../common.js?v=15';
import { s, svgRoot } from './svg.js';

const SPEEDS = [['0.5×', 1600], ['1×', 800], ['2×', 400]];

function button(text, onClick, className = 'btn small') {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function mountScene(container, scene, { reducedMotion = false } = {}) {
  const values = Object.fromEntries(scene.params.map((p) => [p.id, String(p.value)]));
  let history = [scene.init(values)];
  let timer = 0;
  let speed = 1;
  let playing = false;
  const current = () => history[history.length - 1];

  const figure = el('figure', 'scene');
  figure.dataset.scene = scene.id;
  figure.append(el('figcaption', 'scene-title', scene.title));

  const [w, h] = scene.size;
  const svg = svgRoot(w, h, scene.label);
  const view = s('g', {});
  svg.append(view);
  const caption = el('p', 'scene-caption');
  caption.setAttribute('role', 'status');
  const stats = el('dl', 'scene-stats');

  const play = button('Play', () => (playing ? pause() : start()), 'btn small primary');
  const stepButton = button('Step', () => { pause(); advance(); });
  const back = button('Back', () => { pause(); if (history.length > 1) history.pop(); paint(); });
  const reset = button('Reset', () => { pause(); history = [scene.init(values)]; paint(); });
  const speedBox = el('div', 'scene-speed');
  speedBox.setAttribute('role', 'group');
  speedBox.setAttribute('aria-label', 'Speed');
  const speedButtons = SPEEDS.map(([label], n) => {
    const b = button(label, () => { speed = n; if (playing) { stop(); schedule(); } paintSpeed(); });
    speedBox.append(b);
    return b;
  });
  const paintSpeed = () => speedButtons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === speed)));

  const controls = el('div', 'scene-controls');
  controls.append(play, stepButton, back, reset, speedBox);
  if (reducedMotion) {
    play.hidden = true;
    speedBox.hidden = true;
  }

  const params = el('div', 'scene-params');
  for (const p of scene.params) {
    const label = el('label', 'field');
    label.append(el('span', null, p.label));
    let input;
    if (p.type === 'range') {
      input = el('input');
      Object.assign(input, { type: 'range', min: p.min, max: p.max, value: p.value, step: 1 });
      const out = el('output', 'mono', String(p.value));
      input.addEventListener('input', () => { out.textContent = input.value; });
      label.append(input, out);
    } else {
      input = el('select', 'select');
      for (const [value, text] of p.options) {
        const o = el('option', null, text);
        o.value = value;
        input.append(o);
      }
      input.value = String(p.value);
      label.append(input);
    }
    input.addEventListener('change', () => { pause(); values[p.id] = input.value; history = [scene.init(values)]; paint(); });
    params.append(label);
  }

  const actions = el('div', 'scene-actions');
  for (const a of scene.actions ?? []) {
    const b = button(a.label, () => { pause(); history.push(scene.act(current(), a.id)); paint(); }, 'btn small warn');
    actions.append(b);
  }

  figure.append(controls, params, svg, caption, stats, actions);
  if (reducedMotion) figure.append(el('p', 'muted small', 'Autoplay is off because your device asks for reduced motion. Use Step to move through it.'));
  container.append(figure);

  function paint() {
    const state = current();
    view.replaceChildren();
    scene.draw(view, state);
    caption.textContent = state.caption;
    stats.replaceChildren(...scene.stats(state).map(([k, v]) => {
      const item = el('div');
      item.append(el('dt', null, k), el('dd', 'mono', v));
      return item;
    }));
    // A live region that announces every second of an autoplay would be unusable, so it only speaks while paused.
    caption.setAttribute('aria-live', playing ? 'off' : 'polite');
    const finished = scene.step(state) === null;
    stepButton.disabled = finished;
    play.disabled = finished && !playing;
    back.disabled = history.length < 2;
    play.textContent = playing ? 'Pause' : finished ? 'Finished' : 'Play';
    play.setAttribute('aria-pressed', String(playing));
  }
  function advance() {
    const next = scene.step(current());
    if (!next) return false;
    history.push(next);
    paint();
    return true;
  }
  function schedule() {
    timer = setTimeout(() => {
      if (!advance()) { playing = false; paint(); return; }
      schedule();
    }, SPEEDS[speed][1]);
  }
  function stop() { clearTimeout(timer); }
  function start() { playing = true; paint(); schedule(); }
  function pause() { if (!playing) return; playing = false; stop(); paint(); }

  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  paintSpeed();
  paint();
  return { pause, destroy: () => { pause(); figure.remove(); } };
}
