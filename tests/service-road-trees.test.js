import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

globalThis.location={search:'?direction='+(process.env.HMI_TEST_DIRECTION??'east')};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {ramps}=await import('../src/corridor-network.js');
const {nearServiceRoad}=await import('../src/junctions.js');
hook.deregister();

test('tree planting excludes both service yards’ actual road footprints, but not surrounding land',()=>{
  const roads=ramps.filter(road=>road.link.service);
  assert.ok(roads.length>1);
  let checked=0;
  for(const {vertices,link} of roads){
    for(let i=0;i<link.faces.length;i+=3){
      const [a,b,c]=link.faces.slice(i,i+3).map(index=>vertices[index]);
      if(Math.abs((b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2]))<1e-6)continue;
      assert.equal(nearServiceRoad((a[0]+b[0]+c[0])/3,(a[2]+b[2]+c[2])/3),true);
      checked++;
    }
  }
  assert.ok(checked>100);
  const [x,,z]=roads[0].vertices[0];
  assert.equal(nearServiceRoad(x,z,2),true);
  assert.equal(nearServiceRoad(x+1000,z+1000,2),false);
});
