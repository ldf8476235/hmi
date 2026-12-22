
import {center,heading} from '../roadway.js';
import {forward,lengthM,roadSection} from '../section.js';
import {footprint,overlaps,reserveFootprint} from '../vehicle-space.js';
import {route,rampOffset,laneOffset} from './samples.js';
import {perceptionVehicleKind} from './perception-vehicle-kind.js';

export function backgroundKind(track){
  if(track.kind)return track.kind;
  if(track.id==='bg-01')return 'suv';
  if(track.id==='bg-02')return 'sedan';
  let hash=0;
  for(const char of (track.sourceId??track.id))hash=(31*hash+char.charCodeAt(0))>>>0;
  return perceptionVehicleKind(hash);
}

export function roadPose(actor,position=actor.position){
  // Live fixes own the horizontal coordinates. Station only supplies road metadata.
  if(actor.reportedPoint){
    const {x,z}=actor.reportedPoint;
    const side=actor.side??1;
    const yaw=heading(position,side)+(side===-1?Math.PI:0)+(actor.yawDelta??0);
    return {...footprint(x,z,yaw,actor.kind),yaw,offset:x-center(position)};
  }
  if(actor.side===-1){
    const section=roadSection(position,-1);
    const yaw=heading(position,-1)+Math.PI+(actor.yawDelta??0);
    const lateral=Number.isFinite(actor.lateral)?actor.lateral:section.lanes[route.lanes.indexOf(actor.lane)]??section.shoulder;
    const x=section.axis-lateral;
    return {...footprint(x,-forward(position),yaw,actor.kind),yaw,offset:x-center(position)};
  }
  const offset=Number.isFinite(actor.lateral)?9.17+actor.lateral:laneOffset(actor.lane,position);
  const yaw=actor.lane==='ramp'
    ? -Math.atan2(center(position+1)+rampOffset(position+1)-center(position-1)-rampOffset(position-1),
      forward(position+1)-forward(position-1))
    : heading(position)+(actor.yawDelta??0);
  return {...footprint(center(position)+offset,-forward(position),yaw,actor.kind),yaw,offset};
}

export function serviceTraffic(event){
  if(!event||event.clear||!Number.isFinite(event.from))return [];
  const side=event.side??1,at=side===-1?event.to:event.from,outside='l4';
  if(event.type==='maint')return [{id:'@maintenance',kind:'van',lane:outside,position:at,speed:20,service:true}];
  if(event.type==='work')return [{id:'@work',kind:'van',side,lane:route.lanes[event.lane]??outside,position:at+43*side,speed:0,service:true,fixed:true}];
  if(event.type==='accident'&&!event.clean){
    const damaged={id:'@damaged',kind:'sedan',side,lane:route.lanes[event.lane]??outside,lateral:event.lateral,position:event.pointAccident?at:at+8*side,yawDelta:.39,speed:0,service:true,fixed:true};
    return event.rescue?[damaged,{id:'@rescue',kind:'tow',lane:'shoulder',position:at+18,speed:0,service:true,fixed:true}]:[damaged];
  }
  if(event.type==='debris'&&route.lanes[event.lane]){
    return [{id:'@debris',kind:'debris',lane:route.lanes[event.lane],position:at+1.25,speed:0,obstacle:true,fixed:true}];
  }
  return [];
}

function free(placed,actor,position){
  const probe=roadPose(actor,position);
  return !placed.some(other=>overlaps(probe,other));
}

function initialTraffic(actors){
  const placed=[],result=[];
  for(const actor of actors){
    let position=actor.position;
    if(position<-65||position>lengthM+95)continue;
    if(!actor.fixed&&!actor.service){
      const min=actor.id==='@ego'?0:-65;
      const maxShift=actor.id==='@ego'?18:27;
      while(position>min&&actor.position-position<maxShift&&!free(placed,actor,position))position=Math.max(min,position-1);
    }
    if(!reserveFootprint(placed,roadPose(actor,position)))continue;
    result.push({...actor,position,actualSpeed:actor.speed});
  }
  return result;
}

