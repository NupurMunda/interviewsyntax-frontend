// Three rate-limiting algorithms against the same traffic, one second per step. The model is pure and tested in Node.
// The limit is LIMIT requests per WINDOW seconds for every algorithm, so their behaviour can be compared like for like.
import { s } from '../svg.js';

export const LIMIT = 5;
export const WINDOW = 10;
export const TICKS = 24;

const arrivalsFor = (workload) => {
  const at = new Array(TICKS).fill(0);
  if (workload === 'steady') for (let t = 0; t < TICKS; t += 2) at[t] = 1;
  if (workload === 'burst') Object.assign(at, { 3: 8, 15: 8 });
  if (workload === 'boundary') Object.assign(at, { 9: 5, 10: 5 });
  return at;
};

const NAMES = { 'token-bucket': 'Token bucket', 'fixed-window': 'Fixed window', 'sliding-window': 'Sliding window log' };

export const rateModel = {
  init({ algorithm = 'fixed-window', workload = 'boundary', onFailure = 'fail-open' } = {}) {
    return {
      algorithm, workload, onFailure, arrivals: arrivalsFor(workload), t: 0, history: [],
      tokens: LIMIT, windowStart: 0, count: 0, log: [], allowed: 0, rejected: 0, bypassed: 0, down: false,
      caption: `${NAMES[algorithm]}: ${LIMIT} requests per ${WINDOW} seconds. Press Step to advance one second.`,
    };
  },

  // One request against the limiter. Returns the new limiter state and whether it was let through.
  decide(state) {
    if (state.down) return { state, ok: state.onFailure === 'fail-open', bypassed: true };
    const t = state.t;
    if (state.algorithm === 'token-bucket') {
      if (state.tokens >= 1) return { state: { ...state, tokens: state.tokens - 1 }, ok: true };
      return { state, ok: false };
    }
    if (state.algorithm === 'fixed-window') {
      const windowStart = Math.floor(t / WINDOW) * WINDOW;
      const count = windowStart === state.windowStart ? state.count : 0;
      if (count < LIMIT) return { state: { ...state, windowStart, count: count + 1 }, ok: true };
      return { state: { ...state, windowStart, count }, ok: false };
    }
    const log = state.log.filter((ts) => ts > t - WINDOW);
    if (log.length < LIMIT) return { state: { ...state, log: [...log, t] }, ok: true };
    return { state: { ...state, log }, ok: false };
  },

  // Advance one second: refill the bucket, then decide each request that arrives in this second.
  step(state) {
    if (state.t >= TICKS) return null;
    const t = state.t;
    let cur = { ...state, tokens: t === 0 ? state.tokens : Math.min(LIMIT, state.tokens + LIMIT / WINDOW) };
    let allowed = 0;
    let rejected = 0;
    let bypassed = 0;
    for (let n = 0; n < state.arrivals[t]; n += 1) {
      const out = rateModel.decide(cur);
      cur = out.state;
      if (out.ok) allowed += 1; else rejected += 1;
      if (out.bypassed && out.ok) bypassed += 1;
    }
    const entry = { t, allowed, rejected, bypassed };
    const sent = state.arrivals[t];
    let caption = `Second ${t}: `;
    if (!sent) caption += 'no requests.';
    else if (state.down) caption += `${sent} request${sent === 1 ? '' : 's'}, and the limiter store is unreachable. Policy is ${state.onFailure}, so ${allowed ? `all ${allowed} pass with no protection at all` : `all ${rejected} are refused, even though the backend is healthy`}.`;
    else caption += `${sent} request${sent === 1 ? '' : 's'}: ${allowed} allowed, ${rejected} rejected with 429${rejected ? ' and a Retry-After header' : ''}.`;
    return { ...cur, t: t + 1, history: [...state.history, entry], allowed: state.allowed + allowed, rejected: state.rejected + rejected, bypassed: state.bypassed + bypassed, caption };
  },

  act(state, action) {
    if (action !== 'outage') return state;
    const down = !state.down;
    return { ...state, down, caption: down ? `The shared counter store (for example Redis) is now unreachable. The limiter cannot count, so it applies its failure policy: ${state.onFailure}.` : 'The store is back and counting resumes.' };
  },

  // Largest number of requests let through inside any span of `seconds` consecutive seconds (for tests and the lesson's boundary demo).
  peak(history, seconds) {
    let best = 0;
    for (let a = 0; a < history.length; a += 1) best = Math.max(best, history.slice(a, a + seconds).reduce((n, h) => n + h.allowed, 0));
    return best;
  },

  stats(state) {
    const gauge = state.algorithm === 'token-bucket' ? ['Tokens in bucket', `${state.tokens.toFixed(1)} of ${LIMIT}`]
      : state.algorithm === 'fixed-window' ? ['Counter in this window', `${state.windowStart === Math.floor(Math.max(0, state.t - 1) / WINDOW) * WINDOW ? state.count : 0} of ${LIMIT}`]
        : ['Requests in the last window', `${state.log.filter((ts) => ts > state.t - 1 - WINDOW).length} of ${LIMIT}`];
    return [['Second', `${state.t} of ${TICKS}`], ['Allowed', `${state.allowed}`], ['Rejected (429)', `${state.rejected}`], gauge, ['Store', state.down ? `down (${state.onFailure})` : 'up']];
  },
};

