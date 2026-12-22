import {lengthM} from '../section.js';
import { scenes, route, laneOffset } from './samples.js';

import { availableFeedEvents,resolveFeed } from './feed.js';
import {horizonEvents} from './horizon.js';
import {LIVE_EVENT_PASSED_BUFFER_M} from './live-event-distance.js';
import {demoTelemetry} from './telemetry.js';
import {replayTraffic} from './replay-traffic.js';
import {backgroundKind,roadPose,serviceTraffic,simulateTraffic,continueTraffic,filterExternalTraffic} from './traffic-safety.js';

function egoAt(state,step) {
  return {id:'@ego',kind:'hero',lane:state.lane??step.lane??'l2',reportedPoint:state.reportedPoint,lateral:state.lateral,yawDelta:state.yawDelta,
    position:state.position,side:state.side,speed:Number.isFinite(state.speed)?state.speed:0,smoothSpeed:state.continuous===true};
}
function population(state,step,sample){
  const event=sample?{...sample,...step,lane:sample.lane}:null;
  const traffic=replayTraffic({...state,time:0},step,sample).map(track=>({...track,kind:backgroundKind(track)}));
  return [egoAt(state,step),...serviceTraffic(event),...traffic];
}

export function selectScene(id='cruise', index=0) {
  const scene = scenes[id];
  const step = scene.steps[index];
  return { id, index, position:step.position, speed:step.speed, time:0, playing:false,
    quality:'good', vehicleId:route.vehicle, direction:route.direction, segment:route.id, tracks:null };
}

export function continueScene(state,index){
  const scene=scenes[state.id],before=scene.steps[state.index],step=scene.steps[index];
  state.motion??=simulateTraffic(null,population(state,before,scene.event));
  const previous=state.motion;
  const priorEgo=previous.find(actor=>actor.id==='@ego');
  state.index=index;state.speed=step.speed;state.continuous=true;
  const newLane=step.lane??'l2';
  state.lane=priorEgo?.lane==='ramp'&&newLane!=='ramp'&&Math.abs(roadPose(priorEgo).offset-laneOffset('l4',priorEgo.position))>.35?'ramp':newLane;
  const {result,safeIntents}=continueTraffic(previous,population(state,step,scene.event));
  state.motion=result;state.intents=safeIntents;
}

export function tick(state, seconds, pace=null) {
  if (!state.playing||state.external||seconds<=0||state.quality==='position') return;
  const substeps=Math.ceil(seconds/.06),dt=seconds/substeps;
  const current=scenes[state.id],step=current.steps[state.index];
  const source=state.intents??=population(state,step,current.event);
  const intents=pace?source.map(actor=>actor.id==='@ego'?{
    ...actor,speed:pace.speed,smoothSpeed:true,stopAt:pace.stopAt
  }:actor):source;
  state.motion??=simulateTraffic(null,intents);
  for(let i=0;i<substeps&&state.playing;i++){
    state.motion=simulateTraffic(state.motion,intents,dt);
    const ego=state.motion.find(actor=>actor.id==='@ego');
    if(!ego){state.playing=false;break;}
    state.position=ego.position;
    state.time+=dt;
    if(state.lane==='ramp'&&step.lane!=='ramp'&&Math.abs(roadPose(ego).offset-laneOffset('l4',ego.position))<=.10){
      state.lane='l4';
      const placements=continueTraffic(state.motion,population(state,step,current.event));
      state.motion=placements.result;state.intents=placements.safeIntents;
      break;
    }
    if(state.position>=lengthM){state.playing=false;state.speed=0;}
  }
}

export function relevantEvents(events, vehicle) {
  return events.filter(e => e.direction === vehicle.direction && e.segment === vehicle.segment && !e.clear)
    .filter(e => vehicle.quality === 'position' || e.located===false || (vehicle.position <= e.to+4 && e.from-vehicle.position <= e.range))
    .sort((a,b)=>a.priority-b.priority || a.from-b.from || a.id.localeCompare(b.id));
}

