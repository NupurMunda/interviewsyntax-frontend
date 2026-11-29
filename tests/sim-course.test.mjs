import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lbModel } from '../js/course/scenes/loadbalancer.js';
import { queueModel, TIMEOUT } from '../js/course/scenes/queue.js';
import { failureModel, plan } from '../js/course/scenes/failures.js';
import { replicationModel, WRITES } from '../js/course/scenes/replication.js';
import { BATCHES, PER_BATCH, shardModel } from '../js/course/scenes/sharding.js';

// The simulations added with the full course: pure state machines, so what the animation shows can be checked without a browser.
const runAll = (model, state) => { for (let n = model.step(state); n; n = model.step(state)) state = n; return state; };

describe('load balancer simulation', () => {
  it('every request is sent somewhere, and the run ends', () => {
    for (const algorithm of ['round-robin', 'least-connections', 'ip-hash']) {
      const s = runAll(lbModel, lbModel.init({ algorithm }));
      assert.equal(s.servers.reduce((n, x) => n + x.served + x.errors, 0), lbModel.requests, algorithm);
      assert.equal(lbModel.step(s), null);
    }
  });

  it('round robin deals requests out in turn; least connections never piles more on one server at once', () => {
    const rr = runAll(lbModel, lbModel.init({ algorithm: 'round-robin' }));
    assert.deepEqual(rr.servers.map((x) => x.served), [6, 6, 6]);
    const peak = (algorithm) => {
      let s = lbModel.init({ algorithm });
      let m = 0;
      for (let n = lbModel.step(s); n; n = lbModel.step(s)) { s = n; m = Math.max(m, ...s.servers.map((x) => x.active.length)); }
      return m;
    };
    assert.ok(peak('least-connections') <= peak('round-robin'));
  });

  it('hashing the client keeps each client on one server', () => {
    let s = lbModel.init({ algorithm: 'ip-hash' });
    const seen = {};
    for (let n = lbModel.step(s); n; n = lbModel.step(s)) { s = n; (seen[s.last.client] ??= new Set()).add(s.last.server); }
    for (const [client, servers] of Object.entries(seen)) assert.equal(servers.size, 1, client);
  });

  it('without health checks a dead server keeps receiving traffic and failing; with them it is skipped', () => {
    const run = (healthChecks) => runAll(lbModel, lbModel.act(lbModel.init({ algorithm: 'round-robin', healthChecks }), 'fail'));
    assert.ok(run('off').servers.find((x) => x.down).errors > 0);
    const on = run('on');
    assert.equal(on.servers.reduce((n, x) => n + x.errors, 0), 0);
    assert.equal(on.servers.reduce((n, x) => n + x.served, 0), lbModel.requests);
  });

  it('never mutates the state it is given', () => {
    const s0 = lbModel.init({});
    const frozen = JSON.stringify(s0);
    lbModel.step(s0);
    lbModel.act(s0, 'fail');
    assert.equal(JSON.stringify(s0), frozen);
  });
});

describe('replication simulation', () => {
  const upTo = (mode, steps) => { let s = replicationModel.init({ mode }); for (let n = 0; n < steps; n += 1) s = replicationModel.step(s); return s; };

  it('followers receive every write after their delay, in order', () => {
    const s = runAll(replicationModel, replicationModel.init({}));
    assert.deepEqual(s.logs.F1, Array.from({ length: WRITES }, (_, n) => n + 1));
    assert.deepEqual(s.logs.F2, s.logs.F1);
  });

  it('asynchronous replication loses acknowledged writes when the leader crashes right after a write', () => {
    const s = replicationModel.act(upTo('async', 3), 'crash');
    assert.ok(s.lost.length > 0);
    assert.equal(s.down, true);
    assert.equal(replicationModel.step(s), null);
  });

  it('semi-synchronous replication loses nothing it acknowledged, at any moment', () => {
    for (let steps = 1; steps <= WRITES + 3; steps += 1) assert.deepEqual(replicationModel.act(upTo('semi-sync', steps), 'crash').lost, [], `after ${steps} seconds`);
  });

  it('a follower read is stale while a write is still travelling, and current once it has caught up', () => {
    assert.match(replicationModel.act(upTo('async', 3), 'readFollower').caption, /behind the leader/);
    assert.match(replicationModel.act(runAll(replicationModel, replicationModel.init({})), 'readFollower').caption, /caught up/);
  });

  it('promotes the most up-to-date follower', () => {
    assert.equal(replicationModel.act(upTo('async', 4), 'crash').leader, 'F1');
  });
});

