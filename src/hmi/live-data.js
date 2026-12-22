import {direction,stations,worldPoint,roadSection,lengthM,forward,northAngle} from '../section.js';
import {heading as roadHeading} from '../roadway.js';
import {mappedMergeStation,roadHeight,nearestRoadHeight} from '../corridor-network.js';
import {crossingGuard} from './crossing-guard.js';
import {rampAt} from '../junctions.js';
import {bayLocation} from '../road-bays.js';
import {route} from './samples.js';
import {readTelemetry} from './telemetry.js';
import {observationExpired,vehicleMotion} from './perception-motion.js';

import {toWgs84} from './live-route.js';
import {egoTolerance,nearbyMainlineStation,offRoadEgo,validEgoCoordinates} from './off-road-ego.js';
import {FCW_TYPE,FCW_TEXT} from './fcw.js';
import {LIVE_EVENT_PASSED_BUFFER_M} from './live-event-distance.js';

export const LIVE_ALERT_IDLE_MS=3000;
const LIVE_EVENT_CODES=new Set(['100','401','407','451','501','5506',FCW_TYPE,'6520']);
// Compare against the matched carriageway or ramp, not the ego's heading.
const PERCEPTION_MIN_ALIGNMENT=Math.cos(55*Math.PI/180);

function project(longitude,latitude,heading,roadside=false){
  const [x,z]=worldPoint([longitude,latitude]);
  let best=Infinity,match=null;
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1],b=stations[i];
    const dx=b.x-a.x,dy=b.along-a.along,len2=dx*dx+dy*dy;
    if(!len2)continue;
    const u=x-a.x,v=-z-a.along;
    const t=Math.max(0,Math.min(1,(u*dx+v*dy)/len2));
    const d2=(u-t*dx)**2+(v-t*dy)**2;
    if(d2>=best)continue;
    best=d2;
    const bearing=Math.atan2(b.east-a.east,b.north-a.north)*180/Math.PI;
    match={position:a.metre+t*(b.metre-a.metre),offset:(u*dy-v*dx)/Math.sqrt(len2),bearing};
  }
  if(!match)return null;
  const bay=bayLocation(x,z);
  if(bay?.side===1)match.position=bay.position;
  // Rockfall can be across the median. Keep its actual offset on either roadway.
  if(roadside){
    const near=roadSection(match.position,1),far=roadSection(match.position,-1);
    const across=x;
    if(best-match.offset**2>15**2||Math.min(Math.abs(x-near.axis),Math.abs(across-far.axis))>15)return null;
  }else if(best>15**2&&bay?.side!==1)return null;
  if(Number.isFinite(heading)&&heading>=0&&heading<360&&
    Math.cos((heading-match.bearing)*Math.PI/180)<0)return null;
  const section=roadSection(match.position,1);
  const lanes=[...section.lanes,section.shoulder];
  const lateral=x-section.axis;
  const nearest=lanes.reduce((k,l,i)=>Math.abs(l-lateral)<Math.abs(lanes[k]-lateral)?i:k,0);
  const bearingRad=northAngle-roadHeading(match.position);
  const angle=Number.isFinite(heading)&&heading>=0&&heading<360?heading*Math.PI/180-bearingRad:0;
  return {reportedPoint:{x,z},position:match.position,lane:route.lanes[nearest],lateral,
    yawDelta:-Math.atan2(Math.sin(angle),Math.cos(angle))};
}