export const rateScene = {
  id: 'ratelimit',
  title: `Rate limiting: ${LIMIT} requests per ${WINDOW} seconds`,
  label: 'Animation comparing token bucket, fixed window and sliding window rate limiters on the same traffic',
  size: [640, 300],
  params: [
    { id: 'algorithm', label: 'Algorithm', type: 'choice', value: 'fixed-window', options: Object.entries(NAMES) },
    { id: 'workload', label: 'Traffic', type: 'choice', value: 'boundary', options: [['boundary', 'Burst at a window boundary'], ['burst', 'Two bursts'], ['steady', 'Steady']] },
    { id: 'onFailure', label: 'If the store fails', type: 'choice', value: 'fail-open', options: [['fail-open', 'Fail open'], ['fail-closed', 'Fail closed']] },
  ],
  actions: [{ id: 'outage', label: 'Break or restore the counter store' }],
  ...rateModel,

  draw(g, state) {
    const x0 = 36;
    const slot = 24;
    const base = 190;
    const unit = 14;
    // Window boundaries (drawn for every algorithm, as the reference for "per 10 seconds").
    for (let w = 0; w <= TICKS; w += WINDOW) {
      g.append(s('line', { x1: x0 + w * slot, y1: 40, x2: x0 + w * slot, y2: base + 4, class: 'viz-grid' }));
      g.append(s('text', { x: x0 + w * slot, y: 34, class: 'viz-sub', 'text-anchor': 'middle' }, `${w}s`));
    }
    g.append(s('line', { x1: x0, y1: base, x2: x0 + TICKS * slot, y2: base, class: 'viz-axis' }));
    g.append(s('line', { x1: x0, y1: base - LIMIT * unit, x2: x0 + TICKS * slot, y2: base - LIMIT * unit, class: 'viz-limit' }));
    g.append(s('text', { x: x0 - 6, y: base - LIMIT * unit + 4, class: 'viz-sub', 'text-anchor': 'end' }, `${LIMIT}`));
    state.history.forEach((h, n) => {
      const x = x0 + n * slot + 3;
      const w = slot - 6;
      if (h.allowed) g.append(s('rect', { x, y: base - h.allowed * unit, width: w, height: h.allowed * unit - 1, class: h.bypassed ? 'viz-bar bypass' : 'viz-bar ok' }));
      if (h.rejected) g.append(s('rect', { x, y: base - (h.allowed + h.rejected) * unit, width: w, height: h.rejected * unit - 1, class: 'viz-bar no' }));
    });
    // The cursor: the second that will be processed next.
    if (state.t < TICKS) g.append(s('rect', { x: x0 + state.t * slot, y: 40, width: slot, height: base - 36, class: 'viz-cursor' }));
    // Algorithm state under the chart.
    const y = 222;
    if (state.algorithm === 'token-bucket') {
      g.append(s('text', { x: x0, y: y + 14, class: 'viz-label' }, 'Bucket'));
      for (let n = 0; n < LIMIT; n += 1) {
        const fill = Math.max(0, Math.min(1, state.tokens - n));
        g.append(s('rect', { x: x0 + 70 + n * 34, y, width: 28, height: 20, rx: 4, class: 'viz-slot empty' }));
        if (fill > 0) g.append(s('rect', { x: x0 + 70 + n * 34, y, width: 28 * fill, height: 20, rx: 4, class: 'viz-token' }));
      }
      g.append(s('text', { x: x0 + 70 + LIMIT * 34 + 6, y: y + 15, class: 'viz-sub' }, `refills ${LIMIT / WINDOW} per second, holds at most ${LIMIT}`));
    } else if (state.algorithm === 'fixed-window') {
      const live = state.windowStart === Math.floor(Math.max(0, state.t - 1) / WINDOW) * WINDOW ? state.count : 0;
      g.append(s('text', { x: x0, y: y + 14, class: 'viz-label' }, `Counter ${live} of ${LIMIT}`));
      g.append(s('text', { x: x0 + 150, y: y + 14, class: 'viz-sub' }, 'resets to 0 at every window boundary (the dashed lines)'));
    } else {
      const live = state.log.filter((ts) => ts > state.t - 1 - WINDOW);
      g.append(s('text', { x: x0, y: y + 14, class: 'viz-label' }, `Last ${WINDOW}s: ${live.length} of ${LIMIT}`));
      g.append(s('text', { x: x0 + 150, y: y + 14, class: 'viz-sub' }, 'counts everything in the rolling window, not in fixed slots'));
    }
    // Legend (shape and text, not colour alone).
    g.append(s('rect', { x: x0, y: 262, width: 14, height: 14, class: 'viz-bar ok' }));
    g.append(s('text', { x: x0 + 20, y: 274, class: 'viz-sub' }, 'allowed'));
    g.append(s('rect', { x: x0 + 90, y: 262, width: 14, height: 14, class: 'viz-bar no' }));
    g.append(s('text', { x: x0 + 110, y: 274, class: 'viz-sub' }, 'rejected (429)'));
    g.append(s('rect', { x: x0 + 220, y: 262, width: 14, height: 14, class: 'viz-bar bypass' }));
    g.append(s('text', { x: x0 + 240, y: 274, class: 'viz-sub' }, 'let through while the store was down'));
    if (state.down) g.append(s('text', { x: x0 + TICKS * slot, y: 18, class: 'viz-edge-label bad', 'text-anchor': 'end' }, `Counter store down: ${state.onFailure}`));
  },
};
