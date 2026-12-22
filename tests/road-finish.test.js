import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group} from 'three';
import {shoulderDistances,bridgeContact} from '../src/road-finish.js';
import {groundContact} from '../src/ground-contact.js';

for(const direction of ['east','west']){
  test(direction+' shoulder boundary distances follow both carriageways at every stored station',()=>{
    const data=JSON.parse(readFileSync(new URL('../src/data/road-render-'+direction+'.json',import.meta.url)));
    for(const side of [-1,1]){
      const rows=data.road[side>0?1:0].map((r,i)=>[i,i*data.step,side*r[4]/1000,side*r[2]/1000]);
      const distances=shoulderDistances(rows,side);
      for(const [i,,a,b] of rows){
        const inner=4*i+(side<0?2:0),outer=4*i+(side<0?0:2);
        assert.equal(distances[inner],0);
        assert.equal(distances[outer+1],0);
        assert.ok(Math.abs(distances[inner+1]-Math.abs(a-b))<1e-6);
        assert.equal(distances[outer],distances[inner+1]);
      }
    }
  });
}
test('bridge contact stops between decks and does not occlude the road',()=>{
  const bridge=bridgeContact(),scene=new Group();
  for(const d of [0,4,8,64,68])bridge.row(d,-20,20,-d);
  bridge.addTo(scene);
  const [mesh]=scene.children;
  assert.equal(mesh.material.depthWrite,false);
  assert.equal(mesh.geometry.index.count,3*7*6);
  const z=mesh.geometry.attributes.position;
  const ids=mesh.geometry.index.array;
  for(let i=0;i<ids.length;i+=3){
    const zs=Array.from(ids.slice(i,i+3),k=>z.getZ(k));
    assert.equal(Math.max(...zs)-Math.min(...zs),4);
  }
});
test('a contact footprint outside the atlas cannot wrap onto the opposite edge',()=>{
  const contact=groundContact();
  const mat={onBeforeCompile(){},customProgramCacheKey(){return 'test';}};
  contact.stamp(-2048,0,9,9,125);
  contact.apply([mat]);
  const shader={vertexShader:'',fragmentShader:'',uniforms:{}};
  mat.onBeforeCompile(shader);
  const {data,width}=shader.uniforms.contactMap.value.image;
  assert.ok(data[384*width+1]>0);
  assert.equal(data[384*width-1],0);
  assert.equal(data[384*width],0);
});
