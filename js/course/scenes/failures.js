// "Charge this card" over an unreliable network: a timeout does not say whether the work happened. The model is pure and tested in Node.
// The events for the chosen failure are worked out once in init(); step() walks through them.
import { s } from '../svg.js';

const TIMEOUT = 3;

export function plan({ failure, retries, idempotency }) {
  const events = [];
  let charged = 0;
  const e = (caption, arrow, extra = {}) => events.push({ caption, arrow, charged, belief: 'waiting', ...extra });
  e('The client sends "charge order 42" and starts a timer.', 'request');
  if (failure === 'request-lost') {
    e('The network drops the request. The server never hears about it.', 'request-dropped');
  } else if (failure === 'response-lost') {
    charged = 1;
    e('The server receives the request and charges the card.', 'processed');
    e('The server replies "ok", but the network drops the reply.', 'reply-dropped');
  } else {
    e(`The server is slow (a long garbage-collection pause, say). The client's ${TIMEOUT} second timer runs out first.`, 'slow');
  }
  e(`${TIMEOUT} seconds pass with no reply. The client cannot tell whether the charge happened.`, 'timeout', { belief: 'unknown' });
  if (retries === 'off') {
    if (failure === 'slow') { charged = 1; e('Later, the slow server finishes and charges the card. The client has already given up and reports a failure.', 'processed', { belief: 'failed' }); }
    else e(`The client gives up and tells the user "payment failed". ${failure === 'response-lost' ? 'But the card WAS charged.' : 'The card was not charged, so that was correct this time.'}`, 'give-up', { belief: 'failed' });
    return events;
  }
  e('The client retries the same request.', 'request');
  if (failure === 'slow') {
    charged = 1;
    e('The slow server finishes the first request and charges the card.', 'processed');
  }
  if (idempotency === 'on') {
    e(failure === 'request-lost'
      ? 'The server has not seen this idempotency key before, so it charges the card once.'
      : 'The server has seen this idempotency key. It does not charge again and returns the stored result.', 'processed-once', { belief: 'ok', charged: failure === 'request-lost' ? 1 : 1 });
    charged = 1;
  } else {
    charged += 1;
    e(failure === 'request-lost' ? 'The server charges the card. One charge, exactly as intended.' : 'The server cannot tell this is a repeat, so it charges the card again: the customer is charged twice.', 'processed-twice', { belief: 'ok', charged });
  }
  return events;
}

export const failureModel = {
  init({ failure = 'response-lost', retries = 'on', idempotency = 'off' } = {}) {
    const events = plan({ failure, retries, idempotency });
    return { failure, retries, idempotency, events, i: 0, current: null, caption: 'A client calls a payment service over a network that can fail. Press Step to follow one request.' };
  },

  step(state) {
    if (state.i >= state.events.length) return null;
    const current = state.events[state.i];
    return { ...state, i: state.i + 1, current, caption: current.caption };
  },

  act(state) { return state; },

  stats(state) {
    const c = state.current;
    return [
      ['Times the card was charged', c ? `${c.charged}` : '0'],
      ['What the client believes', c ? { waiting: 'waiting', unknown: 'does not know', failed: 'payment failed', ok: 'payment succeeded' }[c.belief] : 'waiting'],
      ['Step', `${state.i} of ${state.events.length}`],
    ];
  },
};

export const failureScene = {
  id: 'failures',
  title: 'Partial failure: a timeout does not tell you what happened',
  label: 'Animation of a client calling a payment server where the request, the reply or the server itself fails',
  size: [640, 260],
  params: [
    { id: 'failure', label: 'What goes wrong', type: 'choice', value: 'response-lost', options: [['request-lost', 'The request is lost'], ['response-lost', 'The reply is lost'], ['slow', 'The server is slow']] },
    { id: 'retries', label: 'Client retries', type: 'choice', value: 'on', options: [['on', 'Yes'], ['off', 'No']] },
    { id: 'idempotency', label: 'Idempotency key', type: 'choice', value: 'off', options: [['off', 'Not used'], ['on', 'Used']] },
  ],
  actions: [],
  ...failureModel,

  draw(g, state) {
    const c = state.current;
    const kind = c?.arrow ?? '';
    g.append(s('rect', { x: 10, y: 80, width: 120, height: 70, rx: 10, class: 'viz-node' }));
    g.append(s('text', { x: 70, y: 120, class: 'viz-label', 'text-anchor': 'middle' }, 'Client'));
    g.append(s('rect', { x: 420, y: 80, width: 130, height: 70, rx: 10, class: `viz-node${kind.startsWith('processed') ? ' ok' : ''}` }));
    g.append(s('text', { x: 485, y: 120, class: 'viz-label', 'text-anchor': 'middle' }, 'Server'));
    g.append(s('rect', { x: 420, y: 190, width: 130, height: 54, rx: 10, class: 'viz-node' }));
    g.append(s('text', { x: 485, y: 213, class: 'viz-label', 'text-anchor': 'middle' }, 'Card charges'));
    g.append(s('text', { x: 485, y: 234, class: 'viz-sub', 'text-anchor': 'middle' }, c ? `${c.charged}` : '0'));
    const arrow = (x1, x2, y, label, cls) => {
      g.append(s('line', { x1, y1: y, x2, y2: y, class: `viz-edge ${cls}`.trim(), 'marker-end': 'url(#arrow)' }));
      g.append(s('text', { x: (x1 + x2) / 2, y: y - 8, class: 'viz-edge-label', 'text-anchor': 'middle' }, label));
    };
    if (kind === 'request') arrow(130, 420, 105, 'charge order 42', 'on');
    if (kind === 'request-dropped') { arrow(130, 280, 105, 'charge order 42', 'on bad'); g.append(s('text', { x: 300, y: 112, class: 'viz-edge-label bad' }, '✕ lost')); }
        if (kind === 'reply-dropped') { arrow(420, 290, 135, 'ok', 'on bad'); g.append(s('text', { x: 270, y: 142, class: 'viz-edge-label bad' }, '✕ lost')); }
    if (kind === 'slow') g.append(s('text', { x: 485, y: 70, class: 'viz-edge-label bad', 'text-anchor': 'middle' }, 'busy… still working'));
    if (kind === 'timeout' || kind === 'give-up') g.append(s('text', { x: 70, y: 70, class: 'viz-edge-label bad', 'text-anchor': 'middle' }, `timeout after ${TIMEOUT}s`));
    if (kind === 'processed-once' || kind === 'processed-twice') arrow(420, 130, 135, 'ok', 'on ok');
  },
};
