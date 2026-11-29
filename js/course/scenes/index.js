import { cacheScene } from './cache.js';
import { rateScene } from './ratelimit.js';
import { ringScene } from './ring.js';
import { failureScene } from './failures.js';
import { lbScene } from './loadbalancer.js';
import { queueScene } from './queue.js';
import { replicationScene } from './replication.js';
import { shardScene } from './sharding.js';

// Lesson JSON refers to a simulation by one of these names: { "type": "scene", "ref": "cache" }.
export const SCENES = { cache: cacheScene, ratelimit: rateScene, ring: ringScene, loadbalancer: lbScene, replication: replicationScene, sharding: shardScene, queue: queueScene, failures: failureScene };
