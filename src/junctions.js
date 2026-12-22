import data from './data/g18-junctions.json';
import serviceAccess from './data/guan-south-access.json';
import {worldPoint,stations,direction,northAngle,lengthM,roadSection,baseOppositeX} from './section.js';

// The packed map uses centimetres east/north of a common WGS84 origin.
export const unpack=([e,n])=>worldPoint([116.1+e/8630000,39.17+n/11110000]);
const clamp=t=>Math.max(0,Math.min(1,t));
// Surface ramps sit 22 cm above the -2 m plain. A grade extrapolated
// backwards from a bridge must not turn an approach into a trench.
const flatRampY=-1.78;
const cell=(x,z)=>Math.floor(x/32)+65536*Math.floor(z/32);
const tiles=new Map();
const extra=[new Float32Array(Math.ceil(lengthM)+1),new Float32Array(Math.ceil(lengthM)+1)];
const openings=extra.map(row=>new Uint8Array(row.length));
const outerPaint=extra.map(row=>new Float32Array(row.length));
const sideIndex=side=>side>0?1:0;
function station(z,extend=false){
  let lo=0,hi=stations.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(stations[mid].along < -z)lo=mid;else hi=mid;
  }
  const a=stations[lo],b=stations[hi];
  const t=(-z-a.along)/(b.along-a.along);
  return a.metre+(b.metre-a.metre)*(extend?t:clamp(t));
}

// Match the mainline's material coordinates where the two meshes meet.
export function pavementFrame(x,z){
  const d=station(z,true),a=roadSection(d,1),b=roadSection(d,-1);
  const side=x>(a.axis+b.axis)/2?1:-1;
  const s=side>0?a:b;
  const lateral=side*(x-s.axis);
  const edge=rampOpening(d,side)?s.outside+.30:s.outerLine+(s.auxiliary??0);
  const lane=-8.4+15.99*(lateral-s.inside)/(edge-s.inside);
  return [(x-a.axis+9.17)/4,d/4,Math.max(7.59,lane)];
}
for(const [name,line] of data.auxiliary){
  const row=extra[Number(name===direction)];
  let prev;
  for(const p of line){
    // Keep out-of-range samples outside the scene. Clamping both
    // ends of a remote link would dump its width at a single endpoint.
    const d=station(unpack(p)[1],true),w=p[2]/100;
    if(prev){
      const first=Math.max(0,Math.ceil(Math.min(d,prev.d)));
      const last=Math.min(Math.floor(lengthM),Math.floor(Math.max(d,prev.d)));
      for(let m=first;m<=last;m++){
        row[m]=Math.max(row[m],prev.w+(w-prev.w)*(m-prev.d)/(d-prev.d||1));
      }
    }
    prev={d,w};
  }
}
// Ease discontinuities at survey link boundaries over a longitudinal taper.
// Keep the full width at the start of an adjoining ramp.
const tapers=extra.map(row=>{
  const width=row.slice();
  for(let i=1;i<width.length;i++)width[i]=Math.max(width[i],width[i-1]-.085);
  for(let i=width.length-2;i>=0;i--)width[i]=Math.max(width[i],width[i+1]-.085);
  return width;
});
const fitted=tapers.map(row=>row.slice());
const joins=[[],[]];
export function auxiliaryWidth(d,side){
  const row=fitted[sideIndex(side)],i=Math.floor(d),t=d-i;
  return (row[i]||0)*(1-t)+(row[i+1]||0)*t;
}
export function rampOpening(d,side){
  return !!openings[sideIndex(side)][Math.round(d)];
}

