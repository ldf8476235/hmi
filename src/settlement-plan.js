import plans from './data/g18-settlements.json';
import {worldPoint,northAngle,lengthM,stations} from './section.js';
import {ways} from './corridor-network.js';
import {junctionOverlapsLot} from './junctions.js';
import {motorwayEdges} from './mainline-envelope.js';
import {withinServiceArea} from './service-plan.js';
import {withinVillage} from './village-9600-plan.js';

// All coordinates use the same WGS84 origin per block in either travel
// direction. Local offsets, sizes and eave heights are packed in decimetres.
// Bearing is clockwise from east in the north-up satellite view.
const kind={y:'yard',s:'shed',w:'workshop',b:'block'};
const palette={
  T:[0xa77654,0x9d7056,0xb48563,0x95634b,0xac8367],
  R:[0xb85b4b,0xa94d3e,0xc26d57,0xc4564a,0xb36d54],
  B:[0x435e83,0x46689b,0x506d85,0x3b557b,0x546c95],
  W:[0xbfc2bc,0xb4c2c5,0xaea99d,0xbbb6a8,0xcfcabf],
  D:[0x455b5b,0x596261,0x5e6964,0x586878,0x47686a],
  G:[0x85817b,0x887b6a,0x756e64,0x727778,0x897e72]
};
const roadRadius={
  motorway_link:6,secondary:5.3,trunk:6.5,tertiary:4.2,unclassified:3.1,
  service:3.1,residential:3.1,track:2.3,river:10,canal:4.4
};
const hash=(ix,iz)=>ix+iz*65536;
const cell=x=>Math.floor(x/40);
function index(){
  const cells=new Map();
  return {
    put(obj,r){
      for(let i=cell(obj.x-r);i<=cell(obj.x+r);i++)for(let j=cell(obj.z-r);j<=cell(obj.z+r);j++){
        const k=hash(i,j);
        if(!cells.has(k))cells.set(k,[]);
        cells.get(k).push(obj);
      }
    },
    get(x,z){return cells.get(hash(cell(x),cell(z)))??[];}
  };
}

function rectangle(x,z,width,depth,angle){
  return {x,z,c:Math.cos(angle),s:Math.sin(angle),w:width*.5,d:depth*.5};
}

// Separating axes for oriented lots and road strips. The long axes of two
// neighbouring areas may diverge, even when they share a village boundary.
function overlaps(a,b){
  const x=b.x-a.x,z=b.z-a.z;
  const c=Math.abs(a.c*b.c+a.s*b.s),s=Math.abs(a.s*b.c-a.c*b.s);
  return Math.abs(x*a.c-z*a.s)<a.w+b.w*c+b.d*s&&
         Math.abs(x*a.s+z*a.c)<a.d+b.w*s+b.d*c&&
         Math.abs(x*b.c-z*b.s)<b.w+a.w*c+a.d*s&&
         Math.abs(x*b.s+z*b.c)<b.d+a.w*s+a.d*c;
}
function putStrip(grid,a,b,halfWidth,pad){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  if(length<.01)return;
  const n=Math.ceil(length/48),angle=-Math.atan2(dz,dx);
  for(let k=0;k<n;k++){
    const t=(k+.5)/n;
    const strip=rectangle(a[0]+dx*t,a[1]+dz*t,length/n+.24,halfWidth*2,angle);
    grid.put(strip,Math.hypot(strip.w,strip.d)+pad);
  }
}
function roadIndex(){
  const grid=index();
  for(const way of ways){
    const radius=roadRadius[way.type];
    if(!radius||way.g18)continue;
    for(let i=1;i<way.points.length;i++){
      const a=way.points[i-1],b=way.points[i];
      if(Math.min(a[1],b[1])>1850||Math.max(a[1],b[1])< -lengthM-1850)continue;
      putStrip(grid,a,b,radius,20);
    }
  }
  return grid;
}
function reserved(x,z,pad){
  if(withinVillage(x,z,true)||withinServiceArea(x,z))return true;
  if(z< -lengthM-320||z>130)return false;
  const [a,b]=motorwayEdges(z);
  return x>a-9-pad&&x<b+9+pad;
}
function fit(origin,bearing){
  const [x,z]=worldPoint(origin);
  const angle=northAngle-bearing*Math.PI/180;
  const c=Math.cos(angle)*.1,s=Math.sin(angle)*.1;
  return {angle,at:(u,v)=>[x+u*c+v*s,z-u*s+v*c]};
}

