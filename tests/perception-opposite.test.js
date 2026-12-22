import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

globalThis.location={search:'?direction='+(process.env.HMI_TEST_DIRECTION??'east')};
const hook=registerHooks({load(url,context,next){
  if(url.endsWith('.json')&&url.includes('/src/data/'))context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {section,direction,installSurveyProfile,northAngle,forward,roadSection}=await import('../src/section.js');
const {loadRenderedRoad}=await import('../src/rendered-road.js');
const {liveData}=await import('../src/hmi/live-data.js');
const {roadPose}=await import('../src/hmi/traffic-safety.js');
const {heading}=await import('../src/roadway.js');
const {selectScene,snapshot}=await import('../src/hmi/model.js');
hook.deregister();
installSurveyProfile(loadRenderedRoad());
const [lon,lat]=section.lineWGS84[0],r=northAngle;
function position(d,x){
  const along=forward(d);
  return {longitude:lon+(Math.cos(r)*x+Math.sin(r)*along)/(111320*Math.cos(section.lineWGS84[section.firstCore][1]*Math.PI/180)),
    latitude:lat+(Math.cos(r)*along-Math.sin(r)*x)/111100};
}
function point(d,side,x){
  const s=roadSection(d,side),bearing=(r-heading(d,side)+(side===-1?Math.PI:0))*180/Math.PI;
  return {...position(d,s.axis+side*(x??s.lanes[1])),heading:(bearing+360)%360};
}
const fresh=()=>{
  const state={...selectScene(),vehicleId:'ego',quality:'position',external:true,liveEvents:[],tracks:[]};
  const feed=liveData(state,1,false);
  assert.equal(feed.ego({...point(2000,1),speed:0},0),'已定位');
  const push=(now,targets)=>feed.perception({timestamp:100000+now,targets},now);
  return {state,feed,push};
};
const car=(vehicleId,p,speed=72)=>({...p,vehicleId,targetType:2,speed});
test(direction+': displays both directions on their own pavement, without designating oncoming cars as the leader',()=>{
  const {state,push}=fresh();
  const d=2040,far=point(d,-1),near=point(d+10,1);
  const nearTrack=car('near',near),farTrack=car('far',far);
  const wrongWay=car('wrong',{...far,heading:(far.heading+180)%360});
  const passingGpsWithoutHeading=car('stopped',{...point(d+30,-1),heading:undefined},0);
  assert.equal(push(0,[nearTrack,farTrack,wrongWay,passingGpsWithoutHeading]),'3 辆');
  const actor=state.tracks.find(t=>t.vehicleId==='far');
  assert.equal(actor.side,-1);
  assert.ok(Math.abs(actor.position-d)<.05);
  const pose=roadPose({...actor,kind:'sedan'});
  const road=roadSection(d,-1);
  assert.ok(Math.abs(pose.x-(road.axis-road.lanes[1]))<.05);
  assert.ok(Math.cos(pose.yaw-heading(d,1))<-.99);
  state.quality='good';
  assert.equal(snapshot(state).leader?.vehicleId,'near');
});
test(direction+': oncoming cars hold the latest fix until expiry',()=>{
  const {state,feed,push}=fresh();
  push(0,[car('far',point(2040,-1))]);
  push(100,[car('far',point(2038,-1))]);
  feed.step(230);
  assert.ok(Math.abs(state.tracks[0].position-2038)<.05);
  feed.step(610);
  assert.ok(Math.abs(state.tracks[0].position-2038)<.13);
  feed.step(900);
  assert.equal(state.tracks.length,0);
});
test(direction+': opposite coordinates outside the road and outside the existing range are not snapped in',()=>{
  const {push}=fresh();
  const d=2040,road=roadSection(d,-1);
  assert.equal(push(0,[car('beyond-edge',point(d,-1,road.outside+2)),
    car('out-of-range',point(2230,-1))]),'0 辆');
});

test(direction+': transverse perception fixes hide the track immediately without hiding aligned traffic',()=>{
  const {state,feed,push}=fresh();
  const near=point(2040,1),far=point(2050,-1);
  const atAngle=(p,delta)=>({...p,heading:(p.heading+delta+360)%360});
  const parked=car('parked',atAngle(point(2060,1),90),0);
  assert.equal(push(0,[car('near',near),car('opposite',far),parked]),'3 辆');
  assert.equal(push(100,[car('near',atAngle(near,75)),car('opposite',atAngle(far,-105))]),'1 辆');
  assert.deepEqual(feed.displayState(100).tracks.map(t=>t.vehicleId),['parked']);
  // Delayed aligned packets and a missing heading must not undo the rejection.
  assert.equal(push(200,[{...car('near',near),gpsTime:100050},
    car('opposite',{...far,heading:undefined})]),'1 辆');
  assert.equal(push(300,[car('near',atAngle(near,25)),car('opposite',far)]),'3 辆');
  assert.equal(state.tracks.find(t=>t.vehicleId==='opposite').side,-1);
});
