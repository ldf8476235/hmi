import {ways,nearestRoadHeight} from './corridor-network.js';
import {motorwayEdges,followsMainline,mainlineStart,mainlineEnd} from './mainline-envelope.js';
import {forward} from './section.js';

const widths={motorway:19, motorway_link:6.9,trunk:9.5,secondary:7.2,tertiary:6.3,residential:4.5,
  unclassified:4.2,service:7.1,river:13,canal:5};
const grid=32;
export const deckThickness=.42;
export const groundY=-2.04;
const withinMainlineRange=z=>z<=-forward(mainlineStart)&&z>=-forward(mainlineEnd);
function mainlineOccupied(x,z,margin=0){
  if(!withinMainlineRange(z))return false;
  const [l,r]=motorwayEdges(z);
  return x>=l-margin&&x<=r+margin;
}

function groundRoadIndex(){
  const data=new Map();
  for(const f of ways){
    if(f.g18||f.bridge||!widths[f.type])continue;
    for(let i=1;i<f.points.length;i++){
      const [x,z]=f.points[i-1],[u,v]=f.points[i];
      const dx=u-x,dz=v-z,ll=dx*dx+dz*dz;
      if(ll<.01)continue;
      const pavedHalf=widths[f.type]*.5;
      const s={x,z,dx,dz,ll,pavedHalf};
      const pad=pavedHalf+4;
      for(let a=Math.floor((Math.min(x,u)-pad)/grid);a<=Math.floor((Math.max(x,u)+pad)/grid);a++){
        for(let b=Math.floor((Math.min(z,v)-pad)/grid);b<=Math.floor((Math.max(z,v)+pad)/grid);b++){
          const key=a+','+b;
          if(!data.has(key))data.set(key,[]);
          data.get(key).push(s);
        }
      }
    }
  }
  return data;
}
export function makeBridgeClearance(){
  const roads=groundRoadIndex();
  const clashes=(x,z,radius,overMainline)=>{
    const margin=radius+1.15;
    if(overMainline&&mainlineOccupied(x,z,margin))return true;
    const cell=roads.get(Math.floor(x/grid)+','+Math.floor(z/grid))??[];
    for(const seg of cell){
      const t=Math.max(0,Math.min(1,((x-seg.x)*seg.dx+(z-seg.z)*seg.dz)/seg.ll));
      if(Math.hypot(x-seg.x-t*seg.dx,z-seg.z-t*seg.dz)<seg.pavedHalf+margin)return true;
    }
    return false;
  };
  return {clashes};
}
export const bridgeClearance=makeBridgeClearance();

function track(points){
  const parts=[];let length=0;
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],dx=points[i][0]-x,dz=points[i][1]-z;
    const span=Math.hypot(dx,dz);
    if(span<.01)continue;
    parts.push({x,z,dx,dz,span,begin:length});length+=span;
  }
  const point=d=>{
    const p=parts.find(q=>d<=q.begin+q.span)??parts.at(-1);
    if(!p)return [points[0]?.[0]??0,points[0]?.[1]??0,0];
    const t=Math.max(0,Math.min(1,(d-p.begin)/p.span));
    return [p.x+p.dx*t,p.z+p.dz*t,-Math.atan2(p.dx,-p.dz)];
  };
  return {length,point};
}

export function mappedBridgePlan(f,clearance=bridgeClearance){
  const width=widths[f.type]??5, points=f.points, span=track(points);
  const alongside=f.type==='motorway_link'&&followsMainline(points);
  let height=4.9,overDeck=false;
  if(!alongside){
    const n=Math.max(1,Math.ceil(span.length/2));
    for(let j=0;j<=n;j++){
      const [x,z]=span.point(j*span.length/n);
      if(mainlineOccupied(x,z,width*.55)){
        height=Math.max(height,nearestRoadHeight([x,z]).height+4.76+deckThickness);
        overDeck=true;
      }
    }
  }
  const feet=[];
  if(alongside||span.length<6)return {height,feet,alongside,overDeck};
  // Search along the deck, moving each nominal support to the nearest clear spot.
  // Skip a support rather than place it in moving traffic, including the median.
  const cols=Math.max(2,Math.ceil(span.length/29));
  const w=1.15,l=Math.max(1.45,width*.33),radius=Math.hypot(w,l)/2;
  const base=groundY, top=height-deckThickness;
  const placed=[];
  for(let i=0;i<cols;i++){
    const want=(i+.5)*span.length/cols;
    for(let k=0;k<34;k++){
      const shift=k===0?0:(k%2?1:-1)*Math.ceil(k/2)*1.5;
      const d=want+shift;
      if(d<2.2||d>span.length-2.2||placed.some(q=>Math.abs(q-d)<9))continue;
      const [x,z,angle]=span.point(d);
      if(clearance.clashes(x,z,radius,true))continue;
      placed.push(d);feet.push([x,(top+base)/2,z,w,top-base,l,angle]);break;
    }
  }
  return {height,feet,alongside,overDeck};
}

export function motorwayPier(x,z,y,angle,clearance=bridgeClearance){
  const w=1.5,l=2.3;
  if(clearance.clashes(x,z,Math.hypot(w,l)/2,false))return [];
  const top=y-.64;
  return [[x,(top+groundY)/2,z,w,top-groundY,l,angle],
    [x,y-.47,z,13.9,.34,2.5,angle]];
}