// The measured outside stripe takes over from the generated auxiliary lane
// edge at a fork. Ignore a crossing on another deck, even at identical X/Z.
function paintOffset([x,y,z],heightAt){
  const d=station(z);
  if(Math.abs(y-heightAt(d))>.65)return null;
  const a=roadSection(d,1),b=roadSection(d,-1);
  const side=x>(a.axis+b.axis)/2?1:-1,s=side>0?a:b;
  const offset=side*(x-s.axis)-s.outerLine;
  return offset>=-1&&offset<14?{d,side,offset}:null;
}
function measuredEdge(d,side){
  return outerPaint[sideIndex(side)][Math.round(d)]||0;
}
// Fit the auxiliary lane to the *end* of the surveyed stripe. At wide
// splits that stripe can lie considerably beyond a normal lane width.
function fitJoin(a,b,heightAt){
  const end=paintOffset(a,heightAt),next=paintOffset(b,heightAt);
  if(!end||!next||next.side!==end.side||end.offset<2.5)return;
  const {d,side,offset}=end,sign=Math.sign(next.d-d);
  const slope=(next.offset-offset)/Math.abs(next.d-d);
  if(!sign||Math.abs(slope)>.20)return;
  const index=sideIndex(side),raw=extra[index],row=fitted[index];
  if(!(raw[Math.round(d-sign*5)]>1.5)||raw[Math.round(d+sign*5)]>0)return;
  const list=joins[index];
  if(list.some(j=>Math.abs(j.d-d)<4))return;
  list.push({d,sign,x:a[0]});
  // Ease into the actual tangent. The deck then retreats under the
  // branching pavement, without carrying a second painted edge with it.
  for(let m=Math.max(0,Math.floor(d-80));m<=Math.min(row.length-1,d+80);m++){
    const s=(m-d)*sign;
    const u=clamp(1-Math.abs(s)/(s<0?76:68));
    const weight=u*u*(3-2*u);
    const target=Math.max(0,offset+slope*s);
    const from=s<0?tapers[index][m]:0;
    row[m]=from+(target-from)*weight;
  }
}
export function stripeJoin(from,to,side){
  return joins[sideIndex(side)].find(j=>j.d>=from&&j.d<to);
}
export function auxiliaryStripe(d,side,width){
  if(width<.05)return null;
  const join=joins[sideIndex(side)].find(j=>Math.abs(j.d-d)<76);
  if(join)return (d-join.d)*join.sign>0?null:width;
  return measuredEdge(d,side)>2?null:width;
}
// The inner ramp stripe starts at the nose of the fork. End the shared
// dashed boundary there, independently of the width of the paved shoulder.
function fitNose(a,b,heightAt){
  const p=paintOffset(a,heightAt),q=paintOffset(b,heightAt);
  if(!p||!q||p.side!==q.side||Math.abs(p.offset)>.65||q.offset<=p.offset)return;
  for(const join of joins[sideIndex(p.side)]){
    const travel=(p.d-join.d)*join.sign;
    if(travel<0||travel>40||(q.d-p.d)*join.sign<=0)continue;
    if(!join.nose||travel<join.nose.travel)join.nose={travel,d:p.d};
  }
}
export function dividerDash(d,side,base){
  for(const j of joins[sideIndex(side)]){
    if(!j.nose)continue;
    const travel=(d-j.d)*j.sign;
    if(travel>=-4&&travel<=72)return travel<j.nose.travel?1:0;
  }
  return base;
}
export function rampPaintPoint(point,heightAt){
  const p=paintOffset(point,heightAt);
  if(!p||p.offset>1.3)return point;
  const near=joins[sideIndex(p.side)].some(j=>j.nose&&Math.abs(j.nose.d-p.d)<32);
  if(!near)return point;
  const u=clamp((p.offset-.18)/1.12);
  return [point[0]-p.side*p.offset*(1-u*u*(3-2*u)),point[1],point[2]];
}
export function rampStripeVisible(point,heightAt){
  const p=paintOffset(point,heightAt);
  if(!p)return true;
  // The shared lane divider is drawn once by the main deck.
  return p.offset>.16;
}

// Use the physical side of the road, not the route a branch eventually joins.
// Both carriageways share the longitudinal coordinate, but not the same axis.
function outsideEdge([x,y,z],heightAt){
  const d=station(z);
  if(Math.abs(y-heightAt(d))>1.1)return null; // separate bridge deck
  const a=roadSection(d,1),b=roadSection(d,-1);
  const side=x>(a.axis+b.axis)/2?1:-1;
  const s=side>0?a:b;
  return {d,side,gap:side*(x-s.axis)-s.outside};
}