describe('sharding simulation', () => {
  const finish = (strategy, workload) => runAll(shardModel, shardModel.init({ strategy, workload }));
  const skew = (s) => Math.max(...s.counts) / (s.keys.length / s.shards);

  it('every write lands on exactly one shard', () => {
    const s = finish('hash', 'random');
    assert.equal(s.keys.length, BATCHES * PER_BATCH);
    assert.equal(s.counts.reduce((a, b) => a + b, 0), s.keys.length);
  });

  it('range sharding with ever-increasing ids sends everything to one shard; hashing spreads it', () => {
    assert.ok(skew(finish('range', 'sequential')) > 3.5);
    assert.ok(skew(finish('hash', 'sequential')) < 1.5);
  });

  it('random keys are fine either way, but one celebrity key stays hot even with hashing', () => {
    assert.ok(skew(finish('range', 'random')) < 1.6);
    assert.ok(skew(finish('hash', 'celebrity')) > 1.5);
  });

  it('adding a shard with hash mod N moves most keys', () => {
    const s = shardModel.act(finish('hash', 'random'), 'add');
    assert.equal(s.shards, 5);
    assert.ok(s.moved.share > 60, `${s.moved.share}%`);
    assert.equal(s.counts.reduce((a, b) => a + b, 0), s.keys.length);
  });
});

describe('message queue simulation', () => {
  const upTo = (opts, n) => { let s = queueModel.init(opts); for (let k = 0; k < n; k += 1) s = queueModel.step(s); return s; };

  it('with enough consumers every message is processed exactly once', () => {
    const s = runAll(queueModel, queueModel.init({ consumers: 2, rate: '1' }));
    assert.equal(new Set(s.processed).size, 12);
    assert.equal(queueModel.duplicates(s), 0);
    assert.equal(s.backlog.length, 0);
  });

  it('too few consumers build a backlog; more consumers drain it', () => {
    assert.ok(upTo({ consumers: 1, rate: '2' }, 10).backlog.length > 8);
    assert.ok(upTo({ consumers: 4, rate: '2' }, 10).backlog.length < 3);
  });

  it('acknowledging before processing loses the message when the consumer crashes', () => {
    let s = queueModel.act(upTo({ consumers: 2, ack: 'before' }, 3), 'crash');
    assert.equal(s.lost.length, 1);
    s = runAll(queueModel, s);
    assert.ok(!s.processed.includes(s.lost[0]));
  });

  it('acknowledging after processing redelivers after the timeout, and nothing is lost', () => {
    const s = runAll(queueModel, queueModel.act(upTo({ consumers: 2, ack: 'after' }, 3), 'crash'));
    assert.equal(s.lost.length, 0);
    assert.ok(s.redelivered >= 1);
    assert.equal(new Set(s.processed).size, 12, 'every message is processed in the end');
    assert.ok(TIMEOUT > 0);
  });

  it('a crash between finishing and acknowledging gives a message that is processed twice', () => {
    let s = queueModel.init({ consumers: 1, ack: 'after' });
    for (let n = 0; n < 12 && !s.consumers.some((c) => c.state === 'acking'); n += 1) s = queueModel.step(s);
    assert.ok(s.consumers.some((c) => c.state === 'acking'), 'reached the moment between finishing and acknowledging');
    const crashed = queueModel.act(s, 'crash');
    assert.match(crashed.caption, /second time/);
    // With one consumer down nobody picks the message up again, so add a second consumer's worth of time by restarting the model with two.
    let two = queueModel.init({ consumers: 2, ack: 'after' });
    for (let n = 0; n < 12 && !two.consumers.some((c) => c.state === 'acking'); n += 1) two = queueModel.step(two);
    const finished = runAll(queueModel, queueModel.act(two, 'crash'));
    assert.ok(queueModel.duplicates(finished) >= 1);
  });

  it('a crash with no busy consumer changes nothing', () => {
    assert.equal(queueModel.act(queueModel.init({}), 'crash').lost.length, 0);
  });
});

describe('partial failure simulation', () => {
  const last = (opts) => { const events = plan(opts); return events[events.length - 1]; };

  it('a lost reply with no retry: the card is charged but the client reports a failure', () => {
    const e = last({ failure: 'response-lost', retries: 'off', idempotency: 'off' });
    assert.equal(e.charged, 1);
    assert.equal(e.belief, 'failed');
  });

  it('retrying without an idempotency key charges twice when the reply was lost or the server was only slow', () => {
    for (const failure of ['response-lost', 'slow']) assert.equal(last({ failure, retries: 'on', idempotency: 'off' }).charged, 2, failure);
  });

  it('a lost request is safe to retry with or without a key', () => {
    for (const idempotency of ['on', 'off']) assert.equal(last({ failure: 'request-lost', retries: 'on', idempotency }).charged, 1, idempotency);
  });

  it('an idempotency key makes every retry safe: one charge, and the client ends up knowing', () => {
    for (const failure of ['request-lost', 'response-lost', 'slow']) {
      const e = last({ failure, retries: 'on', idempotency: 'on' });
      assert.equal(e.charged, 1, failure);
      assert.equal(e.belief, 'ok', failure);
    }
  });

  it('after a timeout the client always "does not know", and the steps run to the end', () => {
    let s = failureModel.init({});
    const beliefs = [];
    for (let n = failureModel.step(s); n; n = failureModel.step(s)) { s = n; beliefs.push(s.current.belief); }
    assert.ok(beliefs.includes('unknown'));
    assert.equal(failureModel.step(s), null);
  });
});
