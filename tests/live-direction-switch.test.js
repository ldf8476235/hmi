import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Scene} from 'three';

const direction=process.env.HMI_TEST_DIRECTION??'east';
const other=direction==='east'?'west':'east';
const original='http://localhost/rw-hmi/?vehicleId=fixture&coord=wgs84&direction='+direction+'&quality=high';
globalThis.location={search:new URL(original).search,protocol:'http:',href:original,replace:()=>assert.fail('unexpected navigation')};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {default:routes}=await import('../src/data/g18-section.json',{with:{type:'json'}});
const {matchRoute,routeSwitchTracker,toWgs84}=await import('../src/hmi/live-route.js');
const {startLive}=await import('../src/hmi/live.js');
const {selectScene,snapshot}=await import('../src/hmi/model.js');
const {section,forward,northAngle,worldPoint,roadSection,installSurveyProfile}=await import('../src/section.js');
const {loadRenderedRoad}=await import('../src/rendered-road.js');
const {heading}=await import('../src/roadway.js');
const {incidentLayer}=await import('../src/hmi/scene-details.js');
hook.deregister();

function point(side,step=0){
  const line=routes[side].lineWGS84;
  const i=(line.length>>1)+step,[longitude,latitude]=line[i];
  const [x,y]=line[i-1],[xx,yy]=line[i+1];
  const heading=(Math.atan2((xx-x)*Math.cos(latitude*Math.PI/180),yy-y)*180/Math.PI+360)%360;
  return {longitude,latitude,heading,speed:36};
}
function trackerHarness(coordinateSystem=false){
  const tracker=routeSwitchTracker(direction);
  return (position,now,label='未匹配当前路段',timestamp=10_000+now)=>tracker.observe({
    label,value:{...position,timestamp},now,coordinateSystem
  });
}
test('only switches after at least three points sustained for 700 ms',()=>{
  const check=trackerHarness();
  assert.equal(check(point(other),0),undefined);
  assert.equal(check(point(other),350),undefined);
  assert.equal(check(point(other),700),other);
});
test('stopped vehicle, inconsistent heading, missing fix and isolated GPS jumps do not switch',()=>{
  const check=trackerHarness();
  const far=point(other);
  const wrong={...far,heading:(far.heading+180)%360};
  assert.equal(check(far,0),undefined);
  assert.equal(check({...far,speed:0},450),undefined);
  assert.equal(check(far,900),undefined);
  assert.equal(check(wrong,1350),undefined);
  assert.equal(check(far,1800),undefined);
  assert.equal(check(point(direction),2250,'已定位'),undefined);
  assert.equal(check(far,2700),undefined);
  assert.equal(check({speed:30},3150),undefined);
  assert.equal(check(far,3600),undefined);
});
test('duplicate timestamps, delayed bursts and report gaps do not establish a switch',()=>{
  const check=trackerHarness();
  assert.equal(check(point(other),0,undefined,1000),undefined);
  assert.equal(check(point(other),300,undefined,1000),undefined);
  assert.equal(check(point(other),350,undefined,1700),undefined);
  assert.equal(check(point(other),360,undefined,2400),undefined);
  assert.equal(check(point(other),3100,undefined,5200),undefined);
});
test('routes GCJ-02 using the established coordinate system',()=>{
  const fix=point(other);
  let g={...fix};
  for(let i=0;i<3;i++){
    const [lon,lat]=toWgs84(g.longitude,g.latitude);
    g={...g,longitude:g.longitude+fix.longitude-lon,latitude:g.latitude+fix.latitude-lat};
  }
  assert.equal(matchRoute(g,{coordinateSystem:false,strict:true}),undefined);
  assert.equal(matchRoute(g,{strict:true})?.direction,other);
});
function harness(t,params=new URL(original).searchParams){
  const sockets=[],changes=[];
  let closePage,now=0,reloads=0;
  const offline={dataset:{},hidden:true,textContent:''};
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',()=>0);
  t.mock.method(globalThis,'clearInterval',()=>{});
  t.mock.method(location,'replace',()=>{reloads++;});
  globalThis.document={getElementById:()=>offline};
  globalThis.requestAnimationFrame=fn=>{fn();};
  globalThis.window={addEventListener:(name,fn)=>{if(name==='pagehide')closePage=fn;}};
  globalThis.WebSocket=class {
    constructor(url){this.url=url;sockets.push(this);}
    close(){this.closed=true;}
  };
  t.after(()=>closePage?.());
  const state=selectScene();
  const data=startLive(state,params,{textContent:''},()=>{},next=>changes.push(next));
  const send=(index,p,time)=>{
    now=time;
    sockets[index].onmessage({data:JSON.stringify({vehicleId:'fixture',timestamp:10_000+time,...p})});
  };
  return {state,data,offline,changes,sockets,send,reloads:()=>reloads};
}

for(const key of ['vehicleId','vehicleid']){
  test(key+' sends the unmodified live subscription',t=>{
    const h=harness(t,new URLSearchParams(key+'=Ci4JCUCV&preview=6518'));
    assert.equal(h.state.vehicleId,'Ci4JCUCV');
    assert.equal(h.state.liveEgo,true);
    const sent=[];
    assert.equal(h.sockets.length,3);
    h.sockets[0].send=payload=>sent.push(JSON.parse(payload));
    h.sockets[0].onopen();
    assert.equal(sent[0].vehicleId,'Ci4JCUCV');
    assert.equal(sent[0].dataType,'VEH');
  });
}

