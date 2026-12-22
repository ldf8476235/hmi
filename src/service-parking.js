import * as T from 'three';
import {exteriorFinish} from './surface-climate.js';

// A repeatable strip of cells with fine aluminium joints. The mip chain keeps
// the seams quiet from the motorway; only the larger rack gaps have geometry.
function panelMap(){
  const w=128,h=256,rgba=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    const rail=x%32===0||y%32===0;
    const tint=rail?38:((x>>5)*5+(y>>5)*7)%9;
    rgba[i]=27+tint;
    rgba[i+1]=51+tint;
    rgba[i+2]=50+tint;
    rgba[i+3]=255;
  }
  const map=new T.DataTexture(rgba,w,h);
  map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=true;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.anisotropy=2;
  map.needsUpdate=true;
  return map;
}

// All ground dimensions and anchors are in the supplied 1564 × 1592 image.
// The host converts these to metres and batches instances by geometry/material.
export function buildServiceParking({add,scale,ground,quality,textures,box,tree}){
  const surface=(color,kind,extra={})=>{
    const material=new T.MeshStandardMaterial({color,roughness:.82,...extra});
    return exteriorFinish(material,textures.climate,kind);
  };
  const panel=surface(0xffffff,'roof',{map:panelMap(),metalness:.21,roughness:.42});
  const steel=new T.MeshStandardMaterial({color:0x9da9a6,roughness:.57,metalness:.4});
  const pavement=surface(0xffffff,'paving',{polygonOffset:true,polygonOffsetFactor:-1});
  const paint=surface(0xffffff,'paving',{polygonOffset:true,polygonOffsetFactor:-2});
  const shrubs=surface(0x718455,'grass');
  const body=surface(0xffffff,'roof',{metalness:.22,roughness:.44});
  const glass=new T.MeshStandardMaterial({color:0x28373f,roughness:.27,metalness:.26});
  const flat=new T.PlaneGeometry().rotateX(-Math.PI/2);
  const white=0xd9d9cb,cream=0xd0c9b6,yellow=0xd6b362;
  const cars=[0xd2d5d1,0xe2e0d7,0x3c4449,0x9ca8aa,0x697887,0x8f5448,0x343837];
  const rand=(i,j)=>T.MathUtils.euclideanModulo(Math.sin(i*34.29+j*71.61)*19871.55,1);
  function local(u,v,angle){
    const c=Math.cos(angle),s=Math.sin(angle);
    return (x,z)=>[u+c*x-s*z,v+s*x+c*z];
  }
  const line=(point,w,l,angle,color=white)=>add(paint,...point,w,l,ground+.058,1,angle,color,flat);
  const path=(point,w,l,angle,color=cream)=>add(pavement,...point,w,l,ground+.025,1,angle,color,flat);

  // One independent rack per transverse band, including the cantilevered
  // members, edge trim and feet. The two sides have different spans and axes.
  function canopy(u,v,w,length,angle,rows,columns){
    const at=local(u,v,angle);
    const pitch=length/rows,span=w/columns;
    const canopyY=ground+4.65;
    path([u,v],w-.9,length-.8,angle,0x353e40);
    for(let row=0;row<rows;row++){
      const z=(row+.5)*pitch-length/2;
      for(let col=0;col<columns;col++){
        const x=(col+.5)*span-w/2;
        const tint=[0xf3f7f4,0xe4ede9,0xfcfcfc,0xe3ece8][(col+3*row)%4];
        add(panel,...at(x,z),span-.22,pitch-1.3,canopyY,.22,angle,tint);
      }
      for(const side of [-1,1]){
        add(steel,...at(0,z+side*(pitch/2-.71)),w,.24,canopyY-.10,.27,angle);
        add(steel,...at(0,z+side*7.5),w-.7,.58,canopyY-.29,.36,angle);
      }
      for(let k=0;k<=columns;k++){
        const x=(k/columns-.5)*(w-4);
        add(steel,...at(x,z),.54,pitch-2,canopyY-.59,.31,angle);
        for(const side of [-1,1]){
          const p=at(x,z+side*7.5);
          add(steel,...p,.59,.59,ground+2.03,4.1,angle);
          if(!quality.lite)add(pavement,...p,1.3,1.3,ground+.27,.54,angle,0x949889,box);
        }
      }
    }
  }
  canopy(376.5,785.5,100,333,.039,10,6);
  canopy(1245,983.5,67,399,-.235,12,4);

  // Cars are fixed props. Keep the silhouette, belt line and roof separate so
  // a whole parking area shares a handful of instanced batches.
  function car(point,angle,seed){
    const color=cars[seed%cars.length],suv=seed%5===0;
    const l=(suv?4.58:4.42)/scale,w=(suv?1.88:1.79)/scale;
    const at=local(...point,angle);
    add(glass,...point,l*.88,w*.95,ground+.19,.33,angle);
    add(body,...point,l,w,ground+.65,.79,angle,color);
    add(glass,...at(-l*.035,0),l*(suv?.74:.64),w*.92,ground+1.16,suv?.64:.52,angle);
    add(body,...at(-l*.05,0),l*(suv?.66:.53),w*.88,ground+(suv?1.51:1.43),.13,angle,color);
  }
  function island(point,width,depth,angle,height){
    add(pavement,...point,width,depth,ground+.087,.17,angle,0xb3b4a7);
    add(shrubs,...point,width-.67,depth-.67,ground+.19,.15,angle);
    tree(...point,height);
  }
  function arrow(point,angle){
    const at=local(...point,angle);
    line(at(-.8,0),4.5,.49,angle);
    for(const side of [-1,1])line(at(.75,side*.69),2.18,.49,angle-side*.70);
  }

  // One bank of stalls. Local +X runs down the aisle, ±Z into each stall.
  function aisle(u,v,length,angle,seed){
    const count=Math.floor((length-3.4)/5.64);
    const pitch=(length-3.4)/count,half=count*pitch/2;
    const at=local(u,v,angle);
    for(const side of [-1,1]){
      line(at(0,side*14.2),half*2,.31,angle);
      for(let i=0;i<=count;i++){
        const x=-half+i*pitch;
        line(at(x,side*9.4),.28,9.7,angle);
        if(i===count||rand(i+seed,seed+side)>(quality.lite?.075:.145))continue;
        const k=seed*67+i*37+side*13;
        car(at(x+pitch/2,side*9.36),angle+side*Math.PI/2,k);
      }
    }
    const forward=seed%2?angle:angle+Math.PI;
    arrow(at(0,0),forward);
    for(const side of [-1,1])for(let x=10;x<half-3;x+=14)line(at(side*x,0),4.2,.29,angle,yellow);
  }

  // Three separate western courts. The two pale cross aisles remain clear.
  const westAngle=.045;
  for(const [u,v,l,index] of [[665,655,131,0],[658,788,78,1],[653,928,148,2]]){
    const at=local(u,v,westAngle);
    for(let i=-1;i<=1;i++)aisle(...at(i*32,0),l,Math.PI/2+westAngle,10+index*3+i);
    for(const x of [-48,-16,16,48]){
      const count=Math.floor(l/17);
      for(let i=0;i<count;i++){
        const p=at(x,((i+.5)/count-.5)*l);
        island(p,3.1,l/count-1.05,westAngle,3.3+rand(i+x,index)*1.9);
      }
    }
  }
  path([650,737],128,14.8,westAngle);
  path([648,838],129,13,westAngle);

  // On the eastern side the service road and the garden diverge. Fit the
  // length of each slanted bank to this wedge instead of filling a rectangle.
  const eastAngle=-.225;
  for(let row=0;row<9;row++){
    const v=905+row*33+(row>=4?8:0);
    const left=959+.036*(v-900),right=1007+.233*(v-881);
    const u=(left+right)/2,l=right-left;
    const at=local(u,v,eastAngle);
    aisle(u,v,l-3,eastAngle,30+row);
    const n=Math.max(2,Math.floor(l/17));
    for(let k=0;k<n;k++){
      const x=((k+.5)/n-.5)*l;
      island(at(x,-16.35),l/n-1.2,3.05,eastAngle,3.2+rand(k,row)*1.55);
    }
    if(row===8)for(let k=0;k<n;k++){
      island(at(((k+.5)/n-.5)*l,15.8),l/n-1.2,2.9,eastAngle,3.5);
    }
  }
  path([1003,1023],79,6.3,eastAngle);
}
