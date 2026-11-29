// One leader and two followers. Writes reach the followers after a delay. Asynchronous replication acknowledges at once; semi-synchronous
// waits for the first follower. Crash the leader to see what is lost. The model is pure and tested in Node.
import { s } from '../svg.js';

export const WRITES = 8;
const DELAYS = { F1: 1, F2: 3 }; // seconds for a write to reach each follower

export const replicationModel = {
  init({ mode = 'async' } = {}) {
    return {
      mode, t: 0, next: 1, leader: 'L', leaderLog: [], logs: { F1: [], F2: [] }, pending: [], acked: [], lost: [], down: false,
      caption: 'A leader and two followers. Clients write to the leader, which copies each write to the followers. Press Step to send a write.',
    };
  },

  step(state) {
    if (state.down || state.t >= WRITES + 4) return null;
    const t = state.t + 1;
    const logs = { F1: state.logs.F1.slice(), F2: state.logs.F2.slice() };
    const acked = state.acked.slice();
    const pending = [];
    for (const p of state.pending) {
      if (p.at <= t) {
        logs[p.node].push(p.id);
        if (state.mode === 'semi-sync' && p.node === 'F1' && !acked.includes(p.id)) acked.push(p.id);
      } else pending.push(p);
    }
    let { next } = state;
    const leaderLog = state.leaderLog.slice();
    let caption = `Second ${t}: no new write. Replication continues.`;
    if (next <= WRITES) {
      const id = next;
      next += 1;
      leaderLog.push(id);
      for (const node of ['F1', 'F2']) pending.push({ node, id, at: t + DELAYS[node] });
      if (state.mode === 'async') {
        acked.push(id);
        caption = `Second ${t}: write w${id} is applied on the leader and acknowledged to the client straight away. It is still travelling to the followers.`;
      } else caption = `Second ${t}: write w${id} is applied on the leader. The client is not told yet: the leader waits until follower F1 has it.`;
    }
    return { ...state, t, next, leaderLog, logs, pending, acked, caption };
  },

  act(state, action) {
    if (state.down) return state;
    if (action === 'readFollower') {
      const behind = state.leaderLog.length - state.logs.F2.length;
      return { ...state, caption: behind > 0 ? `A read served by follower F2 is ${behind} write${behind === 1 ? '' : 's'} behind the leader: it returns stale data.` : 'Follower F2 has caught up, so a read from it is current right now.' };
    }
    if (action !== 'crash') return state;
    const best = ['F1', 'F2'].reduce((a, b) => (state.logs[b].length > state.logs[a].length ? b : a));
    const lost = state.acked.filter((id) => !state.logs[best].includes(id));
    const tail = state.leaderLog.filter((id) => !state.logs[best].includes(id));
    return {
      ...state, down: true, leader: best, lost, pending: [],
      caption: `The leader crashes. ${best} has the most writes and is promoted. ${lost.length ? `Writes ${lost.map((id) => `w${id}`).join(', ')} were acknowledged to clients but never reached it: they are lost.` : 'Every acknowledged write exists on the new leader: nothing the clients were told about is lost.'}${tail.length && !lost.length ? ` (${tail.map((id) => `w${id}`).join(', ')} was never acknowledged, so those clients retry.)` : ''}`,
    };
  },

  stats(state) {
    return [
      ['Acknowledged to clients', `${state.acked.length}`], ['Leader has', `${state.leaderLog.length} writes`],
      ['F1 has', `${state.logs.F1.length}`], ['F2 has', `${state.logs.F2.length}`], ['Lost on failover', state.down ? `${state.lost.length}` : 'n/a'],
    ];
  },
};

export const replicationScene = {
  id: 'replication',
  title: 'Replication: lag, stale reads and failover',
  label: 'Animation of a leader replicating writes to two followers, with a leader crash',
  size: [640, 300],
  params: [{ id: 'mode', label: 'Replication', type: 'choice', value: 'async', options: [['async', 'Asynchronous'], ['semi-sync', 'Semi-synchronous (wait for F1)']] }],
  actions: [{ id: 'readFollower', label: 'Read from follower F2' }, { id: 'crash', label: 'Crash the leader' }],
  ...replicationModel,

  draw(g, state) {
    const boxes = [['L', 'Leader', state.leaderLog, 20], ['F1', 'Follower F1', state.logs.F1, 106], ['F2', 'Follower F2', state.logs.F2, 192]];
    for (const [id, title, log, y] of boxes) {
      const promoted = state.down && state.leader === id;
      const dead = state.down && id === 'L';
      g.append(s('rect', { x: 10, y, width: 620, height: 74, rx: 10, class: `viz-node${dead ? ' bad' : promoted ? ' ok' : id === 'L' ? ' accent' : ''}` }));
      g.append(s('text', { x: 24, y: y + 24, class: 'viz-label' }, dead ? `${title} (crashed)` : promoted ? `${title} (new leader)` : title));
      for (let n = 1; n <= WRITES; n += 1) {
        const has = log.includes(n);
        const cls = has ? `viz-chip ${state.acked.includes(n) ? 'hit' : ''}`.trim() : 'viz-slot empty';
        g.append(s('rect', { x: 24 + (n - 1) * 72, y: y + 36, width: 62, height: 28, rx: 6, class: cls }));
        g.append(s('text', { x: 55 + (n - 1) * 72, y: y + 55, class: has ? 'viz-label' : 'viz-sub', 'text-anchor': 'middle' }, `w${n}`));
      }
    }
    g.append(s('text', { x: 10, y: 292, class: 'viz-sub' }, 'Green border: acknowledged to the client. Dashed: not on this server yet.'));
    if (state.lost.length) g.append(s('text', { x: 630, y: 292, class: 'viz-edge-label bad', 'text-anchor': 'end' }, `lost: ${state.lost.map((id) => `w${id}`).join(' ')}`));
  },
};