// Named scene links are stable across revisions of the individual court rows.
const highlights={
  'ramp-zhang':{center:[116.15329,39.16365],width:1050,depth:1280},
  'ramp-ma':{center:[116.25265,39.17942],width:1060,depth:730},
  'ramp-east':{center:[116.28586,39.18515],width:1490,depth:1190},
  'ramp-west':{center:[116.10235,39.17204],width:1010,depth:480},
  zhang:{center:[116.11747,39.16518],width:666,depth:613},
  middle:{center:[116.17573,39.16629],width:781,depth:830},
  bend:{center:[116.21469,39.17072],width:677,depth:700},
  ma:{center:[116.24802,39.18674],width:1010,depth:800}
};
export function settlementFocus(name){
  if(!Object.hasOwn(highlights,name))return null;
  const {center,width,depth}=highlights[name];
  const [x,z]=worldPoint(center);
  let nearest=Infinity,station=0;
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1],b=stations[i];
    const dx=b.x-a.x,dz=a.along-b.along;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z+a.along)*dz)/(dx*dx+dz*dz||1)));
    const gap=(x-a.x-t*dx)**2+(z+a.along-t*dz)**2;
    if(gap<nearest){nearest=gap;station=a.metre+t*(b.metre-a.metre);}
  }
  return {x,z,width,depth,station:Math.round(station)};
}

export function settlementPlan(){
  const roads=roadIndex(),occupied=index(),parcels=[],lanes=[],groves=[];
  for(const {id,origin,bearing,lots,lanes:streets,green} of plans){
    const {angle,at}=fit(origin,bearing);
    for(const [u,v,w,d,h,code] of lots){
      const [x,z]=at(u,v);
      const width=w*.1,depth=d*.1;
      const rect=rectangle(x,z,width,depth,angle);
      const radius=Math.hypot(rect.w,rect.d);
      if(reserved(x,z,radius)||roads.get(x,z).some(o=>overlaps(rect,o)))continue;
      if(junctionOverlapsLot(rect,.65)||occupied.get(x,z).some(o=>overlaps(rect,o)))continue;
      occupied.put(rect,radius+20);
      // Stable per-plot seed, independent of clipping and direction.
      const seed=(Math.imul(u,73856093)^Math.imul(v,19349663)^Math.imul(id,83492791))>>>0;
      parcels.push({x,z,angle,width,depth,height:h*.1,kind:kind[code[0]],region:id,
        seed,style:seed%7,tile:palette[code[1]][seed%5],wing:palette[code[2]][(seed>>>5)%5]});
    }
    for(const [u,v,endU,endV,w] of streets){
      const points=[at(u,v),at(endU,endV)];
      if(points.some(([x,z])=>withinServiceArea(x,z)||withinVillage(x,z,true)))continue;
      const width=w*.1;
      lanes.push({points,width});
    }
    for(const [u,v] of green)groves.push(at(u,v));
  }
  for(const lane of lanes)putStrip(occupied,lane.points[0],lane.points[1],lane.width*.5,5);
  function plantedSpace(x,z,margin=1.1){
    for(const o of occupied.get(x,z)){
      const dx=x-o.x,dz=z-o.z;
      if(Math.abs(dx*o.c-dz*o.s)<o.w+margin&&Math.abs(dx*o.s+dz*o.c)<o.d+margin)return false;
    }
    return true;
  }
  const gardens=groves.filter(([x,z])=>!reserved(x,z,4)&&plantedSpace(x,z,4)&&
    !roads.get(x,z).some(o=>overlaps(rectangle(x,z,8,8,0),o)));
  return {parcels,lanes,gardens,plantedSpace};
}
