import {nearestRoadHeight} from '../corridor-network.js';
import {forward,lengthM,roadSection,worldPoint} from '../section.js';
import {nearJunctionRoad} from '../junctions.js';
import {toWgs84} from './live-route.js';
import {aligned} from './crossing-guard.js';

export const egoTolerance={margin:3,minAlignment:aligned};

// Test both carriageways against the same four-metre cross sections used by
// the renderer. The apron outside the guardrail isn't a driving surface.
export function nearbyMainlineStation(x,z,side){
  const along=-z,{margin}=egoTolerance;
  if(along<forward(0)-margin||along>forward(lengthM)+margin)return null;
  let lo=0,hi=lengthM;
  while(hi-lo>.05){
    const mid=(lo+hi)/2;
    if(forward(mid)<along-margin)lo=mid;else hi=mid;
  }
  const start=Math.floor(lo/4)*4;
  const row=d=>{
    const s=roadSection(d,side);
    return {d,along:forward(d),inner:side*s.axis+s.inside,outer:side*s.axis+s.outside};
  };
  let a=row(start),position=null,best=Infinity;
  for(let d=start;d<lengthM&&a.along<=along+margin;d+=4){
    const b=row(Math.min(d+4,lengthM)),dz=b.along-a.along;
    const t=Math.max(0,Math.min(1,(along-a.along)/dz));
    const inner=a.inner+t*(b.inner-a.inner),outer=a.outer+t*(b.outer-a.outer);
    const offset=side*x;
    const gap=Math.hypot(Math.max(0,inner-offset,offset-outer),along-a.along-t*dz);
    if(gap<=margin&&gap<best){best=gap;position=d+t*(b.d-d);}
    for(const edge of ['inner','outer']){
      const dx=b[edge]-a[edge],u=offset-a[edge],v=along-a.along;
      const k=Math.max(0,Math.min(1,(u*dx+v*dz)/(dx*dx+dz*dz)));
      const distance=Math.hypot(u-k*dx,v-k*dz);
      if(distance<=margin&&distance<best){best=distance;position=d+k*(b.d-d);}
    }
    a=b;
  }
  return position;
}

export function validEgoCoordinates(lon,lat){
  return Number.isFinite(lon)&&Number.isFinite(lat)&&Math.abs(lon)<=180&&Math.abs(lat)<90&&(lon!==0||lat!==0);
}

// Notices use the same distance limit but do not require an aligned heading.
export function offRoadEgo({longitude,latitude},gcj,project=true){
  if(!validEgoCoordinates(longitude,latitude))return null;
  const [x,z]=worldPoint(gcj?toWgs84(longitude,latitude):[longitude,latitude]);
  const covered=Math.abs(x)<=4550&&z<=-forward(0)+1000&&z>=-forward(lengthM)-1000;
  if(!covered)return {covered:false};
  const nearMap=nearbyMainlineStation(x,z,1)!==null||nearbyMainlineStation(x,z,-1)!==null||
    nearJunctionRoad(x,z,egoTolerance.margin);
  return project?{covered:true,nearMap,station:nearestRoadHeight([x,z]).station}:{covered:true,nearMap};
}
