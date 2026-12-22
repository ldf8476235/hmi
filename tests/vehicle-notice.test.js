import test from 'node:test';
import assert from 'node:assert/strict';
import {vehicleNotice} from '../src/hmi/vehicle-notice.js';
const point={longitude:116.1591242,latitude:39.1629758,speed:0};
function fixture(){
  const node={dataset:{}},state={offRoad:{covered:true,nearMap:false}},timers=new Map();
  let next=0, reduce=false, paints=0;
  const notice=vehicleNotice(node,state,()=>paints++,{
    start(fn,ms){assert.equal(ms,550);timers.set(++next,fn);return next;},
    stop:id=>timers.delete(id),reduced:()=>reduce
  });
  return {node,state,timers,notice,step(){for(const call of timers.values())call();},
    reduced(){reduce=true;},get paints(){return paints;}};
}
test('offline, off-route and matched positions have separate notice and blink states',()=>{
  const f=fixture();
  f.notice.set('offline');
  assert.equal(f.node.textContent,'车辆离线');
  assert.equal(f.node.hidden,false);
  assert.equal(f.timers.size,0);
  f.notice.update('未匹配当前路段',point,0);
  assert.equal(f.node.hidden,true);
  f.notice.update('未匹配当前路段',point,500);
  f.notice.update('未匹配当前路段',point,1000);
  assert.equal(f.node.textContent,'车辆当前位置脱离高精度地图');
  assert.equal(f.state.egoOutside,true);
  f.step();
  assert.equal(f.state.egoBlinkHidden,true);
  const paints=f.paints;
  f.notice.update('未匹配当前路段',point);
  assert.equal(f.paints,paints);
  assert.equal(f.timers.size,1);
  f.step();
  assert.equal(f.state.egoBlinkHidden,false);
  f.notice.update('已定位',point);
  assert.equal(f.node.hidden,true);
  assert.equal(f.state.egoOutside,false);
  assert.equal(f.state.egoBlinkHidden,false);
  assert.equal(f.timers.size,0);
});
test('only position packets may trigger an off-route warning; dropout stops blinking',()=>{
  const f=fixture();
  f.notice.update('未匹配当前路段',{speed:0});
  assert.equal(f.timers.size,0);
  f.notice.update('未匹配当前路段',point,0);
  f.notice.update('未匹配当前路段',point,1000);
  f.step();
  f.notice.update('未匹配当前路段',{speed:12});
  assert.equal(f.node.textContent,'车辆当前位置脱离高精度地图');
  assert.equal(f.timers.size,1);
  f.reduced(); f.step();
  assert.equal(f.state.egoBlinkHidden,false);
  f.step();
  assert.equal(f.state.egoBlinkHidden,false);
  f.notice.set('offline');
  assert.equal(f.node.textContent,'车辆离线');
  assert.equal(f.state.egoOutside,false);
  assert.equal(f.timers.size,0);
});

test('near-edge fixes cancel pending and active warnings without marking the car located',()=>{
  const f=fixture();
  function fix(now,nearMap){
    f.state.offRoad.nearMap=nearMap;
    f.notice.update('未匹配当前路段',point,now);
  }
  fix(0,false);
  fix(900,true);
  fix(1200,false);
  fix(2000,false);
  assert.equal(f.node.hidden,true);
  assert.equal(f.timers.size,0);
  fix(2300,false);
  f.step();
  assert.equal(f.state.egoBlinkHidden,true);
  fix(2400,true);
  assert.equal(f.node.hidden,true);
  assert.equal(f.state.egoBlinkHidden,false);
  assert.equal(f.timers.size,0);
  assert.ok(f.state.offRoad);
});