export function refreshRampOpenings(heightAt){
  for(const row of openings)row.fill(0);
  for(const row of outerPaint)row.fill(0);
  for(const [i,row] of fitted.entries()){
    row.set(tapers[i]);
    joins[i].length=0;
  }
  for(const {link,surface} of junctions){
    for(const [type,,path] of link.lines){
      if(type!==3||path.length<2)continue;
      fitJoin(surface(unpack(path[0])),surface(unpack(path[1])),heightAt);
      fitJoin(surface(unpack(path.at(-1))),surface(unpack(path.at(-2))),heightAt);
    }
  }
  for(const {vertices,link,surface} of junctions){
    for(const point of vertices){
      const edge=outsideEdge(point,heightAt);
      if(!edge||edge.gap>5||edge.gap< -8)continue;
      const row=openings[sideIndex(edge.side)],m=Math.round(edge.d);
      // Leave room for the last 4 m beam and its end treatment beyond the taper.
      row.fill(1,Math.max(0,m-16),m+17);
    }
    for(const [type,,path] of link.lines){
      if(type!==3)continue;
      if(path.length>1){
        fitNose(surface(unpack(path[0])),surface(unpack(path[1])),heightAt);
        fitNose(surface(unpack(path.at(-1))),surface(unpack(path.at(-2))),heightAt);
      }
      let prev;
      for(const pt of path){
        const edge=paintOffset(surface(unpack(pt)),heightAt);
        if(edge&&prev&&edge.side===prev.side){
          const row=outerPaint[sideIndex(edge.side)];
          const lo=Math.ceil(Math.min(prev.d,edge.d)),hi=Math.max(prev.d,edge.d);
          for(let i=lo;i<=hi;i++){
            const t=(i-prev.d)/(edge.d-prev.d||1);
            row[i]=Math.max(row[i],prev.offset+(edge.offset-prev.offset)*t);
          }
        }
        prev=edge;
      }
    }
  }
}

export function insideMerge(point,heightAt){
  const edge=outsideEdge(point,heightAt);
  return edge&&edge.gap<4&&rampOpening(edge.d,edge.side);
}

export const junctions=[...data.links,...serviceAccess].map(link=>{
  const points=link.path.map(unpack);
  const side=link.dir===direction?1:-1;
  const segments=[];
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],dx=points[i][0]-x,dz=points[i][1]-z;
    const len2=dx*dx+dz*dz;
    if(!len2)continue;
    const start=link.path[i-1],end=link.path[i];
    segments.push({x,z,dx,dz,len2,yaw:Math.atan2(-dx,-dz),
      startGrade:start[3],endGrade:end[3],
      base:link.path[i-1][2]/100,rise:(link.path[i][2]-link.path[i-1][2])/100});
  }
  function closest(x,z){
    let best=Infinity,result;
    for(const s of segments){
      const u=x-s.x,v=z-s.z,t=clamp((u*s.dx+v*s.dz)/s.len2);
      const d=(u-s.dx*t)**2+(v-s.dz*t)**2;
      if(d>=best)continue;
      best=d;
      result={yaw:s.yaw,floor:s.base+t*s.rise,distance:Math.sqrt(d),
        grade:link.service?(s.startGrade+t*(s.endGrade-s.startGrade))/1000:null};
    }
    return result;
  }
  return {type:'motorway_link',survey:true,points,side,closest,link};
});