// Use the opposite carriageway's rendered cross-section at the target's
// longitudinal coordinate. A reversed compass heading alone is not a lane match.
function projectPerception(longitude,latitude,heading,speed,margin=0){
  const [x,z]=worldPoint([longitude,latitude]),along=-z;
  if(along>=forward(0)&&along<=forward(lengthM)){
    let lo=0,hi=lengthM;
    while(hi-lo>.05){
      const mid=(lo+hi)/2;
      if(forward(mid)<along)lo=mid;else hi=mid;
    }
    const position=(lo+hi)/2;
    const far=roadSection(position,-1),lateral=far.axis-x;
    const near=roadSection(position,1);
    if(lateral>=far.inside-margin&&lateral<=far.outside+margin&&Math.abs(lateral)<Math.abs(x-near.axis)){
      const hasHeading=Number.isFinite(heading)&&heading>=0&&heading<360&&speed!==0;
      const angle=hasHeading?heading*Math.PI/180-(northAngle-roadHeading(position,-1)+Math.PI):0;
      if(Math.cos(angle)<0)return null;
      const lanes=[...far.lanes,far.shoulder];
      const lane=lanes.reduce((k,l,i)=>Math.abs(l-lateral)<Math.abs(lanes[k]-lateral)?i:k,0);
      return {reportedPoint:{x,z},position,side:-1,lane:route.lanes[lane],lateral,
        yawDelta:-Math.atan2(Math.sin(angle),Math.cos(angle))};
    }
  }
  return project(longitude,latitude,heading);
}

// A crossing in plan view is not an at-grade junction. Prefer the surface
// whose tangent agrees with the fix; a stopped car retains its previous deck.
function withRamp(coords,heading,main,previous,tolerance=null){
  const [x,z]=worldPoint(coords);
  const last=previous?.reportedPoint;
  const ramp=rampAt(x,z,heading,last?.y,main?null:tolerance);
  if(!ramp)return main;
  const hasBearing=Number.isFinite(heading)&&heading>=0&&heading<360;
  if(main){
    if(hasBearing&&Math.cos(main.yawDelta)>=ramp.alignment-.04)return main;
    if(!hasBearing&&!Number.isFinite(last?.y))return main;
  }
  const {position,side,yaw,rampY,rampPitch}=ramp;
  const angle=yaw-roadHeading(position,side)-(side===-1?Math.PI:0);
  return {position,side,lane:'ramp',rampAlignment:ramp.alignment,reportedPoint:{x,z,y:rampY,pitch:rampPitch},
    lateral:side*(x-roadSection(position,side).axis),yawDelta:Math.atan2(Math.sin(angle),Math.cos(angle))};
}

function nearbyMainlinePose(coords,heading,side){
  if(!Number.isFinite(heading))return null;
  const [x,z]=worldPoint(coords);
  const position=nearbyMainlineStation(x,z,side);
  if(position===null)return null;
  const angle=northAngle-heading*Math.PI/180-roadHeading(position,side)-(side===-1?Math.PI:0);
  if(Math.cos(angle)<egoTolerance.minAlignment)return null;
  const section=roadSection(position,side),lateral=side*(x-section.axis);
  const lanes=[...section.lanes,section.shoulder];
  const nearest=lanes.reduce((k,l,i)=>Math.abs(l-lateral)<Math.abs(lanes[k]-lateral)?i:k,0);
  return {position,side,reportedPoint:{x,z},lateral,lane:route.lanes[nearest],
    yawDelta:Math.atan2(Math.sin(angle),Math.cos(angle))};
}

function sampleRamp(x,z,yaw,previousHeight){
  const heading=((northAngle-yaw)*180/Math.PI%360+360)%360;
  return rampAt(x,z,heading,previousHeight);
}

