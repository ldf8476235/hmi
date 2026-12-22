import data from './data/g18-landscape.json';
import { stations, worldPoint, lateral, forward } from './section.js';
import {junctions,prepareJunctions,rampOpening,refreshRampOpenings} from './junctions.js';

function project([x,z]) {
  let best=Infinity,result;
  let lo=0,hi=stations.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(stations[mid].along < -z)lo=mid;else hi=mid;
  }
  function visit(i){
    const a=stations[i-1],b=stations[i],dx=b.x-a.x,dz=a.along-b.along;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z+a.along)*dz)/(dx*dx+dz*dz)));
    const gap=Math.sqrt((x-a.x-t*dx)**2+(z+a.along-t*dz)**2);
    if(gap<best){best=gap;result={station:a.metre+t*(b.metre-a.metre),gap};}
  }
  visit(hi);
  for(let i=hi-1;i>0&&stations[i].along>=-z-best;i--)visit(i);
  for(let i=hi+1;i<stations.length&&stations[i-1].along<=-z+best;i++)visit(i);
  return result;
}
// Keep service feature indices and the replay's original merge anchor stable.
const original=data.features.map(f=>({...f,points:f.pts.map(worldPoint)}));
const superseded=(f,i)=>f.type==='motorway_link'||(f.type==='service'&&i>=54&&i<=59);
export const ways=[...original.map((f,i)=>superseded(f,i)?{...f,type:'legacy-link',bridge:false}:f),...junctions];
export const bridgeRanges=ways.filter(f=>f.g18 && f.bridge).map(f=>{
  const ends=[project(f.points[0]),project(f.points.at(-1))];
  return ends.map(p=>p.station).sort((a,b)=>a-b);
});
// Visual lift above the modeled ground; not a change to surveyed plan geometry.
const mainlineLift=1.0;
export const onBridge = station => bridgeRanges.some(([a,b]) => station >= a && station <= b);
export function roadHeight(station){
  let rise=0;
  for(const [a,b] of bridgeRanges){
    const t=Math.max(0,1-Math.max(0,a-station,station-b)/145);
    rise=Math.max(rise,3.9*t*t*(3-2*t));
  }
  return .22+mainlineLift+rise;
}
prepareJunctions(nearestRoadHeight);
refreshRampOpenings(roadHeight);
export const ramps=junctions;
const portals=[];
const joins=[];
for(const f of original.filter(f=>f.type==='motorway_link')){
  const samples=f.points.map(p=>({...project(p),x:p[0]}));
  for(const end of [samples[0],samples.at(-1)])if(end.gap<10)portals.push(end.station);
  const last=samples.at(-1),first=samples[0];
  if(last.gap<9 && last.station>200 && first.station<last.station-80 && first.gap>12)joins.push(samples);
}
const entry=joins.sort((a,b)=>b.length-a.length)[0];
const ingress=(entry??[]).reduce((list,p)=>{
  if(!list.length||p.station>list.at(-1).station)list.push(p);
  return list;
},[]);
export const mappedMergeStation=entry?.at(-1).station;
export const mergeStation=mappedMergeStation??170;
export function ingressOffset(station) {
  if(!entry)return 14.8;
  const points=ingress;
  if(station>=mergeStation)return 14.8;
  const i=points.findIndex(p=>p.station>=station);
  const b=points[i<0?points.length-1:i],a=points[Math.max(0,i-1)];
  const t=Math.max(0,Math.min(1,(station-a.station)/(b.station-a.station||1)));
  const roadX=a.x+(b.x-a.x)*t;
  const ease=Math.min(1,(mergeStation-station)/55);
  return 14.8+(roadX-lateral(station)+9.17-14.8)*ease;
}
export const atJunction=d=>rampOpening(d,1)||rampOpening(d,-1)||portals.some(p=>Math.abs(d-p)<78);

export function nearestRoadHeight(point){
  const {station,gap}=project(point);
  return {station,gap,height:roadHeight(station)};
}
