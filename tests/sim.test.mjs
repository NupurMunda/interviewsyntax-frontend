import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cacheModel, STAMPEDE_CLIENTS } from '../js/course/scenes/cache.js';
import { LIMIT, rateModel, TICKS, WINDOW } from '../js/course/scenes/ratelimit.js';
import { assignMod, assignRing, buildRing, hash32, KEY_COUNT, ownerOf, ringModel } from '../js/course/scenes/ring.js';

// The lesson simulations: pure state machines, so what the animation shows can be checked without a browser.
const run = (model, state) => { for (let next = model.step(state); next; next = model.step(state)) state = next; return state; };

describe('cache simulation', () => {
  it('a hit does not read the database and makes the key most recently used', () => {
    let s = cacheModel.init({ capacity: 3, ttl: 8 });
    s = cacheModel.step(s); // A miss
    s = cacheModel.step(s); // B miss
    s = cacheModel.step(s); // A hit
    assert.equal(s.hits, 1);
    assert.equal(s.dbReads, 2);
    assert.deepEqual(s.cache.map((e) => e.key), ['B', 'A']);
    assert.equal(s.last.result, 'hit');
  });

  it('evicts the least recently used entry when full, and says which one', () => {
    let s = cacheModel.init({ capacity: 2, ttl: 14, workload: 'hot' }); // A B A A C ...
    for (let n = 0; n < 5; n += 1) s = cacheModel.step(s);
    assert.deepEqual(s.cache.map((e) => e.key), ['A', 'C']); // B was least recently used when C arrived
    assert.equal(s.last.evicted, 'B');
    assert.equal(s.evictions, 1);
    assert.match(s.caption, /B, the least recently used entry, was evicted/);
  });

  it('treats an entry older than the TTL as a miss and reloads it', () => {
    const s = run(cacheModel, cacheModel.init({ capacity: 6, ttl: 3, workload: 'hot' }));
    assert.ok(s.expired > 0);
    assert.ok(s.results.includes('expired'));
    const roomy = run(cacheModel, cacheModel.init({ capacity: 6, ttl: 14, workload: 'hot' }));
    assert.equal(roomy.expired, 0);
    assert.ok(roomy.hits > s.hits, 'a longer TTL gives more hits');
  });

  it('a scan that is bigger than the cache never hits: capacity is the lever, not luck', () => {
    const small = run(cacheModel, cacheModel.init({ capacity: 6, workload: 'scan', ttl: 14 }));
    assert.equal(small.hits, 0);
    assert.equal(small.dbReads, small.i);
  });

  it('hits plus misses always equals the requests served, and the run ends', () => {
    const s = run(cacheModel, cacheModel.init({}));
    assert.equal(s.hits + s.misses, s.i);
    assert.equal(cacheModel.step(s), null);
  });

  it('a stampede costs one read per client, or one read with single-flight', () => {
    const base = run(cacheModel, cacheModel.init({ capacity: 4 }));
    const without = cacheModel.act(base, 'stampede');
    assert.equal(without.dbReads - base.dbReads, STAMPEDE_CLIENTS);
    const flight = run(cacheModel, cacheModel.init({ capacity: 4, singleFlight: 'on' }));
    assert.equal(cacheModel.act(flight, 'stampede').dbReads - flight.dbReads, 1);
    assert.equal(cacheModel.act(base, 'unknown'), base);
  });

  it('never mutates the state it was given (the player keeps history for Back)', () => {
    const s = cacheModel.init({});
    const frozen = JSON.stringify(s);
    cacheModel.step(s);
    cacheModel.act(s, 'stampede');
    assert.equal(JSON.stringify(s), frozen);
  });
});

describe('rate limiter simulation', () => {
  const finish = (algorithm, workload, extra = {}) => run(rateModel, { ...rateModel.init({ algorithm, workload, ...extra }) });

  it('fixed window lets a burst across the boundary through: 2x the limit inside two seconds', () => {
    const s = finish('fixed-window', 'boundary');
    assert.equal(s.allowed, LIMIT * 2);
    assert.equal(rateModel.peak(s.history, 2), LIMIT * 2);
  });

  it('sliding window and token bucket hold the limit across that same boundary', () => {
    for (const algorithm of ['sliding-window', 'token-bucket']) {
      const s = finish(algorithm, 'boundary');
      assert.equal(rateModel.peak(s.history, 2), LIMIT, algorithm);
      assert.equal(s.rejected, LIMIT, algorithm);
    }
  });

  it('a token bucket allows a burst up to its capacity, then refills at limit/window per second', () => {
    const s = finish('token-bucket', 'burst');
    assert.deepEqual(s.history[3], { t: 3, allowed: LIMIT, rejected: 3, bypassed: 0 });
    assert.equal(s.history[15].allowed, LIMIT, 'the bucket is full again 12 seconds later');
  });

  it('steady traffic at the limit is never rejected by any algorithm', () => {
    for (const algorithm of ['token-bucket', 'fixed-window', 'sliding-window']) assert.equal(finish(algorithm, 'steady').rejected, 0, algorithm);
  });

  it('the sliding window forgets a request exactly one window later', () => {
    const full = { ...rateModel.init({ algorithm: 'sliding-window' }), log: Array(LIMIT).fill(9) };
    assert.equal(rateModel.decide({ ...full, t: 18 }).ok, false, 'still inside the window');
    assert.equal(rateModel.decide({ ...full, t: 9 + WINDOW }).ok, true, 'one window later it no longer counts');
  });

  it('when the store is down the failure policy decides: fail-open bypasses the limit, fail-closed refuses everything', () => {
    for (const [policy, allowed, rejected] of [['fail-open', 8, 0], ['fail-closed', 0, 8]]) {
      let s = rateModel.init({ algorithm: 'token-bucket', workload: 'burst', onFailure: policy });
      s = rateModel.act(s, 'outage');
      s = run(rateModel, s);
      assert.equal(s.history[3].allowed, allowed, policy);
      assert.equal(s.history[3].rejected, rejected, policy);
      assert.equal(s.bypassed, allowed * 2, policy);
    }
  });

  it('restoring the store resumes counting', () => {
    let s = rateModel.act(rateModel.init({}), 'outage');
    assert.equal(s.down, true);
    s = rateModel.act(s, 'outage');
    assert.equal(s.down, false);
  });

  it('every request is either allowed or rejected, and the run ends after the last second', () => {
    const s = finish('fixed-window', 'burst');
    assert.equal(s.allowed + s.rejected, 16);
    assert.equal(rateModel.step(s), null);
  });
});