test('round-trip U-turn switches direction in place, preserves subscriptions and uses the latest GPS fix',t=>{
  const h=harness(t);
  h.send(0,point(direction),0);
  assert.equal(h.state.quality,'lane');
  const lastOnRoad=h.state.reportedPoint;
  const lastStation=h.state.position;
  h.send(0,point(other),200);
  assert.equal(h.state.offRoad?.covered,true);
  assert.deepEqual(h.state.reportedPoint,lastOnRoad);
  assert.equal(h.state.position,lastStation);
  assert.equal(h.state.side,1);
  assert.equal(h.offline.hidden,true,'a fix on the opposite carriageway is still on the map');
  h.send(0,point(other),550);
  assert.deepEqual(h.data.displayState(550).reportedPoint,lastOnRoad);
  assert.deepEqual(h.changes,[]);
  h.send(0,point(other),900);
  assert.deepEqual(h.changes,[other]);
  assert.equal(h.state.side,-1);
  assert.equal(h.state.quality,'lane');
  assert.equal(h.state.offRoad,null);
  assert.equal(h.offline.hidden,true);
  assert.ok(Math.cos(snapshot(h.state).egoYaw-(northAngle-point(other).heading*Math.PI/180))>.99);
  const newPoint=point(other,1);
  h.send(0,newPoint,1300);
  const [x,z]=worldPoint([newPoint.longitude,newPoint.latitude]);
  assert.deepEqual(h.state.reportedPoint,{x,z});
  const yaw=snapshot(h.state).egoYaw;
  h.send(0,{...newPoint,speed:0,heading:180},1500);
  assert.ok(Math.cos(snapshot(h.state).egoYaw-yaw)>.99, 'a stopped fix must not reverse the car');
  for(const time of [1600,1950,2300])h.send(0,point(direction),time);
  assert.deepEqual(h.changes,[other,direction]);
  assert.equal(h.state.side,1);
  assert.equal(h.state.quality,'lane');
  assert.equal(h.sockets.length,3);
  assert.ok(h.sockets.every(s=>!s.closed));
  assert.equal(h.reloads(),0);
});

test('first fix on the opposite carriageway does not load a second page',t=>{
  const h=harness(t,new URLSearchParams('vehicleId=fixture&coord=wgs84'));
  h.send(0,point(other),0);
  assert.deepEqual(h.changes,[other]);
  assert.equal(h.state.quality,'lane');
  assert.equal(h.state.side,-1);
  assert.equal(h.reloads(),0);
});

function modelPoint(d,side){
  const [lon,lat]=section.lineWGS84[0],a=northAngle,z=forward(d);
  const s=roadSection(d,side),x=s.axis+side*s.lanes[1];
  return {longitude:lon+(Math.cos(a)*x+Math.sin(a)*z)/(111320*Math.cos(lat*Math.PI/180)),
    latitude:lat+(Math.cos(a)*z-Math.sin(a)*x)/111100,
    heading:((a-heading(d,side)+(side===-1?Math.PI:0))*180/Math.PI+720)%360,speed:36};
}
test('after switching, same-side traffic remains associated and warning distance decreases toward lower stations',t=>{
  installSurveyProfile(loadRenderedRoad());
  t.after(()=>installSurveyProfile(null));
  const h=harness(t,new URLSearchParams('vehicleId=fixture&coord=wgs84'));
  h.send(0,modelPoint(2000,-1),0);
  assert.equal(h.state.side,-1);
  const target=modelPoint(1920,-1);
  h.send(1,{targets:[{...target,vehicleId:'lead',targetType:2},{...modelPoint(1960,1),vehicleId:'oncoming',targetType:2}]},50);
  h.send(2,{alertType:'6518',eventVehicle:'lead',uuid:'fcw',eventVehiclePoints:[target.longitude+','+target.latitude]},60);
  const before=snapshot(h.state);
  assert.equal(before.tracks.length,2);
  assert.equal(before.blindEvent?.distance,80);
  assert.equal(before.blindEvent?.side,-1);
  assert.equal(before.blindEvent?.targetId,h.state.tracks.find(c=>c.vehicleId==='lead')?.id);
  h.send(0,modelPoint(1950,-1),100);
  assert.equal(snapshot(h.state).blindEvent?.distance,30);
  h.send(0,modelPoint(1913,-1),200);
  h.data.step(200);
  assert.ok(snapshot(h.state).blindEvent,'event remains 7 m after its endpoint');
  h.send(0,modelPoint(1909,-1),300);
  h.data.step(300);
  assert.equal(snapshot(h.state).blindEvent,undefined);
  assert.equal(h.reloads(),0);
});

test('live work-zone effects remain through 10 m past the endpoint in both directions',()=>{
  for(const side of [1,-1]){
    const end=side===1?2000:1800;
    const state={...selectScene(),side,external:true,liveEgo:true,tracks:[],liveEvents:[
      {id:'work-zone',workZone:true,type:'work',located:true,from:1800,to:2000,lane:2,side}
    ]};
    for(const metres of [7,10]){
      state.position=end+side*metres;
      assert.equal(snapshot(state).events[0]?.fine,true);
    }
    state.position=end+side*11;
    assert.deepEqual(snapshot(state).events,[]);
  }
});

test('reverse 3D warning overlay lands on the opposite pavement in the original scene',()=>{
  const scene=new Scene(),draw=incidentLayer(scene);
  const road=roadSection(1928,-1);
  draw([{fine:true,type:'blind',lane:1,lateral:road.lanes[1],from:1930,to:1930,side:-1}]);
  const patch=scene.children.find(o=>o.isMesh);
  assert.ok(Math.abs(patch.position.z+forward(1928))<.01);
  assert.ok(Math.abs(patch.position.x-(road.axis-road.lanes[1]))<.01);
  assert.ok(Math.cos(patch.rotation.y-heading(1928,-1))<-.99);
});