// Both rendering and live fixes use the same graded triangles, including flyovers.
export function prepareJunctions(nearestRoadHeight){
  for(const road of junctions){
    const {link,closest}=road;
    road.surface=([x,z])=>{
      const {height,gap}=nearestRoadHeight([x,z]);
      const {floor,grade}=closest(x,z);
      // Service roads descend from the main deck to the existing level yards.
      if(link.service)return [x,flatRampY+grade*(height-.018-flatRampY),z];
      // Both carriageways have their own approach. Measuring only from
      // the active axis lowered the opposite ramp into its mainline deck.
      const localGap=Math.min(gap,Math.abs(x-baseOppositeX(station(z))));
      return [x,Math.max(flatRampY,floor,height-.018-Math.max(0,localGap-29)*.045),z];
    };
    const points=road.vertices=link.vertices.map(p=>road.surface(unpack(p)));
    for(let i=0;i<link.faces.length;i+=3){
      const a=points[link.faces[i]],b=points[link.faces[i+1]],c=points[link.faces[i+2]];
      const tri={a,b,c,road};
      const left=Math.floor(Math.min(a[0],b[0],c[0])/32),right=Math.floor(Math.max(a[0],b[0],c[0])/32);
      const top=Math.floor(Math.min(a[2],b[2],c[2])/32),bottom=Math.floor(Math.max(a[2],b[2],c[2])/32);
      for(let j=left;j<=right;j++)for(let k=top;k<=bottom;k++){
        const key=j+65536*k;
        if(!tiles.has(key))tiles.set(key,[]);
        tiles.get(key).push(tri);
      }
    }
  }
}

export function nearServiceRoad(x,z,clearance=0){
  return nearJunctionRoad(x,z,clearance,true);
}

function edgeFraction(a,b,x,z){
  const dx=b[0]-a[0],dz=b[2]-a[2],length=dx*dx+dz*dz;
  return length?clamp(((x-a[0])*dx+(z-a[2])*dz)/length):0;
}

// Use the real pavement triangles at curves, forks and flared entrances.
export function nearJunctionRoad(x,z,clearance=0,serviceOnly=false){
  const limit=clearance*clearance;
  const cross=(a,b)=>(b[0]-a[0])*(z-a[2])-(b[2]-a[2])*(x-a[0]);
  const withinEdge=(a,b)=>{
    const dx=b[0]-a[0],dz=b[2]-a[2],t=edgeFraction(a,b,x,z);
    return (x-a[0]-t*dx)**2+(z-a[2]-t*dz)**2<=limit;
  };
  for(let i=Math.floor((x-clearance)/32);i<=Math.floor((x+clearance)/32);i++){
    for(let j=Math.floor((z-clearance)/32);j<=Math.floor((z+clearance)/32);j++){
      for(const {a,b,c,road} of tiles.get(i+65536*j)??[]){
        if(serviceOnly&&!road.link.service)continue;
        const ab=cross(a,b),bc=cross(b,c),ca=cross(c,a);
        const area=ab+bc+ca;
        if(Math.abs(area)>1e-8&&((ab>=0&&bc>=0&&ca>=0)||(ab<=0&&bc<=0&&ca<=0)))return true;
        if(clearance&&(withinEdge(a,b)||withinEdge(b,c)||withinEdge(c,a)))return true;
      }
    }
  }
  return false;
}

// Buildings have rotated footprints: checking only the centre misses roofs
// and courtyards straddling a flared ramp or toll-plaza edge.
export function junctionOverlapsLot({x,z,c,s,w,d},margin=0){
  const width=w+margin,depth=d+margin;
  const rx=Math.abs(c)*width+Math.abs(s)*depth;
  const rz=Math.abs(s)*width+Math.abs(c)*depth;
  const local=([px,,pz])=>[(px-x)*c-(pz-z)*s,(px-x)*s+(pz-z)*c];
  for(let i=Math.floor((x-rx)/32);i<=Math.floor((x+rx)/32);i++){
    for(let j=Math.floor((z-rz)/32);j<=Math.floor((z+rz)/32);j++){
      for(const {a,b,c:third} of tiles.get(i+65536*j)??[]){
        const pts=[local(a),local(b),local(third)];
        const [[ax,az],[bx,bz],[cx,cz]]=pts;
        if(Math.abs((bx-ax)*(cz-az)-(bz-az)*(cx-ax))<1e-8)continue;
        const separated=(nx,nz)=>{
          const projected=pts.map(([u,v])=>u*nx+v*nz);
          const bound=width*Math.abs(nx)+depth*Math.abs(nz);
          return Math.min(...projected)>bound||Math.max(...projected)<-bound;
        };
        if(separated(1,0)||separated(0,1))continue;
        if(separated(az-bz,bx-ax)||separated(bz-cz,cx-bx)||separated(cz-az,ax-cx))continue;
        return true;
      }
    }
  }
  return false;
}

