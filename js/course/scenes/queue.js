// A message queue between a producer and consumers: backlog, in-flight messages, acknowledgements, redelivery, and what a crash does under
// each acknowledgement style. One tick per second. The model is pure and tested in Node.
import { s } from '../svg.js';

export const PRODUCE_UNTIL = 12; // the producer sends for this many seconds
export const WORK = 2;           // seconds of work per message
export const TIMEOUT = 4;        // seconds before an unacknowledged message becomes visible again
export const TICKS = 40;

export const queueModel = {
  init({ consumers = 2, rate = '1', ack = 'after' } = {}) {
    return {
      ack, rate: Number(rate), t: 0, nextId: 1, backlog: [], inflight: [], processed: [], lost: [], redelivered: 0,
      consumers: Array.from({ length: Number(consumers) }, (_, n) => ({ id: `C${n + 1}`, state: 'idle', msg: null, until: 0, down: false })),
      caption: `The producer sends ${rate} message${rate === '1' ? '' : 's'} per second for ${PRODUCE_UNTIL} seconds. Each message takes ${WORK} seconds to process. Press Step.`,
    };
  },

  step(state) {
    const idle = state.t >= PRODUCE_UNTIL && !state.backlog.length && !state.inflight.length && state.consumers.every((c) => c.down || c.state === 'idle');
    if (state.t >= TICKS || idle) return null;
    const t = state.t + 1;
    const notes = [];
    let { nextId } = state;
    const backlog = state.backlog.slice();
    let inflight = state.inflight.map((m) => ({ ...m }));
    const processed = state.processed.slice();
    let redelivered = state.redelivered;
    const consumers = state.consumers.map((c) => ({ ...c }));

    if (t <= PRODUCE_UNTIL) for (let n = 0; n < state.rate; n += 1) backlog.push(nextId++);

    // Messages nobody acknowledged in time become visible again.
    inflight = inflight.filter((m) => {
      if (t - m.at < TIMEOUT) return true;
      backlog.unshift(m.id);
      redelivered += 1;
      notes.push(`m${m.id} was not acknowledged within ${TIMEOUT}s, so the queue delivers it again`);
      return false;
    });

    for (const c of consumers) {
      if (c.down) continue;
      if (c.state === 'working' && c.until <= t) {
        processed.push(c.msg);
        notes.push(`${c.id} finished m${c.msg}`);
        if (state.ack === 'after') { c.state = 'acking'; c.until = t + 1; } else { c.state = 'idle'; c.msg = null; }
      } else if (c.state === 'acking' && c.until <= t) {
        inflight = inflight.filter((m) => m.id !== c.msg);
        notes.push(`${c.id} acknowledged m${c.msg}`);
        c.state = 'idle'; c.msg = null;
      }
      if (c.state === 'idle' && backlog.length) {
        c.msg = backlog.shift();
        c.state = 'working';
        c.until = t + (state.ack === 'after' ? WORK - 1 : WORK); // the acknowledgement takes the other second
        if (state.ack === 'after') inflight.push({ id: c.msg, at: t, by: c.id });
        notes.push(`${c.id} takes m${c.msg}`);
      }
    }
    return { ...state, t, nextId, backlog, inflight, processed, redelivered, consumers, caption: `Second ${t}: ${notes.length ? `${notes.join('; ')}.` : 'nothing happens.'}` };
  },

  act(state, action) {
    if (action !== 'crash') return state;
    const alive = state.consumers.filter((c) => !c.down && c.msg != null);
    if (!alive.length) return { ...state, caption: 'No consumer is holding a message right now. Step further, then crash one.' };
    const victim = alive[0];
    const consumers = state.consumers.map((c) => (c.id === victim.id ? { ...c, down: true } : c));
    const lost = state.lost.slice();
    let caption;
    if (state.ack === 'before') {
      if (!state.processed.includes(victim.msg)) lost.push(victim.msg);
      caption = lost.includes(victim.msg)
        ? `${victim.id} crashes holding m${victim.msg}. It had already been acknowledged, so the queue believes it is done: m${victim.msg} is lost for good (at-most-once).`
        : `${victim.id} crashes after finishing m${victim.msg}. Nothing is lost this time, but a crash earlier would have lost it.`;
    } else if (victim.state === 'acking') {
      caption = `${victim.id} crashes after finishing m${victim.msg} but before acknowledging it. After ${TIMEOUT}s the queue will deliver it again and it will be processed a second time (a duplicate).`;
    } else {
      caption = `${victim.id} crashes while working on m${victim.msg}. It was never acknowledged, so after ${TIMEOUT}s the queue delivers it to another consumer: nothing is lost.`;
    }
    return { ...state, consumers, lost, caption };
  },

  duplicates(state) {
    return state.processed.length - new Set(state.processed).size;
  },

  stats(state) {
    const working = state.consumers.filter((c) => c.state !== 'idle' && !c.down).length;
    return [
      ['Waiting in the queue', `${state.backlog.length}`], ['Being worked on', `${working}`], ['Processed', `${new Set(state.processed).size}`],
      ['Processed twice', `${queueModel.duplicates(state)}`], ['Lost', `${state.lost.length}`], ['Redelivered', `${state.redelivered}`],
    ];
  },
};

