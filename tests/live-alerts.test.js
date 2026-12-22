import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {alertStack} from '../src/hmi/alerts.js';
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {startLive}=await import('../src/hmi/live.js');
const {liveData}=await import('../src/hmi/live-data.js');
const {sceneLabelAnchors}=await import('../src/hmi/scene-event-labels.js');
hook.deregister();

class Element{
  dataset={};children=[];hidden=true;
  setAttribute(){}
  append(...nodes){for(const n of nodes)this.insertBefore(n,null);}
  insertBefore(n,before){n.remove();n.parentNode=this;this.children.splice(before?this.children.indexOf(before):this.children.length,0,n);}
  remove(){
    if(!this.parentNode)return;
    this.parentNode.children=this.parentNode.children.filter(n=>n!==this);
    this.parentNode=null;
  }
}
test('live banners expire only from the local 3s silence timer; new pushes extend it and clear removes it',t=>{
  let now=0;
  const intervals=[],socketList=[],spoken=[],prefs=new Map();
  const container=new Element(),voice=new Element(),notice=new Element(),status=new Element();
  t.mock.method(globalThis.performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',f=>intervals.push(f));
  t.mock.method(globalThis,'setTimeout',()=>1);
  const mocks={
    window:{addEventListener(){},speechSynthesis:{cancel(){},speak:m=>spoken.push(m.text)}},
    document:{createElement:()=>new Element(),getElementById:()=>notice},
    requestAnimationFrame:f=>f(),
    location:{protocol:'http:'},
    SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
    localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},
    WebSocket:class{
      static OPEN=1;readyState=1;
      constructor(url){this.url=url;socketList.push(this);}
      send(){}
      close(){this.readyState=3;}
    }
  };
  const saved=Object.fromEntries(Object.keys(mocks).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const [k,v] of Object.entries(mocks))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
  t.after(()=>{for(const [k,v] of Object.entries(saved)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}});
  const render=alertStack(container,voice),state={};
  assert.equal(voice.checked,true);
  startLive(state,new URLSearchParams('vehicleId=fixture&direction=east'),status,
    ()=>render({...state,events:state.liveEvents}));
  const event=socketList.find(s=>s.url.endsWith('/event'));
  event.onopen();
  const push=(data)=>event.onmessage({data:JSON.stringify({uuid:'test',receiveVehicle:'fixture',alertType:'501',alert:'前方占道施工，请注意',timestamp:10000+now,...data})});
  const at=(time)=>{now=time;for(const f of intervals)f();};
  push({uuid:'unknown',alertType:'9999',alert:'不支持的事件',alertPoints:['116.23174,39.17062']});
  push({uuid:'missing-code',alertType:undefined,alert:'没有编码的事件'});
  assert.deepEqual(state.liveEvents,[],'unsupported codes never enter the display state');
  assert.equal(container.hidden,true);
  assert.deepEqual(spoken,[]);
  push({lastStopTime:.1});
  assert.equal(container.hidden,false);
  assert.deepEqual(spoken,['前方占道施工，请注意']);
  at(1500);assert.equal(container.hidden,false,'short backend duration is ignored');
  push({lastStopTime:99});
  at(3000);assert.equal(container.hidden,false,'fresh push renews expiry');
  const top=()=>container.children.map(c=>c.children[1].textContent);
  at(4200);push({uuid:'clear-test',alert:'另一条告警'});
  assert.deepEqual(top(),['另一条告警']);
  at(4250);push({uuid:'test',timestamp:14250});
  assert.deepEqual(top(),['另一条告警'],'an older alert update does not reclaim the top');
  assert.equal(state.liveEvents.length,2,'replacing the banner does not remove the old event');
  at(4300);push({uuid:'third',alert:'第三条告警'});
  assert.deepEqual(top(),['第三条告警']);
  at(4350);push({uuid:'third',alertType:'9999',state:'cleared'});
  assert.deepEqual(top(),['第三条告警'],'unsupported codes cannot clear an allowed event');
  push({uuid:'third',alertType:undefined,state:'cleared'});
  assert.deepEqual(top(),[],'superseded alerts do not return after the latest is cleared');
  assert.equal(container.hidden,true);
  assert.deepEqual(spoken,['前方占道施工，请注意','另一条告警','第三条告警']);
  at(4400);push({uuid:'timeout',alert:'新的告警'});
  at(7399);assert.equal(container.hidden,false);
  event.onclose();
  at(7400);assert.equal(container.hidden,true,'expires during reconnect even without a socket');
  assert.equal(container.children.length,0);
  voice.checked=false;voice.onchange();
  const afterReload=new Element();
  alertStack(new Element(),afterReload);
  assert.equal(afterReload.checked,false);
});
test('all eight supported live alert codes retain their specialized rendering types',()=>{
  const state={liveEvents:[],tracks:[],position:0};
  const data=liveData(state,1);
  const supported=[[100,'accident'],[401,'debris'],[407,'water'],[451,'slope'],[501,'work'],
    [5506,'slow'],[6518,'blind'],[6520,'merge']];
  for(const [code,type] of supported){
    data.event({uuid:'supported-'+code,alertType:code,alert:'测试告警',timestamp:code},0);
    assert.equal(state.liveEvents.find(e=>e.id==='supported-'+code)?.type,type);
  }
});

test('a retained road marker keeps the same label and appearance after the banner times out',()=>{
  const event={id:'debris',type:'debris',located:true,from:301,to:301,lane:1,tone:'danger'};
  const frame={precise:true,mapReady:true,liveEvents:true,side:1,position:100,tracks:[],support:[]};
  const anchors=props=>sceneLabelAnchors({...frame,events:[{...event,...props}]});
  const fresh=anchors({stale:false});
  assert.equal(fresh.length,1);
  assert.equal(fresh[0].title,'遗撒物');
  assert.equal(fresh[0].tone,'danger');
  assert.deepEqual(anchors({stale:true}),fresh);
  assert.deepEqual(anchors({stale:true,clear:true}),[]);
});
