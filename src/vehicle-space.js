
import {vehicleSpecs} from './vehicle-specs.js';

export function footprint(x,z,yaw,kind){
  const spec=vehicleSpecs[kind];
  return {x,z,side:[Math.cos(yaw),-Math.sin(yaw)],axis:[Math.sin(yaw),Math.cos(yaw)],
    width:(spec?.width??2.4)/2+.23,length:(spec?.length??3.2)/2+.44};
}

const dot=([ax,az],[bx,bz])=>ax*bx+az*bz;
export function overlaps(a,b){
  const delta=[a.x-b.x,a.z-b.z];
  const max=a.length+b.length+a.width+b.width;
  if(Math.abs(delta[0])>max||Math.abs(delta[1])>max)return false;
  const radius=(p,axis)=>Math.abs(dot(p.side,axis))*p.width+Math.abs(dot(p.axis,axis))*p.length;
  for(const axis of [a.side,a.axis,b.side,b.axis]){
    if(Math.abs(dot(delta,axis))>=radius(a,axis)+radius(b,axis))return false;
  }
  return true;
}

export function reserveFootprint(placed,pose){
  if(placed.some(other=>overlaps(other,pose)))return false;
  placed.push(pose);
  return true;
}

