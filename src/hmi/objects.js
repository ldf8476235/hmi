import {elevation,roadPitch} from '../roadway.js';
import {vehicleSpecs} from '../vehicle-specs.js';
import {roadPose} from './traffic-safety.js';
import {incidentLayer} from './scene-details.js';
import {participantMarks} from './participant-marks.js';
import {sceneEventLabels} from './scene-event-labels.js';
import {slowVehicleMarker} from './slow-vehicle.js';
import * as T from 'three';

// Deform only the incident car. The traffic fleet shares its source geometry.
function dentRear(car){
  car.updateMatrixWorld(true);
  const p=new T.Vector3();
  car.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const local=mesh.matrixWorld.clone().invert();
    const geometry=mesh.geometry.clone();
    const vertices=geometry.attributes.position;
    for(let i=0;i<vertices.count;i++){
      p.fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld);
      if(p.z<1.42||p.y<.27)continue;
      const crush=T.MathUtils.smoothstep(p.z,1.42,2.42)*(.68+.28*p.x);
      p.z-=crush*.57;
      p.y+=crush*(.14*Math.sin(p.x*8+p.y*10)-.11);
      p.x-=crush*.16;
      p.applyMatrix4(local);
      vertices.setXYZ(i,p.x,p.y,p.z);
    }
    geometry.computeVertexNormals();
    mesh.geometry=geometry;
  });
}

function place(object,actor){
  const pose=roadPose(actor);
  object.position.set(pose.x,actor.reportedPoint?.y??elevation(actor.position),pose.z);
  object.rotation.set(actor.reportedPoint?.pitch??((actor.side??1)*roadPitch(actor.position)),pose.yaw,0,'YXZ');
}
const drivingView={detailDistance:46};
const trackedView={detailDistance:100,ultraDetailDistance:138};
function trackedVehicle(fleet,{id,kind}) {
  if(kind==='van')return fleet.create('van',0xc2cbcc,{...trackedView,equipment:false});
  if (id === 'bg-01') return fleet.create('suv', 0x617889,trackedView);
  if (id === 'bg-02') return fleet.create('sedan', 0xb2b8bd,trackedView);
  let hash = 0;
  for (const character of id) hash = (31 * hash + character.charCodeAt(0)) >>> 0;
  const colors = [0xabb4b9, 0x374958, 0x73524d, 0x899087];
  return fleet.create(kind,colors[hash % colors.length],trackedView);
}

export function vehicleLayer(scene, fleet){
  const ego = fleet.create('hero',undefined,drivingView);
  const workCar = fleet.create('van', 0xf1a429,drivingView);
  const rescue = fleet.create('tow',undefined,drivingView);
  const damaged = fleet.create('sedan', 0xa73830,drivingView);
  let dented=false;
  const other=new Map(),activeIds=new Set(),drawDetails=incidentLayer(scene);
  const drawParticipants=participantMarks(scene);
  scene.add(ego,workCar,rescue,damaged);
  const serviceObjects=new Map([['@maintenance',workCar],['@work',workCar],['@rescue',rescue],['@damaged',damaged]]);
  const serviceSet=new Set(serviceObjects.values());
  const markSlow=slowVehicleMarker(scene);
  const labelEvents=sceneEventLabels(document.getElementById('cockpit'));
  return (frame,night,wake,camera)=>{
    const event=frame.blindEvent??frame.events.find(e=>e.slow&&e.located);
    const target=frame.tracks.find(t=>t.id===event?.targetId);
    const d=frame.position;
    place(ego,{kind:'hero',lane:frame.lane,position:d,side:frame.side,reportedPoint:frame.reportedPoint,lateral:frame.lateral,yawDelta:frame.yawDelta});
    ego.visible=!frame.egoCrossing&&!frame.egoBlinkHidden;
    if(ego.visible&&!frame.egoOutside)wake?.emit(ego,vehicleSpecs.hero,frame.speed);
    fleet.update(ego,d,night,frame.telemetry.brakeOn===true);
    activeIds.clear();
    for (const track of frame.tracks) activeIds.add(track.id);
    for (const [id, object] of other) {
      if (activeIds.has(id)) continue;
      scene.remove(object);
      fleet.release(object);
      other.delete(id);
    }
    for (const track of frame.tracks) {
      let object = other.get(track.id);
      if (track.visible === false || !Number.isFinite(track.position)) {
        if (object) object.visible = false;
        continue;
      }
      const highlighted=track.id===frame.slowTarget;
      if(object&&object.userData.slow!==highlighted){
        scene.remove(object);
        fleet.release(object);
        object=null;
      }
      if (!object) {
        object = highlighted?fleet.create('van',0xf1a429,drivingView):trackedVehicle(fleet, track);
        object.userData.slow=highlighted;
        scene.add(object);
        other.set(track.id, object);
      }
      object.visible = true;
      place(object,track);
      wake?.emit(object,vehicleSpecs[track.kind],track.actualSpeed??track.speed);
      fleet.update(object, (track.side??1)*track.position, night, track.brake===true);
    }
    markSlow(frame,event?.fcw?null:event,target);
    labelEvents(frame,camera);
    drawDetails(frame.events);
    drawParticipants(frame);
    for(const object of serviceSet)object.visible=false;
    for(const actor of frame.support){
      const object=serviceObjects.get(actor.id);
      if(!object)continue;
      if(object===damaged&&!dented){
        dentRear(damaged);
        dented=true;
      }
      object.visible=true;
      place(object,actor);
      wake?.emit(object,vehicleSpecs[actor.kind],actor.actualSpeed??actor.speed);
      fleet.update(object,actor.fixed?0:actor.position,night);
    }
  };
}
