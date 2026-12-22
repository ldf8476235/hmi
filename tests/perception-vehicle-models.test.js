import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {perceptionVehicleKind} from '../src/hmi/perception-vehicle-kind.js';

function inspect(name){
  const b=readFileSync(new URL('../blender/archive/quaternius/'+name+'.glb',import.meta.url));
  assert.equal(b.toString('ascii',0,4),'glTF');
  const j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
  for(const wheel of ['wheel_fl','wheel_fr','wheel_rl','wheel_rr']){
    const node=j.nodes.find(n=>n.name===wheel);
    assert.ok(Number.isInteger(node?.mesh), name+' missing '+wheel);
    assert.ok(node.translation?.[1]>.2&&node.translation?.[1]<.4, 'wheel pivot above ground');
  }
  for(const name of ['paint','headlight','taillight']) assert.ok(j.materials.some(m=>m.name===name));
  assert.equal(j.images?.length??0,0);
  return j.meshes.flatMap(m=>m.primitives).reduce((sum,p)=>sum+j.accessors[p.indices].count/3,0);
}
test('ordinary perception vehicles use only sedan and suv',()=>{
  assert.equal(perceptionVehicleKind(13),'sedan');
  assert.equal(perceptionVehicleKind(6),'suv');
  assert.equal(perceptionVehicleKind(3),'suv');
  assert.equal(perceptionVehicleKind(5),'sedan');
});
for(const kind of ['quaternius-sport','quaternius-suv'])test('archived '+kind+' has grounded independent wheels, lights and a dedicated lower LOD',()=>{
  const near=kind,far=kind+'-far';
  const n=inspect(near),f=inspect(far);
  assert.ok(n<3600&&f<n*.65,`${kind}: ${n} -> ${f}`);
  console.log(`${kind}: ${n} -> ${f} triangles`);
});