// Sample height without differentiating the mesh. Adjacent triangles can
// share an edge and still have very different normals on a curved ramp.
function deckAt(x,z,reported,previousHeight){
  const nearby=tiles.get(cell(x,z));
  if(!nearby)return null;
  let best=Infinity,result=null;
  for(const {a,b,c,road} of nearby){
    const ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2];
    const det=ux*vz-uz*vx;
    if(Math.abs(det)<1e-8)continue;
    const u=((x-a[0])*vz-(z-a[2])*vx)/det,v=((z-a[2])*ux-(x-a[0])*uz)/det;
    if(u<-.00001||v<-.00001||u+v>1.00001)continue;
    const y=a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]);
    const axis=road.closest(x,z);
    const alignment=reported===null?1:Math.cos(reported-axis.yaw);
    if(alignment<.4)continue;
    const score=(1-alignment)*10+axis.distance*.05+Math.abs(y-(previousHeight??y));
    if(score>=best)continue;
    best=score;
    result={yaw:reported??axis.yaw,side:road.side,rampY:y,alignment,axisYaw:axis.yaw};
  }
  return result;
}

// Use the nearest aligned edge only for the deck elevation and tangent.
// The vehicle itself stays at the original x/z, even outside the triangle.
function adjacentDeck(x,z,yaw,previousHeight,margin,minAlignment){
  let best=Infinity,result=null;
  for(let i=Math.floor((x-margin)/32);i<=Math.floor((x+margin)/32);i++){
    for(let j=Math.floor((z-margin)/32);j<=Math.floor((z+margin)/32);j++){
      for(const {a,b,c,road} of tiles.get(i+65536*j)??[]){
        for(const [p,q] of [[a,b],[b,c],[c,a]]){
          const t=edgeFraction(p,q,x,z);
          const px=p[0]+t*(q[0]-p[0]),pz=p[2]+t*(q[2]-p[2]);
          const gap=Math.hypot(x-px,z-pz);
          if(gap>margin||gap>=best)continue;
          const axis=road.closest(px,pz),alignment=Math.cos(yaw-axis.yaw);
          if(alignment<minAlignment)continue;
          const rampY=p[1]+t*(q[1]-p[1]);
          const score=gap+(1-alignment)*10+Math.abs(rampY-(previousHeight??rampY));
          if(score>=best)continue;
          best=score;
          result={yaw,side:road.side,rampY,alignment,axisYaw:axis.yaw,px,pz};
        }
      }
    }
  }
  return result;
}

export function rampAt(x,z,heading,previousHeight,tolerance=null){
  const reported=Number.isFinite(heading)&&heading>=0&&heading<360?northAngle-heading*Math.PI/180:null;
  let deck=deckAt(x,z,reported,previousHeight);
  if(!deck&&tolerance&&reported!==null){
    deck=adjacentDeck(x,z,reported,previousHeight,tolerance.margin,tolerance.minAlignment);
  }
  if(!deck)return null;
  const dx=-Math.sin(deck.yaw),dz=-Math.cos(deck.yaw);
  // Fit a longitudinal slope through the actual contact point. At the
  // end of a ramp only use samples that are still on this level.
  let rise=0,span=0;
  for(const offset of [-4,-2,2,4]){
    const sample=deckAt((deck.px??x)+dx*offset,(deck.pz??z)+dz*offset,deck.yaw,deck.rampY);
    if(!sample||sample.side!==deck.side||sample.alignment<.8)continue;
    const dy=sample.rampY-deck.rampY;
    if(Math.abs(dy)>.12*Math.abs(offset))continue;
    rise+=offset*dy;
    span+=offset*offset;
  }
  return {...deck,position:station(z),rampPitch:span?Math.atan(rise/span):0};
}
