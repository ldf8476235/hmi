import test from 'node:test';
import assert from 'node:assert/strict';
import {safeBankSection} from '../src/farm-relief.js';
const edge={x:85,d:452,worldX:100,worldZ:-452,left:-12,right:19};
const alignments=[()=>-5,()=>12];
test('raised banks are excluded at the highway toe, and wherever map ways or yards intersect a segment',()=>{
  assert.ok(safeBankSection([edge,{...edge,d:466}],alignments,()=>true));
  assert.equal(safeBankSection([edge,{...edge,x:53}],alignments,()=>true),false);
  assert.equal(safeBankSection([edge,{...edge,worldX:25}],alignments,()=>true),false);
  assert.equal(safeBankSection([edge,{...edge,worldZ:-453}],alignments,(_,z)=>z!==-453),false);
});
