import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const direction=process.env.HMI_TEST_DIRECTION??'east';
globalThis.location={search:'?direction='+direction};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {section,forward,roadSection,northAngle,worldPoint}=await import('../src/section.js');
const {offRoadEgo}=await import('../src/hmi/off-road-ego.js');
const {liveData}=await import('../src/hmi/live-data.js');
const {selectScene,snapshot}=await import('../src/hmi/model.js');
const {roadPose}=await import('../src/hmi/traffic-safety.js');
const {toWgs84}=await import('../src/hmi/live-route.js');
hook.deregister();

const [lon,lat]=section.lineWGS84[section.lineWGS84.length>>1];
const near={longitude:lon,latitude:lat,heading:90,speed:0};
const beside={...near,latitude:lat-.003,heading:125,speed:22};
const within=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
function fixture(coordinate=false){
  const state={...selectScene(),external:true,quality:'position',liveEvents:[],tracks:[]};
  return {state,feed:liveData(state,1,coordinate)};
}

test('Gu’an South: crossing fixes cannot rotate the camera or replace the ramp anchor',()=>{
  const {state,feed}=fixture(true);
  const send=(time,longitude,latitude,speed,heading)=>
    feed.ego({timestamp:10000+time,longitude,latitude,speed,heading},time);
  assert.equal(send(0,116.2402365,39.1735431,11.6,30),'已定位');
  const anchor=state.reportedPoint;
  const yaw=snapshot(state).egoYaw;
  // On both sides of perpendicular, the old match alternated between a
  // lane and an off-road placeholder as the heading passed 90 degrees.
  send(400,116.2402488,39.1735702,11.5,6);
  send(4600,116.2400867,39.1738535,18.7,334);
  send(5400,116.2400482,39.1739137,19.4,333);
  assert.equal(state.egoCrossing,true);
  assert.deepEqual(feed.displayState(5400).reportedPoint,anchor);
  within(snapshot(state).egoYaw,yaw);
  send(17100,116.2397093,39.1743674,26.4,244);
  send(17200,116.2396936,39.1743613,27.1,244);
  assert.equal(state.egoCrossing,true);
  assert.equal(send(17300,116.2396776,39.1743551,27.6,244),'已定位');
  assert.equal(state.egoCrossing,false);
  assert.equal(state.lane,'ramp');
  assert.equal(state.direction,'west');
  assert.deepEqual(feed.displayState(17300).reportedPoint,state.reportedPoint);
});

function assertSnapped(frame){
  const side=frame.side??1, road=roadSection(frame.position,side);
  const pose=roadPose({...frame,kind:'hero'});
  assert.equal(frame.reportedPoint,null);
  assert.equal(frame.precise,false);
  assert.equal(frame.laneKnown,false);
  assert.equal(frame.yawDelta,0);
  within(pose.x,road.axis+side*frame.lateral);
  within(pose.z,-forward(frame.position));
  assert.ok(frame.lateral>road.inside&&frame.lateral<road.outside);
}

test('first off-route packet is snapped onto the highway without confirming a lane',()=>{
  const {feed}=fixture();
  assert.equal(feed.ego({...beside,timestamp:50},10),'未匹配当前路段');
  const frame=snapshot(feed.displayState(10));
  assert.equal(frame.position,frame.offRoad.station);
  const [rawX,rawZ]=worldPoint([beside.longitude,beside.latitude]);
  const pose=roadPose({...frame,kind:'hero'});
  assert.ok(Math.hypot(pose.x-rawX,pose.z-rawZ)>50);
  assertSnapped(frame);
});

test('off-route points freeze the last valid road fix and orientation, including across reconnect',()=>{
  const {state,feed}=fixture(false);
  assert.equal(feed.ego({...near,timestamp:100},0),'已定位');
  const valid=snapshot(feed.displayState(0));
  const pose=frame=>roadPose({...frame,kind:'hero'});
  const fixed=pose(valid);
  function assertHeld(now){
    const frame=snapshot(feed.displayState(now));
    assert.equal(frame.position,valid.position);
    assert.deepEqual(pose(frame),fixed);
    assert.equal(frame.offRoad.station,valid.position);
    assert.equal(frame.precise,false);
    assert.equal(frame.laneKnown,false);
  }
  assert.equal(feed.ego({...beside,timestamp:200},100),'未匹配当前路段');
  assertHeld(100);
  const second={...beside,longitude:beside.longitude+.0002,heading:undefined};
  assert.equal(feed.ego({...second,timestamp:300},200),'未匹配当前路段');
  assertHeld(200);
  assert.equal(feed.ego({...beside,timestamp:220},220),undefined);
  assertHeld(220);
  feed.reset('ego');
  assert.equal(state.offRoad,null);
  assert.equal(state.reportedPoint,null);
  assert.equal(feed.ego({...second,timestamp:350},250),'未匹配当前路段');
  assertHeld(250);
  const mid=section.lineWGS84.length>>1;
  const [longitude,latitude]=section.lineWGS84[mid+1];
  assert.equal(feed.ego({...near,longitude,latitude,timestamp:400},300),'已定位');
  assert.equal(state.offRoad,null);
  const recovered=snapshot(feed.displayState(300));
  assert.notEqual(recovered.position,valid.position);
  assert.equal(feed.ego({...beside,timestamp:500},400),'未匹配当前路段');
  assert.deepEqual(pose(snapshot(feed.displayState(600))),pose(recovered));
});

