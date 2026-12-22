import bays from './data/g18-bays.json';
import {direction,forward} from './section.js';

// Both carriageways are sampled in each driving view's local section plane.
// Rows every 2 m: axis X, divider, added width, inner stripe offset, curb,
// apron beyond the gravel lip, shoulder centre (mm), blend (‰), dashed flag.
const {profiles,arrows}=bays[direction];
const step=2;
const ranges=profiles.map(({start,rows})=>{
  const end=start+step*(rows.length-1);
  return {start,end,rows,min:forward(start),max:forward(end)};
});
export const bayArrows=arrows;
export function intersectsBay(from,to,side){
  const {start,end}=ranges[side>0?1:0];
  return to>=start&&from<=end;
}
export function bayStation(along){
  let lo=Math.min(ranges[0].start,ranges[1].start),hi=Math.max(ranges[0].end,ranges[1].end);
  while(hi-lo>.01){
    const mid=(lo+hi)/2;
    if(forward(mid)<along)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}

export function baySection(d,side){
  const {start,end,rows}=ranges[side>0?1:0];
  if(d<start||d>end)return null;
  const cell=(d-start)/step,i=Math.floor(cell),t=cell-i;
  const a=rows[i],b=rows[i+1]??a;
  const value=k=>(a[k]+(b[k]-a[k])*t)/1000;
  return {axis:value(0),divider:value(1),width:value(2),inner:value(3),
    curb:value(4),apron:value(5),centre:value(6),blend:value(7),dash:t<.5?a[8]:b[8]};
}

// Test the extended pavement at the fix's longitudinal coordinate. A nearest
// centreline projection shifts a roadside point several metres along a bend.
export function bayLocation(x,z){
  const along=-z;
  if(!ranges.some(r=>along>=r.min&&along<=r.max))return null;
  const position=bayStation(along);
  for(const side of [1,-1]){
    const range=ranges[side>0?1:0];
    if(along<range.min||along>range.max)continue;
    const bay=baySection(position,side);
    if(!bay)continue;
    const lateral=side*(x-bay.axis);
    if(bay.width>0&&lateral>=bay.divider&&lateral<=bay.curb){
      return {position,side,direction:side===1?direction:direction==='east'?'west':'east'};
    }
  }
  return null;
}