export function liveData(state,speedFactor,initialGcj=true){
  // Keep the same coordinate system for all targets. Never snap individual
  // out-of-range targets to another location by trying both systems.
  const gcj=initialGcj!==false;
  let egoSide=1;
  const sideOf=fix=>fix===direction?1:-1;
  const ahead=point=>egoSide*(point-state.position);
  const isAhead=event=>Math.max(ahead(event.from),ahead(event.to))>=-LIVE_EVENT_PASSED_BUFFER_M;
  function locate({longitude,latitude,heading},isEgo=false,roadside=false,side=egoSide){
    if(!validEgoCoordinates(longitude,latitude))return null;
    const coords=gcj?toWgs84(longitude,latitude):[longitude,latitude];
    if(side===1){
      if(isEgo && projectPerception(...coords,undefined,0)?.side===-1)return null;
      const pose=project(...coords,heading,roadside);
      if(pose&&isEgo){
        const road=roadSection(pose.position,1);
        if(pose.lateral<road.inside||pose.lateral>road.outside)return null;
      }
      return pose;
    }
    const pose=projectPerception(...coords,heading,undefined,roadside&&!isEgo?5:0);
    return pose?.side===-1?pose:null;
  }
  const alerts=new Map(),fcwTimestamps=new Map();
  const egoMotion=vehicleMotion(roadHeading,sampleRamp,roadHeight);
  const crossing=crossingGuard();
  const trackMotion=new WeakMap();
  let lastEgoAt=-Infinity,lastRoadPose=null,initialRoadPlaceholder=null,courseAnchor=null;
  const speed=value=>Number.isFinite(value)&&value>=0&&value*speedFactor<=300?value*speedFactor:null;
  function ego(data,now,routeFix,considerOpposite){
    const at=Number.isFinite(data.timestamp)?data.timestamp:now;
    if(at<=lastEgoAt)return;
    const validFix=validEgoCoordinates(data.longitude,data.latitude);
    const movingSpeed=speed(data.speed);
    const hasBearing=Number.isFinite(data.heading)&&data.heading>=0&&data.heading<360&&
      (movingSpeed===null||movingSpeed>=3);
    const coords=validFix?(gcj?toWgs84(data.longitude,data.latitude):[data.longitude,data.latitude]):null;
    let bearing=hasBearing?data.heading:undefined;
    if(coords){
      const [x,z]=worldPoint(coords);
      // Only infer a missing course from genuine travel, not parked GPS jitter.
      let inferred;
      if(courseAnchor&&at-courseAnchor.at<=1500){
        const dx=x-courseAnchor.x,dz=z-courseAnchor.z;
        const travel=Math.hypot(dx,dz);
        if(travel>=1.5){
          if(!hasBearing&&movingSpeed>=3&&travel<=(at-courseAnchor.at)*.09+2){
            inferred=((northAngle-Math.atan2(-dx,-dz))*180/Math.PI%360+360)%360;
          }
          courseAnchor=null;
        }
      }else courseAnchor=null;
      courseAnchor??={x,z,at,inferred};
      if(!hasBearing&&movingSpeed>=3&&at-courseAnchor.at<=500)bearing=courseAnchor.inferred;
      if(hasBearing||movingSpeed<3)courseAnchor.inferred=undefined;
    }
    const sample={...data,heading:bearing};
    let nextSide=routeFix?sideOf(routeFix.direction):egoSide;
    let pose=locate(sample,true,false,nextSide);
    let nextDirection=routeFix?.direction??state.direction??direction;
    if(coords){
      // Only the live ego can continue along a nearby edge. Keep the raw
      // fix in the normal interpolation queue instead of freezing the camera.
      pose=withRamp(coords,bearing,pose,lastRoadPose,egoTolerance)
        ??nearbyMainlinePose(coords,bearing,nextSide);
      if(pose?.lane==='ramp'){
        nextSide=pose.side;
        nextDirection=nextSide===1?direction:(direction==='east'?'west':'east');
      }
    }
    if(!pose){
      const confirmed=considerOpposite?.();
      if(confirmed){
        nextSide=sideOf(confirmed);
        pose=locate(sample,true,false,nextSide)
          ??(coords&&nearbyMainlinePose(coords,bearing,nextSide));
        if(pose)nextDirection=confirmed;
      }
    }
    let alignment=null;
    if(coords&&Number.isFinite(bearing)){
      if(pose){
        // On a curved or crossing ramp the reference is its own tangent.
        alignment=pose.lane==='ramp'?pose.rampAlignment:Math.cos(pose.yawDelta);
      }else{
        // The ordinary projection already rejects bearings just over 90°.
        // Treat either side of perpendicular consistently near the highway.
        const near=nearestRoadHeight(worldPoint(coords));
        if(near.gap<60){
          alignment=Math.cos(northAngle-bearing*Math.PI/180-roadHeading(near.station,nextSide));
        }
      }
    }
    state.egoCrossing=crossing.observe({pose,side:nextSide,alignment,at,now});
    if(state.egoCrossing)pose=null;
    const brake=data.brkSwFlg;
    state.speed=movingSpeed;
    state.telemetry=readTelemetry({
      throttlePct:Number.isFinite(data.apsPer)&&data.apsPer>=0&&data.apsPer<=100?data.apsPer:null,
      brakeOn:brake===1?true:brake===0?false:null
    });
    if(!pose){
      const held=lastRoadPose??initialRoadPlaceholder;
      const offRoad=offRoadEgo(data,gcj,!held);
      state.quality='position';
      lastEgoAt=at;
      if(offRoad){
        if(!held){
          const position=offRoad.station??Math.max(0,Math.min(lengthM,state.position));
          const lane=route.lanes.slice(0,4).includes(state.lane)?state.lane:'l2';
          const lateral=roadSection(position,egoSide).lanes[route.lanes.indexOf(lane)];
          initialRoadPlaceholder={position,lane,lateral,side:egoSide,reportedPoint:null,yawDelta:0};
        }
        // Freeze the last accepted on-road pose, never advance it with off-road GPS.
        const anchor=held??initialRoadPlaceholder;
        state.offRoad={...offRoad,station:anchor.position};
        Object.assign(state,anchor);
        egoMotion.reset();
      }
      return '未匹配当前路段';
    }
    const changed=nextSide!==egoSide;
    egoSide=nextSide;
    lastEgoAt=at;
    state.offRoad=null;
    if(pose.lane!=='ramp'&&state.lane!=='ramp'&&!Number.isFinite(sample.heading)&&!changed&&Number.isFinite(state.yawDelta))pose.yawDelta=state.yawDelta;
    Object.assign(state,pose,{side:egoSide,direction:nextDirection,liveEgo:true});
    lastRoadPose={...pose,side:egoSide};
    egoMotion.push(lastRoadPose,at,now);
    state.quality='lane'; // Lane identity is still an estimate.
    for(const entry of alerts.values()){
      if(changed){
        Object.assign(entry,{located:false,from:null,to:null,targetId:undefined,lane:undefined,laneId:undefined,lateral:undefined});
        if(entry.merge)positionMerge(entry);
        else if(entry.rawPoints)positionEvent(entry,entry.rawPoints);
        if(entry.slow||entry.blind)associate(entry);
      }else{
        if(entry.pendingPoints)positionEvent(entry,entry.pendingPoints);
        if(entry.pendingMerge)positionMerge(entry);
      }
    }
    return '已定位';
  }
  const perceptionTracks=new Map();
  const trafficOrigin=()=>state.offRoad?.station??state.position;
  function publishTracks(){
    const origin=trafficOrigin();
    state.tracks=[...perceptionTracks.values()]
      .filter(t=>!t.headingRejected&&Math.abs(t.position-origin)<=210)
      .sort((a,b)=>Math.abs(a.position-origin)-Math.abs(b.position-origin)).slice(0,32);
  }
  function expireTracks(now){
    let expired=false;
    for(const [key,track] of perceptionTracks){
      if(!observationExpired(track,now))continue;
      perceptionTracks.delete(key);expired=true;
    }
    if(expired)publishTracks();
  }
  function perception(data,now){
    expireTracks(now);
    if(state.quality!=='position'||state.offRoad?.covered){
      for(const target of data.targets){
        if(!target||target.vehicleId===state.vehicleId||target.uuid===state.vehicleId)continue;
        const sourceId=target.uuid||target.vehicleId;
        if(typeof sourceId!=='string'||!sourceId||target.targetType!==2)continue;
        const key=JSON.stringify([target.devId??'',target.vehicleId||sourceId]);
        const at=[target.gpsTime,target.time].find(value=>
          Number.isFinite(value)&&value>0&&Math.abs(value-data.timestamp)<=30000)??data.timestamp;
        const previous=perceptionTracks.get(key);
        if(previous&&at<=previous.at)continue;
        if(!Number.isFinite(target.longitude)||!Number.isFinite(target.latitude))continue;
        const coords=gcj?toWgs84(target.longitude,target.latitude):[target.longitude,target.latitude];
        const heading=Number.isFinite(target.heading)&&target.heading>=0&&target.heading<360&&target.speed!==0
          ?target.heading:undefined;
        const pose=withRamp(coords,heading,projectPerception(...coords,heading,target.speed),previous);
        // The projection can reject reverse bearings before producing a pose.
        // Check for a nearby road without the heading only to reject the fix,
        // never to turn a rejected bearing into a rendered pose.
        const alignment=pose?.lane==='ramp'?pose.rampAlignment:pose&&Math.cos(pose.yawDelta);
        const rejected=heading!==undefined&&(pose?alignment<PERCEPTION_MIN_ALIGNMENT:
          withRamp(coords,undefined,projectPerception(...coords,undefined,0),previous));
        if(rejected||(previous?.headingRejected&&heading===undefined)){
          // Hide immediately, but keep the timestamp so a late packet cannot
          // bring back the old pose. A valid fix starts a fresh motion queue.
          perceptionTracks.set(key,{...previous,at,seenAt:now,headingRejected:true});
          continue;
        }
        if(!pose||Math.abs(pose.position-trafficOrigin())>210)continue;
        if((state.lane==='ramp'||pose.lane==='ramp')&&state.reportedPoint&&
          Math.hypot(pose.reportedPoint.x-state.reportedPoint.x,pose.reportedPoint.z-state.reportedPoint.z)>210)continue;
        const track={seenAt:now,id:key,sourceId,vehicleId:target.vehicleId,
          ...pose,at,speed:speed(target.speed),longitude:target.longitude,latitude:target.latitude,timestamp:data.timestamp};
        const motion=trackMotion.get(previous)??vehicleMotion(roadHeading,sampleRamp,roadHeight);
        motion.push(pose,at,now);
        trackMotion.set(track,motion);
        perceptionTracks.set(key,track);
      }
    }
    publishTracks();
    for(const entry of alerts.values())if(entry.slow||entry.blind)associate(entry);
    return state.tracks.length+' 辆';
  }
  function associate(entry){
    let track=state.tracks.find(t=>(t.side??1)===egoSide&&(t.id===entry.targetId||
      (entry.vehicleRef&&(t.id===entry.vehicleRef||t.sourceId===entry.vehicleRef||t.vehicleId===entry.vehicleRef))));
    if(!track&&entry.point){
      const [lon,lat]=entry.point;
      const candidates=state.tracks.filter(t=>(t.side??1)===egoSide&&Math.abs(t.timestamp-entry.timestamp)<=500)
        .map(t=>({t,d:Math.hypot((t.longitude-lon)*86200,(t.latitude-lat)*111100)}))
        .sort((a,b)=>a.d-b.d);
      const [first,second]=candidates;
      if(first?.d<=4&&(!second||second.d-first.d>1))track=first.t;
    }
    if(!track)return;
    entry.targetId=track.id;
    entry.side=egoSide;
    entry.lateral=track.lateral;
    entry.located=true;
    entry.laneId=track.lane;
    entry.from=entry.to=track.position;
  }
  function positionEvent(entry,raw){
    delete entry.pendingPoints;
    const points=[];
    for(const point of raw){
      if(typeof point!=='string')continue;
      const [longitude,latitude]=point.split(',').map(Number);
      if(entry.slow||entry.blind)entry.point=[longitude,latitude];
      const coords=gcj?toWgs84(longitude,latitude):[longitude,latitude];
      const pointSide=projectPerception(...coords,undefined,0,3)?.side??1;
      if(pointSide!==egoSide&&entry.type!=='slope')continue;
      const pose=locate({longitude,latitude},false,entry.type==='slope');
      if(!pose)continue;
      entry.side=egoSide;
      if(entry.type==='water'){
        const leading=egoSide===1?entry.from:entry.to;
        if(!entry.located||egoSide*(pose.position-leading)<0){
          Object.assign(entry,{located:true,lane:route.lanes.indexOf(pose.lane),lateral:pose.lateral});
        }
        entry.from=Math.min(entry.from??pose.position,pose.position);
        entry.to=Math.max(entry.to??pose.position,pose.position);
        continue;
      }
      if(entry.pointAccident||entry.type==='debris'||entry.type==='slope'){
        // The advisory supplies a point, not a closed lane or a road segment.
        Object.assign(entry,{located:true,lane:route.lanes.indexOf(pose.lane),lateral:pose.lateral,from:pose.position,to:pose.position});
        return;
      }
      if(entry.workZone){
        // Use the 501 point as the start, extending 200 m in the driving direction.
        const end=Math.max(0,Math.min(lengthM,pose.position+egoSide*200));
        Object.assign(entry,{located:true,lane:route.lanes.indexOf(pose.lane),
          from:Math.min(pose.position,end),to:Math.max(pose.position,end)});
        return;
      }
      if(entry.slow||entry.blind)entry.laneId=pose.lane;
      if(entry.fcw)entry.lateral=pose.lateral;
      points.push(pose.position);
      if(entry.blind)break;
    }
    if(points.length)Object.assign(entry,{located:true,from:Math.min(...points),to:Math.max(...points)});
  }
  function positionMerge(entry){
    if(egoSide!==1){delete entry.pendingMerge;return;} // Only the original side's mapped ramp is known.
    if(!Number.isFinite(mappedMergeStation))return;
    if(state.quality==='position'){entry.pendingMerge=true;return;}
    delete entry.pendingMerge;
    // Match the mapped entrance only at reception or the first available fix.
    // An old text advisory must not activate at an unrelated junction later.
    const from=mappedMergeStation-42,to=Math.min(lengthM,mappedMergeStation+8);
    if(from-state.position>=320||state.position>to+LIVE_EVENT_PASSED_BUFFER_M)return;
    Object.assign(entry,{located:true,lane:route.lanes.indexOf('l4'),from,to});
  }
  function event(data,now){
    const code=String(data.alertType??'').trim();
    // A clear without a code may only dismiss an already accepted UUID.
    const clearsAccepted=!code&&data.state==='cleared'&&data.uuid&&alerts.has(String(data.uuid));
    if(!LIVE_EVENT_CODES.has(code)&&!clearsAccepted)return;
    const merge=code==='6520';
    if(merge&&!Number.isFinite(data.timestamp)){
      const timestamp=[data.attach?.devSendTime,data.attach?.hmiKafkaTime,data.attach?.hmiPush0].find(Number.isFinite);
      data={...data,timestamp};
    }
    if(!Number.isFinite(data.timestamp))return;
    const blind=code===FCW_TYPE;
    const title=blind?FCW_TEXT:(data.alert||data.audio?.audioText||data.eventVehicleAlert);
    const id=String(data.uuid||code);
    if(blind||alerts.get(id)?.fcw||fcwTimestamps.has(id)){
      if(data.timestamp<=(fcwTimestamps.get(id)??-Infinity))return;
      fcwTimestamps.delete(id);
      fcwTimestamps.set(id,data.timestamp);
      if(fcwTimestamps.size>128)fcwTimestamps.delete(fcwTimestamps.keys().next().value);
    }
    if(data.state==='cleared'&&data.uuid){
      if(data.timestamp>=alerts.get(id)?.timestamp)alerts.delete(id);
      refresh();
      return '已接收';
    }
    if(typeof title!=='string'||!title.trim())return;
    const previous=alerts.get(id);
    if(previous&&data.timestamp<=previous.timestamp)return;
    const workZone=code==='501';
    const raw=blind&&Array.isArray(data.eventVehiclePoints)&&data.eventVehiclePoints.length
      ?data.eventVehiclePoints:Array.isArray(data.alertPoints)&&data.alertPoints.length?data.alertPoints:data.eventVehiclePoints;
    const entry={id,title,short:workZone?'占道施工':title,type:workZone?'work':null,workZone,tone:'warning',fine:false,
      version:previous?.title===title?previous.version:data.timestamp,timestamp:data.timestamp,
      located:false,from:null,to:null,freshUntil:now+LIVE_ALERT_IDLE_MS};
    if(code==='100'){
      Object.assign(entry,{type:'accident',tone:'danger',short:'交通事故',pointAccident:true});
    }else if(code==='401'){
      Object.assign(entry,{type:'debris',tone:'danger',short:'遗撒物'});
    }else if(code==='407'){
      Object.assign(entry,{type:'water',tone:'water',short:'道路积水'});
    }else if(code==='451'){
      Object.assign(entry,{type:'slope',tone:'danger',short:'边坡垮塌'});
    }else if(merge){
      Object.assign(entry,{type:'merge',merge:true,short:'匝道汇入',
        vehicleRef:typeof data.eventVehicle==='string'?data.eventVehicle.trim():''});
    }else if(blind){
      Object.assign(entry,{blind:true,fcw:true,type:'blind',short:'前碰撞预警',
        vehicleRef:typeof data.eventVehicle==='string'?data.eventVehicle.trim():''});
    }else if(code==='5506'){
      Object.assign(entry,{slow:true,type:'slow',tone:'danger',short:data.eventVehicleAlert||'低速车辆',
        targetId:previous?.targetId});
    }
    if(Array.isArray(raw))entry.rawPoints=raw;
    else if(previous?.type===entry.type)entry.rawPoints=previous.rawPoints;
    if(merge)positionMerge(entry);
    else if(entry.type==='water'||entry.type==='slope'){
      // A region ID alone does not locate a road hazard.
      if(Array.isArray(data.alertPoints)&&data.alertPoints.length)positionEvent(entry,data.alertPoints);
      else if(data.uuid&&previous?.type===entry.type){
        const {located,from,to,lane,lateral,pendingPoints,side}=previous;
        Object.assign(entry,{located,from,to,lane,lateral,pendingPoints,side});
      }
    }else if(Array.isArray(raw))positionEvent(entry,raw);
    if(entry.slow||entry.blind)associate(entry);
    // Only a fresh update can supersede the last displayed snapshot.
    for(const [key,item] of alerts)if(!keepUntilPassed(item)&&now>=item.freshUntil)alerts.delete(key);
    alerts.delete(id);
    alerts.set(id,entry);
    if(alerts.size>128)alerts.delete(alerts.keys().next().value);
    refresh();
    return '已接收';
  }
  function keepUntilPassed(entry){
    return entry.slow||entry.blind||entry.pointAccident||entry.type==='debris'||
      ((entry.type==='water'||entry.type==='slope')&&(entry.located||!!entry.pendingPoints))||
      (entry.type==='merge'&&(entry.located||entry.pendingMerge));
  }
  function refresh(){
    state.liveEvents=[...alerts.values()].sort((a,b)=>b.timestamp-a.timestamp);
  }
  function reset(key,clear=true){
    if(key==='ego'){
      state.quality='position';lastEgoAt=-Infinity;
      crossing.reset();
      courseAnchor=null;
      state.egoCrossing=false;
      egoMotion.reset();
      if(clear){state.speed=null;state.telemetry={};state.offRoad=null;state.reportedPoint=null;state.yawDelta=null;}
    }
    if(key==='ego'||key==='perception'){perceptionTracks.clear();state.tracks=[];}
    if(key==='event'){alerts.clear();fcwTimestamps.clear();state.liveEvents=[];}
  }
  function expireFcw(now){
    let changed=false;
    for(const [id,e] of alerts){
      if(!e.fcw||now<e.freshUntil)continue;
      alerts.delete(id);changed=true;
    }
    if(changed)refresh();
    return changed;
  }
  // Keep event association, expiry and range checks on the latest received fixes.
  function displayState(now=performance.now()){
    const tracks=state.tracks.map(track=>{
      const motion=trackMotion.get(track);
      return motion?.pending()?{...track,...motion.read(now)}:track;
    });
    return {...state,...egoMotion.read(now),tracks};
  }
  function moving(now=performance.now()){
    if(egoMotion.pending()||state.tracks.some(t=>trackMotion.get(t)?.pending()))return true;
    for(const track of perceptionTracks.values())if(observationExpired(track,now))return true;
    return false;
  }
  return {ego,perception,event,reset,expireFcw,displayState,moving,get coordinateSystem(){return gcj;},
    step(now){
      expireTracks(now);
      if(state.quality==='position')return;
      for(const [id,e] of alerts){
        if(!keepUntilPassed(e)||!e.located)continue;
        const target=e.targetId&&state.tracks.find(t=>t.id===e.targetId);
        if(target)e.from=e.to=target.position;
        if(!isAhead(e)){alerts.delete(id);refresh();}
      }
    }
  };
}
