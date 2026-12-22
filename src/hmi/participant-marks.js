
import * as T from 'three';
import {vehicleSpecs} from '../vehicle-specs.js';
import {elevation} from '../roadway.js';
import {roadPose} from './traffic-safety.js';

const roles={lead:0x94dff1,traffic:0xe4ae73,merge:0x65dcea,yielding:0xffc781,slow:0xffc070,work:0xffcc7a,rescue:0x71d6df,incident:0xfa7b7a,collision:0xff5252};

export function participantTargets(frame){
  if(!frame.precise||!frame.mapReady)return [];
  const event=frame.event,selected=new Map(),side=frame.side??1;
  const ahead=d=>side*(d-frame.position);
  const add=(actor,role)=>{if(actor)selected.set(actor.id,[actor,role]);};
  add(frame.leader,event?.type==='flow'?'traffic':'lead');
  if(frame.slowTarget)add(frame.tracks.find(actor=>actor.id===frame.slowTarget),'work');
  const blind=frame.blindEvent;
  if(blind?.fcw){
    const target=frame.tracks.find(actor=>actor.id===blind.targetId);
    if(target&&(target.side??1)===side)add(target,'collision');
    else if(blind.laneId && Number.isFinite(blind.from) && ahead(blind.from)>=0){
      // Mark the reported point only; never invent a vehicle when no track matches.
      add({id:'fcw-'+blind.id,kind:'sedan',side,lane:blind.laneId,position:blind.from,lateral:blind.lateral},'collision');
    }
  }else if(blind?.targetId)add(frame.tracks.find(actor=>(actor.side??1)===side&&actor.id===blind.targetId),'slow');
  if(event?.fine){
    for(const actor of frame.support)add(actor,actor.id==='@damaged'?'incident':actor.id==='@rescue'?'rescue':'work');
    if(event.type==='merge'&&frame.liveEvents){
      const ref=event.vehicleRef;
      if(ref)add(frame.tracks.find(track=>(track.side??1)===side&&(track.id===ref||track.sourceId===ref||track.vehicleId===ref)),'merge');
    }else if(event.type==='merge'){
      const named=frame.tracks.filter(track=>track.id==='merge-yield'||track.id==='merge-front');
      const participants=named.length?named:frame.tracks.filter(track=>track.lane==='l4'&&Math.abs(track.position-event.from)<70)
        .sort((a,b)=>Math.abs(a.position-event.from)-Math.abs(b.position-event.from)).slice(0,2);
      for(const track of participants)add(track,track.id==='merge-yield'?'yielding':'merge');
    }
    if(event.type==='blind'&&!event.blind){
      const target=frame.tracks.find(track=>track.id==='bg-02')??
        frame.tracks.find(track=>Math.abs(track.position-event.from)<8&&track.lane===frame.lane);
      add(target,'slow');
    }
  }
  return [...selected.values()].filter(([actor])=>ahead(actor.position)>=-14&&ahead(actor.position)<=245&&vehicleSpecs[actor.kind]);
}

export function participantMarks(scene){
  const root=new T.Group();scene.add(root);
  const geometry=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const material=(color,opacity)=>new T.MeshBasicMaterial({color,transparent:true,opacity,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const inks=new Map(Object.entries(roles).map(([role,color])=>[role,[material(color,.92),material(color,.18),material(color,.52)]]));
  const pool=[];
  function create(){
    const group=new T.Group();
    for(let i=0;i<20;i++)group.add(new T.Mesh(geometry,inks.get('traffic')[0]));
    root.add(group);pool.push(group);
    return group;
  }
  function mark(group,actor,role){
    const {x,z,yaw}=roadPose(actor);
    const spec=vehicleSpecs[actor.kind],halfX=spec.width/2+.16,halfZ=spec.length/2+.20;
    group.position.set(x,(actor.reportedPoint?.y??elevation(actor.position))+.082,z);
    group.rotation.y=yaw;
    const [ink,soft,edge]=inks.get(role);
    let i=0;
    for(const sx of [-1,1])for(const sz of [-1,1]){
      for(const [paint,width] of [[soft,.29],[ink,.095]]){
        const across=group.children[i++],along=group.children[i++];
        across.position.set(sx*(halfX-.225),paint===ink?.007:0,sz*halfZ);
        across.scale.set(.45,1,width);across.material=paint;
        along.position.set(sx*halfX,paint===ink?.007:0,sz*(halfZ-.32));
        along.scale.set(width,1,.64);along.material=paint;
      }
    }
    for(const side of [-1,1]){
      const end=group.children[i++],flank=group.children[i++];
      end.position.set(0,.003,side*halfZ);end.scale.set(halfX*2,1,.087);end.material=edge;
      flank.position.set(side*halfX,.003,0);flank.scale.set(.087,1,halfZ*2);flank.material=edge;
    }
    group.visible=true;
  }
  return frame=>{
    for(const group of pool)group.visible=false;
    participantTargets(frame).forEach(([actor,role],index)=>mark(pool[index]??create(),actor,role));
  };
}
