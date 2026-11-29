// Spreading writes over shards by key range or by hash, on three kinds of traffic. The model is pure and tested in Node.
import { s } from '../svg.js';
import { hash32 } from './ring.js';

export const BATCHES = 10;
export const PER_BATCH = 12;
const SPACE = 1000; // keys are numbers 0..999, so a range split is simply 1000 / shards each
const NAMES = { range: 'Key range', hash: 'Hash of the key' };

// Deterministic pseudo-random numbers, so every run of the lesson is the same.
const lcg = (seed) => () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };

export const shardModel = {
  keyFor(workload, n, rand) {
    if (workload === 'sequential') return n % SPACE;               // ids that only grow: timestamps, auto-increment
    if (workload === 'celebrity') return n % 5 < 2 ? 500 : rand() % SPACE; // 40% of the traffic is for one key
    return rand() % SPACE;
  },

  shardOf(strategy, key, shards) {
    return strategy === 'range' ? Math.min(shards - 1, Math.floor((key / SPACE) * shards)) : hash32(`key-${key}`) % shards;
  },

  init({ strategy = 'range', workload = 'sequential' } = {}) {
    return { strategy, workload, shards: 4, batch: 0, keys: [], counts: [0, 0, 0, 0], moved: null, seed: 7, caption: `${NAMES[strategy]} sharding over 4 shards. Press Step to send a batch of ${PER_BATCH} writes.` };
  },

  step(state) {
    if (state.batch >= BATCHES) return null;
    const rand = lcg(state.seed + state.batch * 977);
    const keys = state.keys.slice();
    const counts = state.counts.slice();
    for (let n = 0; n < PER_BATCH; n += 1) {
      const key = shardModel.keyFor(state.workload, state.batch * PER_BATCH + n, rand);
      keys.push(key);
      counts[shardModel.shardOf(state.strategy, key, state.shards)] += 1;
    }
    const total = keys.length;
    const hottest = counts.indexOf(Math.max(...counts));
    return { ...state, batch: state.batch + 1, keys, counts, caption: `${total} writes so far. Shard ${hottest + 1} holds ${Math.round((counts[hottest] / total) * 100)}% of them; an even split would be ${Math.round(100 / state.shards)}%.` };
  },

  act(state, action) {
    if (action !== 'add') return state;
    const shards = state.shards + 1;
    const counts = new Array(shards).fill(0);
    let moved = 0;
    for (const key of state.keys) {
      const before = shardModel.shardOf(state.strategy, key, state.shards);
      const after = shardModel.shardOf(state.strategy, key, shards);
      counts[after] += 1;
      if (before !== after) moved += 1;
    }
    const share = state.keys.length ? Math.round((moved / state.keys.length) * 100) : 0;
    return { ...state, shards, counts, moved: { moved, share }, caption: `Shard ${shards} is added. ${state.keys.length ? `${moved} of ${state.keys.length} stored keys (${share}%) change shard.` : 'Nothing is stored yet, so nothing moves.'} ${state.strategy === 'hash' ? 'Hash mod N reshuffles most keys, which is why real systems use consistent hashing or fixed slots.' : 'Range boundaries shift, so every boundary moves and neighbouring ranges swap keys.'}` };
  },

  stats(state) {
    const total = state.keys.length;
    const busiest = total ? Math.max(...state.counts) / (total / state.shards) : 0;
    return [['Shards', `${state.shards}`], ['Writes', `${total}`], ['Busiest vs average', total ? `${busiest.toFixed(2)}×` : 'n/a'], ['Keys moved by the last change', state.moved ? `${state.moved.moved} (${state.moved.share}%)` : 'none yet']];
  },
};

export const shardScene = {
  id: 'sharding',
  title: 'Sharding: choosing the key and the split',
  label: 'Animation of writes spread over database shards by key range or by hash',
  size: [640, 280],
  params: [
    { id: 'strategy', label: 'Split by', type: 'choice', value: 'range', options: Object.entries(NAMES) },
    { id: 'workload', label: 'Traffic', type: 'choice', value: 'sequential', options: [['sequential', 'Ever-increasing ids'], ['random', 'Random keys'], ['celebrity', 'One very popular key']] },
  ],
  actions: [{ id: 'add', label: 'Add a shard' }],
  ...shardModel,

  draw(g, state) {
    const total = Math.max(1, state.keys.length);
    const max = Math.max(PER_BATCH, ...state.counts);
    const width = Math.min(110, Math.floor(600 / state.shards) - 12);
    state.counts.forEach((count, n) => {
      const x = 20 + n * (width + 12);
      const h = Math.round((count / max) * 170);
      const hot = state.keys.length >= PER_BATCH && count / total > 1.6 / state.shards;
      g.append(s('rect', { x, y: 30, width, height: 190, rx: 8, class: 'viz-slot empty' }));
      if (count) g.append(s('rect', { x: x + 4, y: 216 - h, width: width - 8, height: h, rx: 6, class: hot ? 'viz-load no' : 'viz-load ok' }));
      g.append(s('text', { x: x + width / 2, y: 20, class: 'viz-label', 'text-anchor': 'middle' }, `Shard ${n + 1}`));
      g.append(s('text', { x: x + width / 2, y: 242, class: 'viz-sub', 'text-anchor': 'middle' }, `${count} (${Math.round((count / total) * 100)}%)`));
      if (hot) g.append(s('text', { x: x + width / 2, y: 262, class: 'viz-edge-label bad', 'text-anchor': 'middle' }, 'hot'));
    });
  },
};