export function snapshot(state) {
  const scene=scenes[state.id], step=scene.steps[state.index];
  const quality=state.quality;
  const precise=quality!=='position', mapped=quality!=='map' && (state.liveEgo||state.direction===route.direction) && state.segment===route.id, laneKnown=precise && mapped && quality!=='lane';
  const ego=egoAt(state,step),lane=ego.lane;
  const sample=scene.event;
  const motion=state.external?null:(state.motion??simulateTraffic(null,population(state,step,sample)));
  const modeled=motion?.filter(actor=>actor.id!=='@ego'&&!actor.service&&!actor.obstacle);
  const first=sample?.type==='blind' ? (modeled??state.tracks)?.find(t=>t.id==='bg-02')?.position??sample.from :
    sample?.type==='maint' ? motion?.find(t=>t.id==='@maintenance')?.position??sample.from : sample?.from;
  const candidates=sample && Number.isFinite(first) ? [{
    ...sample,...step,from:first,to:first+(sample.to-sample.from),id:'demo-'+state.id,
    version:state.index+1,short:step.short??sample.short, lane:sample.lane
  }] : [];
  const active=relevantEvents(candidates,state)[0]??null;
  const policyKnown=!state.liveEvents && quality!=='strategy' && precise && mapped && state.segment===route.id && state.direction===route.direction;
  const controls=!state.feed && active && !active.clear && policyKnown ? step : {};
  const authorized=controls.authorized===state.vehicleId && state.position>=sample?.from && state.position<=sample?.to;
  const lanes=route.lanes.map((id,i)=>({
    id, name:['内侧车道','第二车道','第三车道','外侧车道','硬路肩'][i],
    current:laneKnown && lane===id, limit:!policyKnown ? null : i===4 ? (authorized ? controls.shoulder : null) : (controls.limits??route.limits)[i],
    closed:controls.closed===i, pending:controls.pending?.[i]??null,
    status:!policyKnown?'待确认':controls.closed===i?'封闭':i===4?(authorized?'已开放':'应急专用'):'通行'
  }));
  const distance=active && precise ? Math.max(0,Math.round(active.from-state.position)) : null;
  const signaled=active?.shoulder && !authorized ? {...active,title:'前方道路拥堵',hint:'请保持主线行驶'} : active;
  const event=signaled ? {...signaled,closed:policyKnown ? controls.closed : undefined,
    shoulderOpen:!!authorized, fine:mapped && precise, distance,
    tone:controls.closed!=null || active.priority===0?'danger':authorized?'open':active.type==='water'?'water':'warning'} : null;
  const available=availableFeedEvents(state);
  const side=state.side??1, ahead=d=>side*(d-state.position);
  const events=state.liveEvents?.filter(e=>!e.workZone||!e.located||!precise||
      Math.max(ahead(e.from),ahead(e.to))>=-LIVE_EVENT_PASSED_BUFFER_M)
    .map(e=>{
      const near=e.located?Math.min(ahead(e.from),ahead(e.to)):null;
      const far=e.located?Math.max(ahead(e.from),ahead(e.to)):null;
      return {...e,lane:e.blind?route.lanes.indexOf(e.laneId):e.lane,
        fine:(e.workZone||e.blind||e.pointAccident||e.type==='debris'||e.type==='merge'||e.type==='water'||e.type==='slope')&&
          precise&&mapped&&e.located&&near<320&&far>=-LIVE_EVENT_PASSED_BUFFER_M,
        distance:precise&&e.located&&far>=-LIVE_EVENT_PASSED_BUFFER_M?Math.max(0,Math.round(near)):null};
    })
    ??(state.feed?resolveFeed(state,lanes,relevantEvents,precise,mapped,available):(event?[event]:[]));
  const visibleSupport=state.liveEvents
    ? [events.filter(e=>e.fine&&e.pointAccident).sort((a,b)=>a.distance-b.distance)[0],
       events.find(e=>e.fine&&e.workZone)].filter(Boolean).flatMap(serviceTraffic)
    : events[0]?.fine?(motion??serviceTraffic(events[0])).filter(actor=>actor.service):[];
  const actualEgo=motion?.find(actor=>actor.id==='@ego');
  const shownPosition=actualEgo?.position??state.position;
  const blindEvent=events.find(e=>e.blind&&e.located);
  const slowTarget=events.find(e=>e.slow&&e.located&&e.targetId&&e.targetId!==blindEvent?.targetId)?.targetId;
  const visible=state.external
    ? filterExternalTraffic(ego,[...visibleSupport,...(state.tracks??[]).filter(track=>track.visible!==false)
        .map(track=>({...track,kind:track.id===slowTarget?'van':backgroundKind(track)}))])
    : [...visibleSupport,...modeled];
  const leader=laneKnown?visible.reduce((closest,actor)=>{
    const distance=side*(actor.position-shownPosition);
    if((actor.side??1)!==side||actor.lane!==lane||distance<=0||distance>160)return closest;
    return !closest||distance<side*(closest.position-shownPosition)?actor:closest;
  },null):null;
  const speed=quality==='speed'?null:state.liveEvents?state.speed:(state.position>=lengthM?0:actualEgo?.actualSpeed??state.speed);
  const telemetry=state.telemetry??(state.external?{}:demoTelemetry(state.id,state.index));
  const constrained=state.motion&&Number.isFinite(speed)&&speed<state.speed-1;
  const egoPose=roadPose(ego,shownPosition);
  return { ...state, position:shownPosition,egoYaw:egoPose.yaw,
    telemetry:constrained?{...telemetry,throttlePct:0,brakeOn:true}:telemetry,
    speed,assist:state.assist??step.assist??'NOA',
    mapReady:mapped,precise,laneKnown,offset:egoPose.offset,lane,lanes,event:events[0]??null,events,
    leader,slowTarget,blindEvent,horizon:horizonEvents(state,available),
    tracks:visible.filter(actor=>!actor.service),support:visible.filter(actor=>actor.service),
    ramp:!!scene.ramp,stepLabel:step.label,sceneName:scene.name };
}

