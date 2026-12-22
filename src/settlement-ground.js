import * as T from 'three';
import {ways} from './corridor-network.js';
import {motorwayEdges} from './mainline-envelope.js';
import {exteriorFinish} from './surface-climate.js';

// Existing roads sit at -1.89 m, courtyard walls start at -1.885 m.
const pavingY=-1.895,toeY=-2.015;
const links={residential:4.5,unclassified:4.2,service:3.9,tertiary:6.3,secondary:7.2,trunk:9.5};
const protectedSpans={motorway_link:5.7,river:10.3,canal:4.2};
const clamp=T.MathUtils.clamp;

// Only consulted while building the static meshes. Each query visits one bin.
function spatialIndex(){
  const cells=new Map(),index=x=>Math.floor(x/48),key=(x,z)=>x+z*65536;
  return {
    put(x,z,u,v,r,entry){
      for(let i=index(Math.min(x,u)-r);i<=index(Math.max(x,u)+r);i++){
        for(let j=index(Math.min(z,v)-r);j<=index(Math.max(z,v)+r);j++){
          const id=key(i,j);
          if(!cells.has(id))cells.set(id,[]);
          cells.get(id).push(entry);
        }
      }
    },
    near(x,z){return cells.get(key(index(x),index(z)))??[];}
  };
}

function forSegments(points,visit){
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[a,b]=points[i];
    const dx=a-x,dz=b-z,len=Math.hypot(dx,dz);
    if(len>.05)visit({x,z,dx:dx/len,dz:dz/len,len});
  }
}
function nearest(segment,x,z){
  const t=clamp((x-segment.x)*segment.dx+(z-segment.z)*segment.dz,0,segment.len);
  return [segment.x+t*segment.dx,segment.z+t*segment.dz];
}

