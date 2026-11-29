// A consistent-hash ring next to "hash mod N", on the same 120 keys. The model is pure and tested in Node.
import { s } from '../svg.js';

export const KEY_COUNT = 120;
export const MAX_NODES = 6;
const SPACE = 2 ** 32;
const KEYS = Array.from({ length: KEY_COUNT }, (_, n) => `key-${n}`);

// FNV-1a followed by the murmur3 finaliser, so near-identical names ("key-7", "key-8") land far apart. Not cryptographic, and it does not need to be.
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let n = 0; n < text.length; n += 1) h = Math.imul(h ^ text.charCodeAt(n), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// Each server owns `vnodes` points on the ring, sorted by position.
export const buildRing = (nodes, vnodes) => nodes
  .flatMap((node) => Array.from({ length: vnodes }, (_, v) => ({ node, pos: hash32(`${node}#${v}`) })))
  .sort((a, b) => a.pos - b.pos);

// A key belongs to the first server point at or after it, clockwise; past the last point it wraps to the first.
export function ownerOf(ring, pos) {
  for (const point of ring) if (point.pos >= pos) return point.node;
  return ring[0].node;
}

export const assignRing = (nodes, vnodes, keys = KEYS) => {
  const ring = buildRing(nodes, vnodes);
  return keys.map((key) => ownerOf(ring, hash32(key)));
};
export const assignMod = (nodes, keys = KEYS) => {
  const sorted = nodes.slice().sort();
  return keys.map((key) => sorted[hash32(key) % sorted.length]);
};
const moved = (a, b) => a.reduce((n, owner, i) => n + (owner !== b[i] ? 1 : 0), 0);
const countBy = (owners, nodes) => Object.fromEntries(nodes.map((node) => [node, owners.filter((o) => o === node).length]));
const pct = (n) => `${Math.round((n / KEY_COUNT) * 100)}%`;

export const ringModel = {
  init({ vnodes = 4 } = {}) {
    const nodes = ['A', 'B', 'C'];
    const v = Number(vnodes);
    return {
      nodes, vnodes: v, stage: 0, ring: assignRing(nodes, v), mod: assignMod(nodes), change: null,
      caption: `Three servers and ${KEY_COUNT} keys. Each key belongs to the first server point clockwise from it. Press Step to add a server.`,
    };
  },

  change(state, nodes, what) {
    const ring = assignRing(nodes, state.vnodes);
    const mod = assignMod(nodes);
    const ringMoved = moved(state.ring, ring);
    const modMoved = moved(state.mod, mod);
    return {
      ...state, nodes, ring, mod, change: { ringMoved, modMoved },
      caption: `${what} Consistent hashing moved ${ringMoved} of ${KEY_COUNT} keys (${pct(ringMoved)}). Hash mod N would have moved ${modMoved} (${pct(modMoved)}).`,
    };
  },

  addNode(state) {
    if (state.nodes.length >= MAX_NODES) return { ...state, caption: `The demo stops at ${MAX_NODES} servers.` };
    const name = String.fromCharCode(65 + Math.max(...state.nodes.map((n) => n.charCodeAt(0) - 65)) + 1);
    return ringModel.change(state, [...state.nodes, name].sort(), `Server ${name} joins.`);
  },

  // The failure drill: the server holding the most keys crashes.
  crashBusiest(state) {
    if (state.nodes.length <= 2) return { ...state, caption: 'The demo keeps at least two servers.' };
    const load = countBy(state.ring, state.nodes);
    const victim = state.nodes.slice().sort((a, b) => load[b] - load[a] || a.localeCompare(b))[0];
    return ringModel.change(state, state.nodes.filter((n) => n !== victim), `Server ${victim} (the busiest, ${load[victim]} keys) crashes.`);
  },

  step(state) {
    if (state.stage >= 2) return null;
    const next = state.stage === 0 ? ringModel.addNode(state) : ringModel.crashBusiest(state);
    return { ...next, stage: state.stage + 1 };
  },

  act(state, action) {
    if (action === 'add') return ringModel.addNode(state);
    if (action === 'crash') return ringModel.crashBusiest(state);
    return state;
  },

  stats(state) {
    const load = countBy(state.ring, state.nodes);
    const counts = state.nodes.map((n) => load[n]);
    return [
      ['Servers', state.nodes.join(', ')], ['Points on the ring', `${state.nodes.length * state.vnodes}`],
      ['Keys per server', state.nodes.map((n) => `${n}: ${load[n]}`).join(' · ')],
      ['Busiest vs average', `${(Math.max(...counts) / (KEY_COUNT / state.nodes.length)).toFixed(2)}×`],
      ['Keys moved by the last change', state.change ? `${state.change.ringMoved} (ring) vs ${state.change.modMoved} (mod N)` : 'none yet'],
    ];
  },
};

const angle = (pos) => (pos / SPACE) * Math.PI * 2 - Math.PI / 2;
const nodeClass = (node) => `n${node.charCodeAt(0) - 65}`;

export const ringScene = {
  id: 'ring',
  title: 'Consistent hashing: add a server, crash a server',
  label: 'Animation of a consistent hash ring with servers and keys, compared with hash mod N',
  size: [640, 330],
  params: [{ id: 'vnodes', label: 'Points per server', type: 'choice', value: '4', options: [['1', '1 (no virtual nodes)'], ['4', '4'], ['32', '32']] }],
  actions: [{ id: 'add', label: 'Add a server' }, { id: 'crash', label: 'Crash the busiest server' }],
  ...ringModel,

  draw(g, state) {
    const cx = 170;
    const cy = 165;
    const r = 130;
    const at = (a, radius) => [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
    g.append(s('circle', { cx, cy, r, class: 'viz-ring' }));
    KEYS.forEach((key, n) => {
      const a = angle(hash32(key));
      const [x, y] = at(a, r - 16);
      g.append(s('circle', { cx: x, cy: y, r: 2.6, class: `viz-key ${nodeClass(state.ring[n])}` }));
    });
    for (const point of buildRing(state.nodes, state.vnodes)) {
      const a = angle(point.pos);
      const [x, y] = at(a, r);
      g.append(s('circle', { cx: x, cy: y, r: state.vnodes > 8 ? 4 : 6, class: `viz-point ${nodeClass(point.node)}` }));
      if (state.vnodes <= 4) g.append(s('text', { x: at(a, r + 17)[0], y: at(a, r + 17)[1] + 4, class: 'viz-sub', 'text-anchor': 'middle' }, point.node));
    }
    g.append(s('text', { x: cx, y: cy - 4, class: 'viz-label', 'text-anchor': 'middle' }, 'Hash ring'));
    g.append(s('text', { x: cx, y: cy + 14, class: 'viz-sub', 'text-anchor': 'middle' }, 'a key goes clockwise'));
    // Load per server.
    const load = countBy(state.ring, state.nodes);
    const x0 = 360;
    g.append(s('text', { x: x0, y: 26, class: 'viz-label' }, 'Keys per server'));
    state.nodes.forEach((node, n) => {
      const y = 40 + n * 26;
      g.append(s('text', { x: x0, y: y + 14, class: 'viz-label' }, node));
      g.append(s('rect', { x: x0 + 22, y, width: Math.max(2, (load[node] / KEY_COUNT) * 220), height: 18, rx: 4, class: `viz-load ${nodeClass(node)}` }));
      g.append(s('text', { x: x0 + 30 + Math.max(2, (load[node] / KEY_COUNT) * 220), y: y + 14, class: 'viz-sub' }, `${load[node]}`));
    });
    // Moved keys, ring against mod N.
    const y = 40 + MAX_NODES * 26 + 14;
    g.append(s('text', { x: x0, y, class: 'viz-label' }, 'Keys moved by the last change'));
    const bar = (label, n, cls, yy) => {
      g.append(s('text', { x: x0, y: yy + 14, class: 'viz-sub' }, label));
      g.append(s('rect', { x: x0 + 100, y: yy, width: Math.max(2, (n / KEY_COUNT) * 170), height: 18, rx: 4, class: cls }));
      g.append(s('text', { x: x0 + 106 + (n / KEY_COUNT) * 170, y: yy + 14, class: 'viz-sub' }, `${n}`));
    };
    const c = state.change ?? { ringMoved: 0, modMoved: 0 };
    bar('Consistent', c.ringMoved, 'viz-load ok', y + 10);
    bar('Hash mod N', c.modMoved, 'viz-load no', y + 36);
  },
};
