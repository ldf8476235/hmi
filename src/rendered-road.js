import eastRoad from './data/road-render-east.json';
import westRoad from './data/road-render-west.json';
import extensions from './data/g18-extensions.json';
import {extensionM,coreLength} from './extended-routes.js';
import {auxiliaryWidth,dividerDash} from './junctions.js';
import {baySection} from './road-bays.js';
import {direction,baseLateral,baseOppositeX,defaultRoadSection,lengthM,section,stations} from './section.js';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
// Only final model sections and rail offsets. No survey shapes or source metadata.
export function loadRenderedRoad() {
  const packed=direction==='west'?westRoad:eastRoad;
  if(packed.length!==coreLength||packed.step!==10||packed.road.length!==2||packed.walls.length!==2){
    throw new Error('Road geometry does not match route');
  }
  const wings=extensions[direction].profiles.map(([before,after],i)=>[
    [...before,packed.road[i][0]],[packed.road[i].at(-1),...after]
  ]);
  function at(d,side){
    const index=side>0?1:0;
    let rows=packed.road[index],cell=(d-extensionM)/packed.step;
    if(d<extensionM||d>extensionM+coreLength){
      const tail=d>extensionM;
      rows=wings[index][tail?1:0];
      const origin=tail?section.lastCore:0;
      let lo=0,hi=rows.length-1;
      while(hi-lo>1){
        const mid=(lo+hi)>>1;
        if(stations[origin+mid].metre<=d)lo=mid;else hi=mid;
      }
      const a=stations[origin+lo].metre,b=stations[origin+hi].metre;
      cell=lo+clamp((d-a)/(b-a),0,1);
    }
    const i=Math.floor(cell),j=Math.min(rows.length-1,i+1);
    const fade=d<0?clamp(1+d/45,0,1):d>lengthM?clamp(1-(d-lengthM)/45,0,1):1;
    const base=side>0?baseLateral(d):baseOppositeX(d),s=defaultRoadSection(d,side);
    const fallback=[0,s.inside,s.outside,s.innerLine,s.outerLine,...s.divisions,...s.lanes,s.shoulder,...s.dashFlags];
    const v=rows[i].map((x,k)=>mix(fallback[k],mix(x,rows[j][k],cell-i)/1000,fade));
    const bay=baySection(d,side);
    const extra=bay?.width??auxiliaryWidth(d,side);
    v[16]=bay?.dash??dividerDash(d,side,extra>.6?1:v[16]);
    const outside=bay?.curb??(extra?Math.max(v[2],v[4]+extra+2.85):v[2]);
    return {axis:base+v[0],inside:v[1],outside,innerLine:v[3],outerLine:bay?.divider??v[4],
      bay,apron:bay?.apron??0,auxiliary:extra,divisions:v.slice(5,8),lanes:v.slice(8,12),
      shoulder:bay?.centre??(v[12]+extra),dashFlags:v.slice(13,17)};
  }
  function railAt(d,side,key){
    const s=at(d,side),rows=packed.walls[side>0?1:0],k=key==='outside'?1:0;
    const local=(d-extensionM)/4;
    const cell=clamp(local,0,rows.length-1),i=Math.floor(cell),j=Math.min(rows.length-1,i+1);
    const fade=(1-smooth(clamp(Math.abs(local-cell)/6,0,1)))*(k?1-(s.bay?.blend??0):1);
    return {x:s.axis+side*(s[key]+(k?-.02:.32)+mix(rows[i][k],rows[j][k],cell-i)/1000*fade)};
  }
  return {at,railAt};
}
