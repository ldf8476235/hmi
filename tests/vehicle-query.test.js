import test from 'node:test';
import assert from 'node:assert/strict';
import {readVehicleId} from '../src/hmi/vehicle-query.js';

const read=query=>readVehicleId(new URLSearchParams(query));

test('both supported URL keys preserve the original vehicle ID case',()=>{
  assert.equal(read('vehicleId=Ci4JCUCV'),'Ci4JCUCV');
  assert.equal(read('vehicleid=Ci4JCUCV'),'Ci4JCUCV');
});
test('canonical key takes priority when both keys are present',()=>{
  assert.equal(read('vehicleid=lower&vehicleId=Canonical'),'Canonical');
});
test('absent and explicitly empty IDs remain distinct',()=>{
  assert.equal(read('preview=6518'),undefined);
  assert.equal(read('vehicleid=%20'),'');
});
