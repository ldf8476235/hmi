import assert from 'node:assert/strict';
import test from 'node:test';
import {vergePoint,ditchLine,joinedBridgeRanges,terminalKind} from '../src/embankment-profile.js';

test('roadside finish mirrors outside the surveyed edge and follows the existing slope',()=>{
  const section={axis:14,outside:13.5},road=1.22;
  for(const side of [-1,1]){
    const marks=[.006,.14,.74,.94].map(f=>vergePoint(section,side,road,f));
    assert.ok(marks.every(([x])=>side*(x-section.axis)>section.outside));
    assert.ok(marks[0][1]>marks.at(-1)[1]);
    assert.ok(side*(ditchLine(section,side,road,0)-marks.at(-1)[0])>.5);
  }
});
test('junction terminations only occur at rail transitions; parallel decks share an expansion joint',()=>{
  assert.deepEqual([terminalKind(true,true),terminalKind(true,false),terminalKind(false,true),terminalKind(false,false)],[0,-1,1,0]);
  assert.deepEqual(joinedBridgeRanges([[11,55],[10,56],[64,66],[90,165]]),[[10,56],[90,165]]);
});
