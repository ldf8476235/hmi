import {lengthM} from '../section.js';
import {scenes,route} from './samples.js';
import {selectScene} from './model.js';
import {updateFeed} from './feed.js';
import {readTelemetry} from './telemetry.js';
const finite=Number.isFinite;
const validPosition=value=>finite(value) && value>=0 && value<=lengthM;
const owns=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const validString=value=>typeof value==='string' && value.length>0 && value.length<100;
const qualities=['good','position','lane','map','strategy','speed'];

// Scope each replay to one parent window, origin, shot epoch, vehicle and monotonic sequence.
export function frameReceiver(){
  let epoch=-1,sequence=-1,shot='',vehicle='',step=-1,sceneId='';
  return (message,previous)=>{
    if(!message || !['rw-drive-frame','rw-drive-position'].includes(message.type) ||
      message.environment!=='demo' || message.version!==1 ||
      !Number.isSafeInteger(message.epoch) || message.epoch<epoch || !Number.isSafeInteger(message.seq) || message.seq<0 ||
      !validString(message.shotId) || !validString(message.vehicleId))return null;
    const newShot=message.epoch>epoch;
    if(!newShot && (message.shotId!==shot || message.vehicleId!==vehicle || message.seq<=sequence))return null;
    if(newShot && message.type!=='rw-drive-frame')return null;
    if(newShot && !owns(message,'positionM'))return null;
    let state={...previous};
    if(message.type==='rw-drive-frame'){
      if(!owns(scenes,message.scene) || !Number.isInteger(message.step) || !scenes[message.scene].steps[message.step])return null;
      if(!newShot && (sceneId!==message.scene || message.step<step))return null;
      if(newShot || message.step!==step)state=selectScene(message.scene,message.step);
    }
    if(!newShot && previous.feed)state.feed=previous.feed;
    if(owns(message,'events')||owns(message,'strategies')){
      state.feed=updateFeed(state.feed,message.events,message.strategies);
      if(!state.feed)return null;
    }
    if(owns(message,'clockMs')){
      if(!finite(message.clockMs))return null;
      state.clockMs=message.clockMs;
    } else if(!newShot)state.clockMs=previous.clockMs;
    if(owns(message,'positionM') && !validPosition(message.positionM))return null;
    if(owns(message,'speed') && message.speed!==null && (!finite(message.speed)||message.speed<0||message.speed>300))return null;
    if(owns(message,'participants') && (!Array.isArray(message.participants) || message.participants.length>32))return null;
    if(message.participants){
      const ids=new Set();
      for(const t of message.participants){
        if(!t || !validString(t.trackId) || t.trackId===message.vehicleId || ids.has(t.trackId) ||
            (!finite(t.positionM) || t.positionM < -65 || t.positionM > lengthM+320) || !route.lanes.includes(t.laneId))return null;
        ids.add(t.trackId);
      }
      state.tracks=message.participants.map(t=>({id:t.trackId,lane:t.laneId,position:t.positionM,speed:t.speed??null}));
    }
    if(owns(message,'positionM'))state.position=message.positionM;
    if(owns(message,'speed'))state.speed=message.speed;
    else if(newShot)state.speed=null;
    else state.speed=previous.speed;
    if(newShot){state.assist='未知';state.tracks=state.tracks??[];}
    else if(!owns(message,'assist'))state.assist=previous.assist;
    if(owns(message,'laneId')){
      if(message.laneId!==null && ![...route.lanes,'ramp'].includes(message.laneId))return null;
      state.lane=message.laneId;state.quality=message.laneId===null?'lane':'good';
    }
    if(owns(message,'quality')){
      if(!qualities.includes(message.quality))return null;
      state.quality=message.quality;
    }
    if(owns(message,'assist'))state.assist=['AEB','LCC','NOA','人工'].includes(message.assist)?message.assist:'未知';
    if(owns(message,'directionId'))state.direction=message.directionId;
    if(owns(message,'segmentId'))state.segment=message.segmentId;
    const oldTelemetry=newShot?{}:previous.telemetry;
    const telemetry=owns(message,'telemetry')?readTelemetry(message.telemetry,oldTelemetry):oldTelemetry;
    if(telemetry===null)return null;
    state.telemetry=telemetry;state.external=true;
    state.vehicleId=message.vehicleId;state.playing=false;
    epoch=message.epoch;sequence=message.seq;shot=message.shotId;vehicle=message.vehicleId;step=state.index;sceneId=state.id;
    return state;
  };
}
