// Cache-aside with LRU eviction and a TTL, one request per step. The model (init/step/act) is pure and tested in Node;
// draw() only turns a state into SVG. Time is counted in requests: request number n happens at time n.
import { s } from '../svg.js';

const WORKLOADS = {
  hot: ['A', 'B', 'A', 'A', 'C', 'A', 'B', 'D', 'A', 'A', 'B', 'A', 'C', 'A'],
  scan: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'A', 'B', 'C', 'D', 'E', 'F'],
};
export const STAMPEDE_CLIENTS = 5;

export const cacheModel = {
  workloads: WORKLOADS,

  init({ capacity = 3, ttl = 8, workload = 'hot', singleFlight = 'off' } = {}) {
    return {
      capacity: Number(capacity), ttl: Number(ttl), workload, singleFlight: singleFlight === 'on',
      i: 0, cache: [], results: [], hits: 0, misses: 0, expired: 0, evictions: 0, dbReads: 0, stampedes: 0,
      last: null, caption: 'The cache is empty. Press Step or Play to send the first request.',
    };
  },

  // Next request: a hit refreshes recency; a miss (absent or expired) reads the database, stores the value and evicts the least recently used entry.
  step(state) {
    const sequence = WORKLOADS[state.workload];
    if (state.i >= sequence.length) return null;
    const key = sequence[state.i];
    const t = state.i + 1;
    const cache = state.cache.slice();
    const at = cache.findIndex((e) => e.key === key);
    const next = { ...state, i: state.i + 1 };
    if (at >= 0 && t - cache[at].at < state.ttl) {
      const [entry] = cache.splice(at, 1);
      cache.push(entry);
      const age = t - entry.at;
      Object.assign(next, { cache, hits: state.hits + 1, results: [...state.results, 'hit'], last: { key, result: 'hit' } });
      next.caption = `GET ${key}: hit. It was stored ${age} request${age === 1 ? '' : 's'} ago, inside the TTL of ${state.ttl}, so the database is not touched. ${key} becomes the most recently used.`;
      return next;
    }
    const wasExpired = at >= 0;
    if (wasExpired) cache.splice(at, 1);
    let evicted = null;
    if (cache.length >= state.capacity) evicted = cache.shift().key;
    cache.push({ key, at: t });
    const result = wasExpired ? 'expired' : 'miss';
    Object.assign(next, {
      cache, misses: state.misses + 1, dbReads: state.dbReads + 1, expired: state.expired + (wasExpired ? 1 : 0),
      evictions: state.evictions + (evicted ? 1 : 0), results: [...state.results, result], last: { key, result, evicted },
    });
    next.caption = wasExpired
      ? `GET ${key}: expired. The copy was older than the TTL of ${state.ttl}, so it counts as a miss: read the database and store a fresh copy.`
      : `GET ${key}: miss. It is not in the cache, so read the database and store the result.`;
    if (evicted) next.caption += ` The cache was full, so ${evicted}, the least recently used entry, was evicted.`;
    return next;
  },

  // A hot entry expires while several clients ask for it at the same moment.
  act(state, action) {
    if (action !== 'stampede') return state;
    const key = state.last?.key ?? 'A';
    const cache = state.cache.filter((e) => e.key !== key);
    let evicted = null;
    if (cache.length >= state.capacity) evicted = cache.shift().key;
    cache.push({ key, at: state.i });
    const reads = state.singleFlight ? 1 : STAMPEDE_CLIENTS;
    return {
      ...state, cache, dbReads: state.dbReads + reads, misses: state.misses + STAMPEDE_CLIENTS, stampedes: state.stampedes + 1,
      evictions: state.evictions + (evicted ? 1 : 0), last: { key, result: 'stampede', evicted },
      caption: state.singleFlight
        ? `${key} expired and ${STAMPEDE_CLIENTS} clients asked for it at once. With single-flight, one of them reloads it and the other ${STAMPEDE_CLIENTS - 1} wait for that result: 1 database read.`
        : `${key} expired and ${STAMPEDE_CLIENTS} clients asked for it at once. Every one of them sees a miss and reads the database: ${STAMPEDE_CLIENTS} identical reads for one value. This is a cache stampede.`,
    };
  },

  stats(state) {
    const total = state.hits + state.misses;
    return [
      ['Requests', `${state.i}`], ['Hits', `${state.hits}`], ['Misses', `${state.misses}`],
      ['Hit ratio', total ? `${Math.round((state.hits / total) * 100)}%` : 'n/a'], ['Database reads', `${state.dbReads}`],
    ];
  },
};