describe('consistent hashing simulation', () => {
  it('the hash is deterministic, 32-bit and spreads similar names apart', () => {
    assert.equal(hash32('key-1'), hash32('key-1'));
    assert.ok(hash32('key-1') !== hash32('key-2'));
    const quarters = [0, 0, 0, 0];
    for (let n = 0; n < KEY_COUNT; n += 1) quarters[Math.floor((hash32(`key-${n}`) / 2 ** 32) * 4)] += 1;
    assert.ok(Math.min(...quarters) >= 15, `keys spread over the ring: ${quarters}`);
  });

  it('a key belongs to the next server point clockwise, wrapping past the end', () => {
    const ring = [{ pos: 100, node: 'A' }, { pos: 200, node: 'B' }, { pos: 300, node: 'C' }];
    assert.equal(ownerOf(ring, 150), 'B');
    assert.equal(ownerOf(ring, 200), 'B');
    assert.equal(ownerOf(ring, 301), 'A');
    assert.equal(ownerOf(ring, 5), 'A');
  });

  it('adding a server only ever moves keys TO the new server', () => {
    for (const vnodes of [1, 4, 32]) {
      const before = assignRing(['A', 'B', 'C'], vnodes);
      const after = assignRing(['A', 'B', 'C', 'D'], vnodes);
      before.forEach((owner, i) => { if (owner !== after[i]) assert.equal(after[i], 'D', `vnodes ${vnodes}`); });
    }
  });

  it('removing a server only moves that server\'s keys', () => {
    const before = assignRing(['A', 'B', 'C', 'D'], 8);
    const after = assignRing(['A', 'B', 'C'], 8);
    before.forEach((owner, i) => { if (owner !== 'D') assert.equal(after[i], owner); });
  });

  it('moves far fewer keys than hash mod N when a server is added', () => {
    const state = ringModel.init({ vnodes: 32 });
    const next = ringModel.addNode(state);
    assert.ok(next.change.ringMoved < next.change.modMoved / 2, `${next.change.ringMoved} vs ${next.change.modMoved}`);
    assert.ok(next.change.ringMoved <= KEY_COUNT * 0.4, 'about one key in four moves, not most of them');
    assert.ok(next.change.modMoved >= KEY_COUNT * 0.5, 'mod N reshuffles most keys');
  });

  it('more points per server balance the load better', () => {
    const spread = (vnodes) => {
      const owners = assignRing(['A', 'B', 'C', 'D'], vnodes);
      const counts = ['A', 'B', 'C', 'D'].map((n) => owners.filter((o) => o === n).length);
      return Math.max(...counts) - Math.min(...counts);
    };
    assert.ok(spread(32) < spread(1), `${spread(32)} vs ${spread(1)}`);
  });

  it('crashing the busiest server hands its keys to the others and keeps every key owned', () => {
    let s = ringModel.init({ vnodes: 4 });
    const load = (state) => state.nodes.map((n) => state.ring.filter((o) => o === n).length);
    const busiest = state => state.nodes[load(state).indexOf(Math.max(...load(state)))];
    const victim = busiest(s);
    s = ringModel.act(s, 'crash');
    assert.ok(!s.nodes.includes(victim));
    assert.equal(s.ring.length, KEY_COUNT);
    assert.ok(s.ring.every((o) => s.nodes.includes(o)));
  });

  it('keeps at least two servers and at most six', () => {
    let s = ringModel.init({});
    s = ringModel.act(s, 'crash');
    assert.equal(ringModel.act(s, 'crash').nodes.length, 2);
    for (let n = 0; n < 6; n += 1) s = ringModel.act(s, 'add');
    assert.equal(s.nodes.length, 6);
  });

  it('the scripted tour ends after adding and then crashing a server, and does not mutate its input', () => {
    const s0 = ringModel.init({});
    const frozen = JSON.stringify(s0);
    const s1 = ringModel.step(s0);
    const s2 = ringModel.step(s1);
    assert.equal(JSON.stringify(s0), frozen);
    assert.equal(s1.nodes.length, 4);
    assert.equal(s2.nodes.length, 3);
    assert.equal(ringModel.step(s2), null);
    assert.equal(assignMod(['A', 'B', 'C']).length, KEY_COUNT);
    assert.equal(buildRing(['A', 'B'], 3).length, 6);
  });
});
