import * as T from 'three';
import {roadPose} from './traffic-safety.js';
import {elevation,roadPitch} from '../roadway.js';

export function slowVehicleMarker(scene){
  const halo=new T.Group();
  for(const [inner,outer,opacity] of [[0,1,.28],[.92,1,.98],[1,1.2,.17]]){
    const ring=new T.Mesh(new T.RingGeometry(inner,outer,64),new T.MeshBasicMaterial({
      color:0xffca62,transparent:true,opacity,depthWrite:false,side:T.DoubleSide,toneMapped:false
    }));
    ring.rotation.x=-Math.PI/2;
    halo.add(ring);
  }
  scene.add(halo);
  return (frame,event,target)=>{
    halo.visible=false;
    const side=frame.side??1;
    if(!event||!frame.precise||!event.laneId||target||event.blind)return;
    const distance=side*(event.from-frame.position);
    if(distance<0||distance>220)return;
    const actor={position:event.from,side,lane:event.laneId,lateral:event.lateral,kind:'sedan'};
    const {x,z,yaw}=roadPose(actor);
    halo.position.set(x,(actor.reportedPoint?.y??elevation(actor.position))+.11,z);
    halo.rotation.set(side*roadPitch(actor.position),yaw,0,'YXZ');
    halo.scale.set(1.85,1,3.5);
    halo.visible=true;
  };
}
