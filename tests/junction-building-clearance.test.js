import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

globalThis.location={search:'?direction='+(process.env.HMI_TEST_DIRECTION??'east')};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {settlementPlan,settlementFocus}=await import('../src/settlement-plan.js');
const {junctionOverlapsLot,junctions}=await import('../src/junctions.js');
hook.deregister();

test('buildings clear the graded junction mesh without removing the nearby village',()=>{
  const {parcels}=settlementPlan();
  const {x:focusX,z:focusZ}=settlementFocus('ramp-zhang');
  const nearby=parcels.filter(({x,z})=>Math.hypot(x-focusX,z-focusZ)<500);
  assert.ok(nearby.length>30);
  assert.ok(!parcels.some(lot=>[854573672,938066463].includes(lot.seed)));
  for(const {x,z,angle,width,depth} of parcels){
    assert.equal(junctionOverlapsLot({x,z,c:Math.cos(angle),s:Math.sin(angle),w:width/2,d:depth/2},.65),false);
  }
});

test('a rotated building footprint crossing a ramp is rejected even when its centre is outside',()=>{
  const {vertices,link}=junctions.find(j=>!j.link.service&&j.link.faces.length>50);
  const [a,b,c]=link.faces.slice(0,3).map(i=>vertices[i]);
  const x=(a[0]+b[0]+c[0])/3,z=(a[2]+b[2]+c[2])/3;
  const nx=x+500,nz=z+500,cos=Math.SQRT1_2,sin=-Math.SQRT1_2;
  assert.equal(junctionOverlapsLot({x:nx,z:nz,c:cos,s:sin,w:1,d:1}),false);
  assert.equal(junctionOverlapsLot({x:nx,z:nz,c:cos,s:sin,w:710,d:1}),true);
});