function parcelSurface(maps){
  const mat=new T.MeshStandardMaterial({map:maps.gravel,vertexColors:true,roughness:.95});
  mat.customProgramCacheKey=()=>'settlement-aggregate-1';
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 grains=texture2D(map,vMapUv).rgb;
      float dust=texture2D(map,mat2(.15,.17,-.17,.15)*vMapUv).g;
      diffuseColor.rgb*=clamp(.66+1.16*grains+.46*dust,.70,1.29);
    `);
  };
  return exteriorFinish(mat,maps.climate,'paving');
}

export function buildSettlementGround({scene,parcels,maps,software,lanes=[]}){
  const obstacles=spatialIndex(),streets=spatialIndex(),lots=spatialIndex();
  const batches=new Map();
  const earth=new T.Color(0x8a775e),edge=new T.Color(0x665b43);
  const worn=new T.Color(0xab9d86),concrete=new T.Color(0xbbb6a9);
  function batch(x,z){
    const key=Math.floor(x/640)+Math.floor(z/640)*65536;
    if(!batches.has(key))batches.set(key,{xyz:[],colors:[],uv:[],indices:[]});
    return batches.get(key);
  }
  function vertex(data,x,y,z,color,tone=1){
    data.xyz.push(x,y,z);
    data.uv.push(x/4.8,z/4.8);
    data.colors.push(color.r*tone,color.g*tone,color.b*tone);
  }
  function indexSegment(grid,segment,width,existing=false){
    const {x,z,dx,dz,len}=segment;
    grid.put(x,z,x+dx*len,z+dz*len,width+16,{...segment,half:width,existing});
  }
  for(const way of ways){
    if(way.g18)continue;
    const avoid=protectedSpans[way.type],width=links[way.type];
    if(!avoid&&!width)continue;
    forSegments(way.points,segment=>{
      if(avoid||way.bridge)indexSegment(obstacles,segment,avoid??width/2+1);
      else indexSegment(streets,segment,width/2,true);
    });
  }
  function protectedAt(x,z,margin){
    const [lo,hi]=motorwayEdges(z);
    if(x>lo-8-margin&&x<hi+8+margin)return true;
    for(const seg of obstacles.near(x,z)){
      const [a,b]=nearest(seg,x,z);
      if((x-a)**2+(z-b)**2<(seg.half+margin)**2)return true;
    }
    return false;
  }

  // A shallow, irregular apron closes the step from the courtyard to the
  // existing agricultural terrain. Keep open plots and gardens between lots.
  const gates=[];
  for(const parcel of parcels){
    const {x,z,angle,width,depth,seed}=parcel;
    const c=Math.cos(angle),s=Math.sin(angle),w=width/2,d=depth/2;
    const lot={x,z,c,s,w,d};
    lots.put(x,z,x,z,Math.hypot(w,d)+3,lot);
    const data=batch(x,z),k=data.xyz.length/3;
    const tone=.91+.085*Math.cos(seed*13.72);
    const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
    for(const [a,b] of corners){
      const rear=b<0&&parcel.kind==='yard';
      vertex(data,x+a*w*c+b*d*s,pavingY,z-a*w*s+b*d*c,earth,tone*(rear?.75:1));
    }
    data.indices.push(k,k+1,k+2,k,k+2,k+3);
    for(const [a,b] of corners){
      const blend=.5+.5*Math.sin(seed*4.16+a*2.87+b*.8);
      const r=.34+blend*.62,run=b>0?1.36+blend*.64:r*.75;
      let u=x+a*(w+r)*c+b*(d+run)*s,v=z-a*(w+r)*s+b*(d+run)*c;
      if(protectedAt(u,v,.35)){
        u=x+a*w*c+b*d*s;
        v=z-a*w*s+b*d*c;
      }
      vertex(data,u,toeY,v,edge,.85+blend*.26);
    }
    for(let i=0;i<4;i++){
      const a=k+i,b=k+(i+1)%4;
      data.indices.push(a,a+4,b+4,a,b+4,b);
    }
    const gate=(seed%3===0?-1:1)*Math.max(0,w-2.7);
    gates.push({lot,x:x+gate*c+d*s,z:z-gate*s+d*c});
  }
  function occupied(x,z,margin,except){
    return lots.near(x,z).some(lot=>{
      if(lot===except)return false;
      const dx=x-lot.x,dz=z-lot.z;
      return Math.abs(dx*lot.c-dz*lot.s)<lot.w+margin&&Math.abs(dx*lot.s+dz*lot.c)<lot.d+margin;
    });
  }

  // Four vertices per cross-section: worn shoulders slope into the field.
  function ribbon(data,x,z,nx,nz,half,lip,y,color,connect){
    const k=data.xyz.length/3;
    for(const t of [-half-lip,-half,half,half+lip]){
      const outer=Math.abs(t)>half;
      vertex(data,x+nx*t,outer?toeY:y,z+nz*t,outer?earth:color);
    }
    if(connect)for(let i=0;i<3;i++){
      const a=k-4+i;
      data.indices.push(a,a+1,a+5,a,a+5,a+4);
    }
  }
  for(const {points,width} of lanes){
    const half=width/2,lip=clamp(width*.15,.37,.84);
    const color=width<3.7?worn:concrete;
    const segments=[];
    forSegments(points,segment=>segments.push(segment));
    for(const [i,seg] of segments.entries()){
      const {x,z,dx,dz,len}=seg;
      const count=Math.ceil(len/(software?7:5)),step=len/count;
      // Use the same miter for both ends of a bend. Cap acute turns.
      const joint=other=>{
        if(!other)return [-dz,dx];
        const m=Math.max(1.1,1+dx*other.dx+dz*other.dz);
        return [-(dz+other.dz)/m,(dx+other.dx)/m];
      };
      const first=joint(segments[i-1]),last=joint(segments[i+1]);
      let previous=null;
      for(let j=0;j<count;j++){
        const r=(j+.5)*step,u=x+dx*r,v=z+dz*r;
        const block=protectedAt(u,v,Math.hypot(half+lip,step/2))||
          occupied(u,v,half*.75)||streets.near(u,v).some(other=>{
            if(!other.existing)return false;
            const [a,b]=nearest(other,u,v);
            const parallel=Math.abs(dx*other.dx+dz*other.dz)>.87;
            const gap=other.half+(parallel?half:-step*.45);
            return gap>0&&(u-a)**2+(v-b)**2<gap*gap;
          });
        if(block){previous=null;continue;}
        const data=batch(u,v),a=x+dx*j*step,b=z+dz*j*step;
        if(data!==previous)ribbon(data,a,b,...(j?[-dz,dx]:first),half,lip,pavingY,color,false);
        ribbon(data,a+dx*step,b+dz*step,...(j===count-1?last:[-dz,dx]),half,lip,pavingY,color,true);
        previous=data;
        indexSegment(streets,{x:a,z:b,dx,dz,len:step},half);
      }
    }
  }

  // Connect only gates that face a nearby, known lane. Never draw a shortcut
  // across another yard, a ramp or the banks of the mapped waterways.
  for(const {lot,x,z} of gates){
    let best=null;
    for(const seg of streets.near(x,z)){
      const [a,b]=nearest(seg,x,z),dx=a-x,dz=b-z;
      const distance=Math.hypot(dx,dz),length=distance-seg.half;
      if(length<.3||length>7.5||(best&&length>=best.length)||dx*lot.s+dz*lot.c<distance*.71)continue;
      best={dx:dx/distance,dz:dz/distance,length};
    }
    if(!best)continue;
    const {dx,dz,length}=best;
    const half=Math.min(lot.w*.45,1.34),lip=.33;
    let clear=true;
    for(let t=0;t<=length;t+=.85){
      const a=x+t*dx,b=z+t*dz;
      if(protectedAt(a,b,half+lip)||occupied(a,b,half+lip,lot)){clear=false;break;}
    }
    if(!clear)continue;
    const data=batch(x,z);
    ribbon(data,x,z,-dz,dx,half,lip,pavingY,worn,false);
    ribbon(data,x+dx*(length+.14),z+dz*(length+.14),-dz,dx,half+.24,lip,pavingY-.012,worn,true);
  }

  const material=parcelSurface(maps);
  for(const {xyz,uv,colors,indices} of batches.values()){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,material);
    mesh.name='settlement-courts-and-lanes';
    scene.add(mesh);
  }
}