test('without any on-road fix the first on-road placeholder does not move',()=>{
  const {feed}=fixture();
  feed.ego({...beside,timestamp:100},0);
  const first=snapshot(feed.displayState(0));
  feed.ego({...beside,longitude:beside.longitude+.001,timestamp:200},100);
  const next=snapshot(feed.displayState(500));
  assert.equal(next.position,first.position);
  assert.equal(next.lateral,first.lateral);
  assert.equal(next.egoYaw,first.egoYaw);
  assertSnapped(next);
});

test('a stopped fix beyond the paved edge cannot establish a new course',()=>{
  const coords={...near};
  // Walk laterally in world space without moving along the roadway.
  coords.longitude+=12*Math.cos(northAngle)/(111320*Math.cos(section.lineWGS84[0][1]*Math.PI/180));
  coords.latitude-=12*Math.sin(northAngle)/111100;
  const {feed}=fixture();
  assert.equal(feed.ego({...coords,timestamp:100},0),'未匹配当前路段');
  assertSnapped(snapshot(feed.displayState(0)));
});

test('Gu’an South westbound: aligned fixes keep advancing across the service-road edge',()=>{
  const {state,feed}=fixture(true);
  // Recorded fixes, including the two packets immediately after the old freeze.
  const fixes=[
    [0,116.2384824,39.1738495,41.98,238.26],
    [108,116.2384596,39.1738381,42.12,238.18],
    [763,116.2383216,39.1737697,42.41,237.72],
    [1419,116.2381804,39.1736998,42.70,237.79],
    [2072,116.2380404,39.1736303,43.13,238.03],
    [3372,116.2377481,39.1734902,45.50,239.44],
    [3480,116.2377229,39.1734785,45.68,239.56]
  ];
  for(const [time,longitude,latitude,speed,heading] of fixes){
    assert.equal(feed.ego({longitude,latitude,speed,heading,timestamp:time},time),'已定位');
    assert.equal(state.direction,'west');
    assert.equal(state.egoCrossing,false);
    assert.equal(state.offRoad,null);
    const [x,z]=worldPoint(toWgs84(longitude,latitude));
    within(state.reportedPoint.x,x);
    within(state.reportedPoint.z,z);
    assert.ok(Number.isFinite(state.reportedPoint.y));
  }
});

test('a fix outside scene coverage leaves the car on the last road station',()=>{
  const {state,feed}=fixture();
  feed.ego({...beside,timestamp:100},0);
  const station=state.position;
  assert.equal(feed.ego({...beside,longitude:117,timestamp:200},100),'未匹配当前路段');
  const frame=snapshot(feed.displayState(100));
  assert.equal(frame.position,station);
  assert.equal(frame.offRoad.covered,false);
  assertSnapped(frame);
});

test('known GCJ-02 projects to the same off-road point as WGS84',()=>{
  const point={...beside};
  for(let i=0;i<4;i++){
    const [lng,ltd]=toWgs84(point.longitude,point.latitude);
    point.longitude+=beside.longitude-lng;point.latitude+=beside.latitude-ltd;
  }
  const fix=offRoadEgo(point,true), raw=offRoadEgo(beside,false);
  within(fix.station,raw.station,.05);
  assert.equal(fix.covered,true);
});
test('points outside model coverage and invalid coordinates are distinct',()=>{
  assert.deepEqual(offRoadEgo({...beside,longitude:117},false),{covered:false});
  assert.equal(offRoadEgo({longitude:0,latitude:0},false),null);
  assert.equal(offRoadEgo({longitude:181,latitude:39},false),null);
});

test('Gu’an South: perception follows the ramp tangent rather than the highway heading',()=>{
  const {state,feed}=fixture(true);
  const sample={longitude:116.2396776,latitude:39.1743551,heading:244,speed:27.6};
  assert.equal(feed.ego({...sample,timestamp:10000},0),'已定位');
  const target={...sample,targetType:2,vehicleId:'ramp-car'};
  assert.equal(feed.perception({timestamp:10000,targets:[target]},0),'1 辆');
  assert.equal(state.tracks[0].lane,'ramp');
});