function limitFromLeader(actor,positions,poses){
  if(actor.speed<=0)return 0;
  let vmax=actor.speed;
  const here=poses.get(actor.id);
  for(const leader of positions){
    const ahead=leader.position-actor.position;
    if(leader.id===actor.id||ahead<=0||ahead>60)continue;
    const obstacle=poses.get(leader.id);
    if(!overlaps(roadPose(actor,leader.position),obstacle))continue;
    const metres=ahead-here.length-obstacle.length;
    vmax=Math.min(vmax,Math.max(0,(metres-2.4)*3.6/(actor.id==='@ego'?.95:.58)));
  }
  return vmax;
}

function advance(actor,target,others){
  const old=actor.position;
  if(target<=old)return old;
  const pieces=Math.ceil((target-old)/.57);
  let previous=old;
  for(let i=1;i<=pieces;i++){
    const check=old+(target-old)*i/pieces;
    if(!free(others,actor,check)){
      let lo=previous,hi=check;
      for(let j=0;j<7;j++){
        const middle=(lo+hi)/2;
        if(free(others,actor,middle))lo=middle;else hi=middle;
      }
      return lo;
    }
    previous=check;
  }
  return target;
}

// Reservations are based on rendered vehicle dimensions in the projected road geometry.
// Process the front first. Each mover sees both the current and swept rear positions of earlier movers.
export function simulateTraffic(previous,intents,dt=0){
  const initial=[...intents.filter(a=>a.fixed),...intents.filter(a=>!a.fixed)];
  if(!previous)return initialTraffic(initial);
  const prior=new Map(previous.map(a=>[a.id,a]));
  const fixed=initial.filter(a=>a.fixed);
  const lanes=initial.filter(a=>!a.fixed&&prior.has(a.id)).map(actor=>({
    ...actor,position:prior.get(actor.id).position,actualSpeed:prior.get(actor.id).actualSpeed
  }));
  const occupied=[...fixed,...lanes];
  const poses=new Map(occupied.map(actor=>[actor.id,roadPose(actor)]));
  const oldPoses=new Map(poses);
  for(const actor of [...lanes].sort((a,b)=>b.position-a.position)){
    const old=actor.position, limit=limitFromLeader(actor,occupied,poses);
    const speed=actor.smoothSpeed?Math.max(actor.actualSpeed-15*dt,Math.min(limit,actor.actualSpeed+9*dt)):
      Math.max(0,Math.min(limit,actor.actualSpeed+6.5*dt));
    const others=occupied.filter(other=>other.id!==actor.id&&Math.abs(other.position-old)<32).flatMap(other=>{
      const now=poses.get(other.id),priorPose=oldPoses.get(other.id);
      return priorPose?[now,priorPose]:[now];
    });
    const end=actor.id==='@ego'?Math.min(lengthM,actor.stopAt??lengthM):lengthM+95;
    actor.position=advance(actor,Math.min(end,old+speed/3.6*dt),others);
    poses.set(actor.id,roadPose(actor));
    actor.actualSpeed=dt>0?(actor.position-old)*3.6/dt:actor.actualSpeed;
  }
  const result=[...fixed,...lanes];
  const reserved=result.map(actor=>roadPose(actor));
  for(const actor of initial.filter(a=>!a.fixed&&!prior.has(a.id))){
    if(actor.position<=lengthM+95&&reserveFootprint(reserved,roadPose(actor))){
      result.push({...actor,actualSpeed:actor.speed});
    }
  }
  return result;
}

// Reconcile a new replay phase in place. A new static prop only appears if its footprint is vacant.
export function continueTraffic(previous,intents){
  const prior=new Map(previous.map(actor=>[actor.id,actor]));
  const reserved=[],result=[],safeIntents=[];
  const same=intents.filter(actor=>!actor.fixed&&prior.has(actor.id));
  for(const actor of same){
    const old=prior.get(actor.id);
    const placed={...actor,position:old.position,actualSpeed:old.actualSpeed};
    if(!reserveFootprint(reserved,roadPose(placed)))continue;
    result.push(placed);safeIntents.push(actor);
  }
  for(const actor of intents.filter(actor=>actor.fixed||!prior.has(actor.id))){
    if(!reserveFootprint(reserved,roadPose(actor))){
      if(!actor.fixed)safeIntents.push(actor);
      continue;
    }
    result.push({...actor,actualSpeed:actor.speed});safeIntents.push(actor);
  }
  return {result,safeIntents};
}

export function filterExternalTraffic(ego,actors){
  const placed=[roadPose(ego)];
  return actors.filter(actor=>reserveFootprint(placed,roadPose(actor)));
}


