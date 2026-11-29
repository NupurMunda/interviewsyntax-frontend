// A load balancer in front of three servers, one request per second. Requests take different times, so the choice of algorithm matters.
// The model is pure and tested in Node.
import { s } from '../svg.js';

const DURATIONS = [4, 1, 1, 5, 1, 2, 1, 5, 1, 1, 4, 1, 2, 1, 5, 1, 1, 2]; // how long each request keeps a server busy, in seconds
const CLIENTS = ['u1', 'u2', 'u3', 'u1', 'u4', 'u2', 'u5', 'u1', 'u3', 'u6', 'u2', 'u4', 'u1', 'u5', 'u3', 'u2', 'u6', 'u1'];
const NAMES = { 'round-robin': 'Round robin', 'least-connections': 'Least connections', 'ip-hash': 'Hash of the client' };
const clientHash = (id) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0);

export const lbModel = {
  requests: DURATIONS.length,

  init({ algorithm = 'round-robin', healthChecks = 'on' } = {}) {
    return {
      algorithm, healthChecks: healthChecks === 'on', t: 0, i: 0, rr: 0, last: null,
      servers: ['S1', 'S2', 'S3'].map((id) => ({ id, active: [], served: 0, errors: 0, down: false })),
      caption: `${NAMES[algorithm]}. Each request keeps a server busy for 1 to 5 seconds. Press Step to send the next one.`,
    };
  },

  // The servers a balancer will consider: with health checks it stops sending to servers that fail them.
  candidates(state) {
    return state.servers.filter((server) => !state.healthChecks || !server.down);
  },

  pick(state, client) {
    const list = lbModel.candidates(state);
    if (!list.length) return { server: null, rr: state.rr };
    if (state.algorithm === 'round-robin') return { server: list[state.rr % list.length], rr: state.rr + 1 };
    if (state.algorithm === 'least-connections') return { server: list.reduce((best, s2) => (s2.active.length < best.active.length ? s2 : best)), rr: state.rr };
    return { server: list[clientHash(client) % list.length], rr: state.rr };
  },

  step(state) {
    if (state.i >= DURATIONS.length) return null;
    const t = state.t + 1;
    const client = CLIENTS[state.i];
    const duration = DURATIONS[state.i];
    const servers = state.servers.map((server) => ({ ...server, active: server.active.filter((end) => end > t) }));
    const { server, rr } = lbModel.pick({ ...state, servers }, client);
    const next = { ...state, t, i: state.i + 1, rr, servers };
    if (!server) return { ...next, last: { client, server: null }, caption: `Request from ${client}: every server has failed its health check, so there is nowhere to send it. The client gets an error.` };
    const target = next.servers.find((x) => x.id === server.id);
    if (target.down) {
      target.errors += 1;
      return { ...next, last: { client, server: target.id, error: true }, caption: `Request from ${client} goes to ${target.id}, which is down and is still being sent traffic because health checks are off. The request fails.` };
    }
    target.active = [...target.active, t + duration];
    target.served += 1;
    const why = state.algorithm === 'round-robin' ? 'it is the next in turn' : state.algorithm === 'least-connections' ? `it has the fewest active requests (${target.active.length - 1})` : `${client} always hashes to the same server`;
    return { ...next, last: { client, server: target.id }, caption: `Request from ${client} (takes ${duration}s) goes to ${target.id} because ${why}.` };
  },

  act(state, action) {
    if (action !== 'fail') return state;
    const alive = state.servers.filter((server) => !server.down);
    if (alive.length <= 1) return { ...state, caption: 'The demo keeps one server alive.' };
    const victim = alive[1] ?? alive[0];
    const servers = state.servers.map((server) => (server.id === victim.id ? { ...server, down: true, active: [] } : server));
    return { ...state, servers, caption: `${victim.id} crashes. ${state.healthChecks ? 'The health check notices and the balancer stops sending it traffic.' : 'With health checks off, the balancer does not know and keeps sending it a share of the traffic.'}` };
  },

  stats(state) {
    const busiest = Math.max(...state.servers.map((server) => server.active.length));
    return [
      ...state.servers.map((server) => [server.id, server.down ? `down · ${server.errors} failed requests` : `${server.active.length} active · ${server.served} served`]),
      ['Most active at once', `${busiest}`], ['Requests sent', `${state.i} of ${DURATIONS.length}`],
    ];
  },
};

export const lbScene = {
  id: 'loadbalancer',
  title: 'Load balancing: three algorithms, one failure',
  label: 'Animation of a load balancer spreading requests across three servers',
  size: [640, 300],
  params: [
    { id: 'algorithm', label: 'Algorithm', type: 'choice', value: 'round-robin', options: Object.entries(NAMES) },
    { id: 'healthChecks', label: 'Health checks', type: 'choice', value: 'on', options: [['on', 'On'], ['off', 'Off']] },
  ],
  actions: [{ id: 'fail', label: 'Crash a server' }],
  ...lbModel,

  draw(g, state) {
    g.append(s('rect', { x: 10, y: 120, width: 90, height: 56, rx: 10, class: 'viz-node' }));
    g.append(s('text', { x: 55, y: 153, class: 'viz-label', 'text-anchor': 'middle' }, state.last ? state.last.client : 'Clients'));
    g.append(s('rect', { x: 200, y: 110, width: 130, height: 76, rx: 10, class: 'viz-node accent' }));
    g.append(s('text', { x: 265, y: 145, class: 'viz-label', 'text-anchor': 'middle' }, 'Load balancer'));
    g.append(s('text', { x: 265, y: 163, class: 'viz-sub', 'text-anchor': 'middle' }, NAMES[state.algorithm]));
    g.append(s('line', { x1: 100, y1: 148, x2: 200, y2: 148, class: 'viz-edge on', 'marker-end': 'url(#arrow)' }));
    state.servers.forEach((server, n) => {
      const y = 14 + n * 94;
      const hit = state.last && state.last.server === server.id;
      g.append(s('line', { x1: 330, y1: 148, x2: 430, y2: y + 40, class: `viz-edge${hit ? ` on${state.last.error ? ' bad' : ' ok'}` : ''}${server.down ? ' dashed' : ''}`, 'marker-end': 'url(#arrow)' }));
      g.append(s('rect', { x: 430, y, width: 200, height: 80, rx: 10, class: `viz-node${server.down ? ' bad' : hit ? ' ok' : ''}` }));
      g.append(s('text', { x: 446, y: y + 24, class: 'viz-label' }, server.id));
      g.append(s('text', { x: 614, y: y + 24, class: server.down ? 'viz-edge-label bad' : 'viz-sub', 'text-anchor': 'end' }, server.down ? 'DOWN' : `${server.active.length} active`));
      for (let k = 0; k < 6; k += 1) g.append(s('rect', { x: 446 + k * 28, y: y + 40, width: 22, height: 22, rx: 4, class: k < server.active.length ? 'viz-token' : 'viz-slot empty' }));
    });
  },
};
