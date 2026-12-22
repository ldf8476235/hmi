import * as THREE from 'three';
import { center, elevation, heading, roadPitch } from './roadway.js';
import { vehicleSpecs } from './vehicle-specs.js';

import { forward,oppositeX,visualLaneOffset } from './section.js';
import {footprint,reserveFootprint} from './vehicle-space.js';
const trafficSpacing=960;

// Station and speed refer to the motorway's increasing distance, in metres and m/s.
const traffic = [
  {kind:'sedan', station:28,  lane:11.1,  paint:0x365574, speed:22},
  {kind:'suv',   station:72,  lane:3.55,  paint:0xe3e2dd, speed:28},
  {kind:'sedan', station:142, lane:7.25,  paint:0x59636b, speed:25},
  {kind:'suv',   station:61,  lane:-7.25, paint:0x893c42, speed:-25},
  {kind:'sedan', station:238, lane:-3.55, paint:0xd3d4ce, speed:-27},
  {kind:'suv',   station:350, lane:11.1,  paint:0x65716c, speed:22}
];

export function createTraffic(scene, fleet) {
  const instances = [];
  for (const shift of [0, trafficSpacing / 2]) {
    for (const vehicle of traffic) {
      const group = fleet.create(vehicle.kind, vehicle.paint);
      scene.add(group);
      instances.push({vehicle, group, start:vehicle.station + shift});
    }
  }
  return (elapsed, cameraDistance, night, wake) => {
    const placed=[];
    for (const {vehicle, group, start} of instances) {
      const metres = vehicle.speed * elapsed;
      const station = cameraDistance + THREE.MathUtils.euclideanModulo(start + metres - cameraDistance + 65, trafficSpacing) - 65;
      const side=Math.sign(vehicle.speed);
      group.rotation.set(side*roadPitch(station),heading(station,side)+(side<0?Math.PI:0),0,'YXZ');
      const offset=vehicle.speed<0
        ? oppositeX(station)+9.17-visualLaneOffset(station,18.34-Math.abs(vehicle.lane),-1)
        : center(station)+visualLaneOffset(station,vehicle.lane);
      group.position.set(offset,elevation(station),-forward(station));
      group.visible=reserveFootprint(placed,footprint(group.position.x,group.position.z,group.rotation.y,vehicle.kind));
      if(group.visible){
        fleet.update(group,Math.abs(metres),night);
        wake?.emit(group,vehicleSpecs[vehicle.kind],Math.abs(vehicle.speed)*3.6);
      }
    }
  };
}