export const queueScene = {
  id: 'queue',
  title: 'A message queue: backlog, acknowledgements and crashes',
  label: 'Animation of a producer, a queue and consumers, with acknowledgements and a consumer crash',
  size: [640, 300],
  params: [
    { id: 'consumers', label: 'Consumers', type: 'range', min: 1, max: 4, value: 2 },
    { id: 'rate', label: 'Producer rate', type: 'choice', value: '1', options: [['1', '1 message per second'], ['2', '2 messages per second']] },
    { id: 'ack', label: 'Acknowledge', type: 'choice', value: 'after', options: [['after', 'After processing'], ['before', 'Before processing']] },
  ],
  actions: [{ id: 'crash', label: 'Crash a busy consumer' }],
  ...queueModel,

  draw(g, state) {
    g.append(s('rect', { x: 10, y: 120, width: 90, height: 56, rx: 10, class: 'viz-node' }));
    g.append(s('text', { x: 55, y: 153, class: 'viz-label', 'text-anchor': 'middle' }, 'Producer'));
    g.append(s('line', { x1: 100, y1: 148, x2: 150, y2: 148, class: 'viz-edge on', 'marker-end': 'url(#arrow)' }));
    g.append(s('rect', { x: 150, y: 70, width: 200, height: 156, rx: 12, class: 'viz-panel' }));
    g.append(s('text', { x: 250, y: 90, class: 'viz-label', 'text-anchor': 'middle' }, `Queue · ${state.backlog.length} waiting`));
    const shown = state.backlog.slice(0, 15);
    shown.forEach((id, n) => {
      g.append(s('rect', { x: 162 + (n % 5) * 36, y: 104 + Math.floor(n / 5) * 36, width: 30, height: 28, rx: 5, class: 'viz-chip' }));
      g.append(s('text', { x: 177 + (n % 5) * 36, y: 123 + Math.floor(n / 5) * 36, class: 'viz-sub', 'text-anchor': 'middle' }, `m${id}`));
    });
    if (state.backlog.length > 15) g.append(s('text', { x: 250, y: 216, class: 'viz-sub', 'text-anchor': 'middle' }, `+${state.backlog.length - 15} more`));
    const step = Math.min(70, Math.floor(270 / state.consumers.length));
    state.consumers.forEach((c, n) => {
      const y = 12 + n * step;
      g.append(s('line', { x1: 350, y1: 148, x2: 420, y2: y + 24, class: `viz-edge${c.down ? ' dashed' : ''}`, 'marker-end': 'url(#arrow)' }));
      g.append(s('rect', { x: 420, y, width: 210, height: step - 8, rx: 8, class: `viz-node${c.down ? ' bad' : c.state === 'idle' ? '' : ' ok'}` }));
      g.append(s('text', { x: 434, y: y + 26, class: 'viz-label' }, c.id));
      const label = c.down ? 'crashed' : c.state === 'idle' ? 'idle' : c.state === 'working' ? `working on m${c.msg}` : `acknowledging m${c.msg}`;
      g.append(s('text', { x: 616, y: y + 26, class: c.down ? 'viz-edge-label bad' : 'viz-sub', 'text-anchor': 'end' }, label));
    });
  },
};
