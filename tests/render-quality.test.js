import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameMeter, qualityLevel, renderScale, initialRenderQuality} from '../src/render-quality.js';

test('high is the default and auto keeps the existing hardware starting tier',()=>{
  assert.equal(initialRenderQuality(),'high');
  assert.equal(qualityLevel('auto',3),3);
  assert.equal(qualityLevel('high',3),0);
  assert.equal(qualityLevel('lite',0),2);
  assert.ok(renderScale('high',2,500_000,true)>renderScale('lite',2,500_000,true));
  assert.ok(renderScale('high',2,5_000_000,true)<1);
});
test('meter reports only rendered frames and resets on idle',()=>{
  const shown=[];
  const fps=createFrameMeter(value=>shown.push(value));
  for(let n=0;n<=48;++n){
    if(n%2===0)fps.render(n*1000/60);
    else fps.skip(n*1000/60);
  }
  assert.deepEqual(shown,['30 FPS']);
  fps.skip(1301);
  assert.deepEqual(shown,['30 FPS','— FPS']);
  for(let n=0;n<=48;++n)fps.render(1500+n*1000/60);
  assert.equal(shown.at(-1),'60 FPS');
  fps.reset();
  assert.equal(shown.at(-1),'— FPS');
});

test('FPS defaults to 60 and caps frames across 60, 90, 120 and 144 Hz',async()=>{
  const {initialFpsLimit,createFrameGate}=await import('../src/render-quality.js');
  assert.equal(initialFpsLimit(),60);
  for(const refresh of [60,90,120,144]){
    for(const cap of [30,60,120]){
      const gate=createFrameGate(cap);
      let count=0;
      for(let i=0;i<refresh*10;++i)if(gate.allow(i*1000/refresh))++count;
      assert.ok(Math.abs(count-Math.min(cap,refresh)*10)<=1,`${refresh}Hz cap ${cap}: ${count}`);
    }
  }
});
test('changing cap is immediate without catch-up frame bursts',async()=>{
  const {createFrameGate}=await import('../src/render-quality.js');
  const gate=createFrameGate(30);
  assert.ok(gate.allow(0));
  assert.equal(gate.allow(16),false);
  assert.ok(gate.allow(500));
  assert.equal(gate.allow(501),false);
  gate.setLimit(120);
  assert.ok(gate.allow(505));
  assert.equal(gate.allow(510),false);
  assert.ok(gate.allow(514));
});

test('ultra is opt-in, remembers selection and raises only its render budget',()=>{
  assert.equal(initialRenderQuality(),'high');
  assert.equal(qualityLevel('ultra',3),0);
  assert.equal(renderScale('ultra',3,1_000_000,true),Math.sqrt(8.3));
  assert.equal(renderScale('high',3,1_000_000,true),Math.sqrt(2.15));
  globalThis.localStorage={getItem:()=> 'ultra'};
  try{assert.equal(initialRenderQuality(),'ultra');}
  finally{delete globalThis.localStorage;}
});