export const cacheScene = {
  id: 'cache',
  title: 'Cache-aside: hits, misses, eviction and expiry',
  label: 'Animation of a cache-aside read path between a client, a cache and a database',
  size: [640, 330],
  params: [
    { id: 'workload', label: 'Traffic', type: 'choice', value: 'hot', options: [['hot', 'A few hot keys'], ['scan', 'Scan: every key different']] },
    { id: 'capacity', label: 'Capacity', type: 'range', min: 2, max: 6, value: 3 },
    { id: 'ttl', label: 'TTL (requests)', type: 'range', min: 3, max: 14, value: 8 },
    { id: 'singleFlight', label: 'Single-flight', type: 'choice', value: 'off', options: [['off', 'Off'], ['on', 'On']] },
  ],
  actions: [{ id: 'stampede', label: 'Expire a hot key under load' }],
  ...cacheModel,

  draw(g, state) {
    const last = state.last;
    WORKLOADS[state.workload].forEach((key, n) => {
      const result = state.results[n];
      const cls = result ? `viz-chip ${result}${n === state.i - 1 ? ' active' : ''}` : 'viz-chip';
      g.append(s('rect', { x: 8 + n * 44, y: 8, width: 40, height: 28, rx: 6, class: cls }));
      g.append(s('text', { x: 28 + n * 44, y: 27, class: 'viz-label', 'text-anchor': 'middle' }, key));
      if (result) g.append(s('text', { x: 28 + n * 44, y: 50, class: 'viz-sub', 'text-anchor': 'middle' }, result === 'hit' ? 'hit' : result === 'expired' ? 'exp' : 'miss'));
    });
    g.append(s('rect', { x: 8, y: 140, width: 96, height: 56, rx: 10, class: 'viz-node' }));
    g.append(s('text', { x: 56, y: 173, class: 'viz-label', 'text-anchor': 'middle' }, 'Client'));
    g.append(s('rect', { x: 530, y: 140, width: 102, height: 56, rx: 10, class: `viz-node${last && last.result !== 'hit' ? ' hot' : ''}` }));
    g.append(s('text', { x: 581, y: 173, class: 'viz-label', 'text-anchor': 'middle' }, 'Database'));
    g.append(s('rect', { x: 200, y: 70, width: 240, height: 250, rx: 12, class: 'viz-panel' }));
    g.append(s('text', { x: 320, y: 90, class: 'viz-label', 'text-anchor': 'middle' }, `Cache · ${state.capacity} slots`));
    g.append(s('text', { x: 320, y: 106, class: 'viz-sub', 'text-anchor': 'middle' }, 'most recently used at the top'));
    const slotH = 30;
    const mru = state.cache.slice().reverse();
    for (let n = 0; n < state.capacity; n += 1) {
      const entry = mru[n];
      const y = 116 + n * (slotH + 6);
      const isLast = entry && last && entry.key === last.key;
      g.append(s('rect', { x: 216, y, width: 208, height: slotH, rx: 6, class: entry ? `viz-slot${isLast ? ` ${last.result} active` : ''}` : 'viz-slot empty' }));
      if (!entry) continue;
      const evictNext = n === mru.length - 1 && mru.length === state.capacity;
      g.append(s('text', { x: 230, y: y + 20, class: 'viz-label' }, entry.key));
      if (evictNext) g.append(s('text', { x: 262, y: y + 20, class: 'viz-edge-label bad' }, 'evict next'));
      g.append(s('text', { x: 410, y: y + 20, class: 'viz-sub', 'text-anchor': 'end' }, `age ${state.i - entry.at}/${state.ttl}`));
    }
    const arrow = (x1, y1, x2, y2, label, cls) => {
      g.append(s('line', { x1, y1, x2, y2, class: `viz-edge ${cls}`.trim(), 'marker-end': 'url(#arrow)' }));
      g.append(s('text', { x: (x1 + x2) / 2, y: Math.min(y1, y2) - 6, class: 'viz-edge-label', 'text-anchor': 'middle' }, label));
    };
    arrow(104, 168, 200, 168, last ? `GET ${last.key}` : 'GET', last ? 'on' : '');
    if (last && last.result === 'hit') arrow(200, 190, 104, 190, 'hit', 'on ok');
    if (last && last.result !== 'hit') {
      arrow(440, 160, 530, 160, last.result === 'stampede' && !state.singleFlight ? `${STAMPEDE_CLIENTS} reads` : 'read', 'on bad');
      arrow(530, 184, 440, 184, 'value', 'on');
    }
    if (last && last.evicted) g.append(s('text', { x: 320, y: 318, class: 'viz-edge-label bad', 'text-anchor': 'middle' }, `evicted ${last.evicted}`));
  },
};
