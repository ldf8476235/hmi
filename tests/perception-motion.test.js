import test from 'node:test';
import assert from 'node:assert/strict';
import {observationExpired} from '../src/hmi/perception-motion.js';

test('expiry depends on local arrival, even when the device clock is ahead',()=>{
  const track={seenAt:100,at:1700000000000};
  assert.equal(observationExpired(track,899),false);
  assert.equal(observationExpired(track,900),true);
});
