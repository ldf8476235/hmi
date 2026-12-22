import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

globalThis.location={search:'?direction='+(process.env.HMI_TEST_DIRECTION??'east')};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {lengthM,forward}=await import('../src/section.js');
const {loadRenderedRoad}=await import('../src/rendered-road.js');
const {auxiliaryWidth}=await import('../src/junctions.js');
const {bayLocation}=await import('../src/road-bays.js');
hook.deregister();

test('remote auxiliary links do not widen scene endpoints in either carriageway',()=>{
  const {at}=loadRenderedRoad();
  for(const side of [-1,1]){
    for(const d of [0,lengthM]){
      assert.equal(auxiliaryWidth(d,side),0);
      assert.ok(Math.abs(at(d-4,side).outside-at(d+4,side).outside)<.4);
    }
  }
});

test('genuine auxiliary lanes within the scene retain their widening',()=>{
  for(const side of [-1,1]){
    const {at}=loadRenderedRoad();
    let maximum=0;
    for(let d=100;d<lengthM-100;d+=5){
      const s=at(d,side);
      if(s.bay)continue; // Parking bays use their sampled curb, not a generic shoulder setback.
      maximum=Math.max(maximum,s.auxiliary);
      if(s.auxiliary>.6)assert.ok(s.outside>=s.outerLine+s.auxiliary+2.85-1e-8);
    }
    assert.ok(maximum>3);
  }
});

test('surveyed parking bays retain their own curb and match live positions across both sides',()=>{
  const {at}=loadRenderedRoad();
  for(const side of [-1,1]){
    let samples=0;
    for(let d=0;d<lengthM;d+=2){
      const s=at(d,side);
      if(!s.bay||s.auxiliary<=.6)continue;
      samples++;
      const {bay}=s;
      assert.equal(s.outside,bay.curb);
      assert.equal(s.auxiliary,bay.width);
      assert.ok(bay.curb-s.outerLine-s.auxiliary>.30,'the outer marking stays inside the bay curb');
      assert.ok(s.shoulder>s.outerLine&&s.shoulder<s.outside);
      assert.ok(s.apron>=0);
      assert.ok(Math.abs(s.axis-bay.axis)<.25,'rendered and live matching axes agree');
      const match=bayLocation(s.axis+side*s.shoulder,-forward(d));
      assert.equal(match?.side,side);
      assert.ok(Math.abs(match.position-d)<.02);
      assert.equal(bayLocation(bay.axis+side*(bay.curb+.2),-forward(d)),null);
    }
    assert.ok(samples>20,'both carriageways contain usable bays');
  }
});
