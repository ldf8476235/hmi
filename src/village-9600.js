import * as T from 'three';
import {courtyardHouses} from './courtyard-houses.js';
import {villagePoint as point,ground,scale,rotation,blocks,ordinate,streets,boundary,orchards,insidePlot} from './village-9600-plan.js';
import {villageGround} from './village-9600-ground.js';

// The brighter patches in the reference are individual roofs, not a global
// random tint. Keep each in its local parcel when changing driving direction.
const red=0xc25643,blue=0x435d88,silver=0xbac4c3;
const roofAnchors=[
  [553,328,red],[654,209,red],[667,270,red],[767,225,red],[826,275,red],
  [844,398,red],[1102,68,red],[1221,-58,red],[1219,-220,red],[1211,-279,red],
  [1291,229,red],[1678,302,red],[1485,332,blue],[1603,-10,blue],[738,-18,blue],
  [489,107,silver],[657,109,silver],[926,223,silver],[996,228,silver],
  [1196,405,silver],[1195,100,silver],[1634,109,silver]
];
const clay=[0xb57d55,0xb78562,0xb37850,0xa77154,0xa7876e,0x96826d,0xb78c6d,0x9d7754];
const sheet=[0x425e8e,0x587395,0x405879,0x4f6869,0x5677a1,0x627778,0x75796f,0x817e75,0xa79f90];

function distanceToStreet(s,t){
  let min=Infinity;
  for(const [width,path] of streets){
    for(let i=1;i<path.length;i++){
      const [u,v]=path[i-1],du=path[i][0]-u,dv=path[i][1]-v;
      const k=T.MathUtils.clamp(((s-u)*du+(t-v)*dv)/(du*du+dv*dv),0,1);
      const x=s-u-k*du,y=t-v-k*dv;
      min=Math.min(min,Math.sqrt(x*x+y*y)-width*.5);
    }
  }
  return min;
}

function parcelLayout(plot,tree,contact){
  let seq=0;
  function house(u,v,width,depth,seed,tile,wing,tilt=0){
    plot({u,v,width,depth,angle:-Math.PI/2+tilt,seed,tile,wing,gate:seed%3===0?-1:1});
    const [x,z]=point(u-depth*.27,v);
    contact.stamp(x,z,depth*scale*.65,width*scale*.64,145);
  }
  for(const [top,bottom,divisions,rows=1] of blocks){
    for(let i=1;i<divisions.length;i++){
      const l=divisions[i-1],r=divisions[i],s=(l+r)/2;
      const upper=Math.max(ordinate(top,l),ordinate(top,r))+7.8;
      const lower=Math.min(ordinate(bottom,l),ordinate(bottom,r))-7.8;
      const span=(lower-upper)/rows;
      const inset=1.1+((i*13+l)%5)*.33;
      for(let row=0;row<rows;row++){
        const id=++seq,t=upper+(row+.5)*span;
        const depth=r-l-inset*2;
        if((s>1080&&s<1158&&t>100&&t<171)||(s>1133&&s<1186&&t<0&&t> -115))continue;
        const tilePick=(l+row*19+id*23)%clay.length;
        const wingPick=(id*29+row*7+r)%sheet.length;
        let tile=clay[tilePick],wing=sheet[wingPick];
        if((id*17+row)%9===0)tile=sheet[(id+1)%sheet.length];
        if((id*11+l)%7===0)wing=clay[(id+5)%clay.length];
        for(const [u,v,color] of roofAnchors){
          if(u<l||u>=r||Math.abs(v-t)>span/2+3)continue;
          if(u<s||color===red)tile=color;
          else wing=color;
        }
        // Keep shoulder lanes clear at the two stepped ends of the village.
        if(!insidePlot(s,t,boundary)||distanceToStreet(s,t)<6)continue;
        const width=span-1.4;
        const tilt=(s<958?.029:-.019)+.013*Math.sin(id*29.38);
        house(s,t,width,depth,id,tile,wing,tilt);
        if(depth>36&&width>28&&id%4===1){
          tree(s+depth*.09,t+width*.04,3.5+(id%3)*.41,.77);
        }
      }
    }
  }
  // Detached roofs north of the through lane, plus the blue-roof compound
  // with a central court where the two lengths of the eastern lane offset.
  for(const [u,v,w,d,tile,wing] of [
    [392,-173,38,39,blue,0x596c89],[375,-51,29,28,0xb4896d,blue],
    [652,-96,38,42,blue,blue],[756,-103,40,35,0xb8ad94,0x6d8981],
    [793,-100,39,34,0x425887,blue],[851,-111,59,38,0xba8764,0x738367],
    [900,-112,61,47,0xaf8867,0x677994],[942,-111,56,31,0x9b8467,blue],
    [1270,187,60,29,0xa07a5d,red],[1380,197,75,29,0xb98669,blue]
  ])house(u,v,w,d,++seq,tile,wing);
  house(1330,193,72,66,++seq,blue,0x3a557a);
}

function villageTrees(sites,software){
  let state=624301;
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  const grow=(s,t,h,w)=>sites.push([s,t,h,w]);
  // The orchard rows have a different bearing to the adjacent village.
  for(const [i,poly] of orchards.entries()){
    const xs=poly.map(q=>q[0]),ys=poly.map(q=>q[1]);
    const first=Math.min(...xs),last=Math.max(...xs),top=Math.min(...ys),end=Math.max(...ys);
    const spacing=software?19:i===0?14:12.4;
    for(let j=0,t=top;t<end;t+=spacing,j++){
      for(let s=first-spacing*4;s<last+spacing*4;s+=spacing){
        const a=s+(t-top)*[.19,-.08,.045][i]+(rand()-.5)*2;
        const b=t+(rand()-.5)*2;
        if(insidePlot(a,b,poly)&&distanceToStreet(a,b)>6&&rand()>.055){
          grow(a,b,3.5+rand()*1.95,.93+rand()*.29);
        }
      }
    }
  }
  for(const [u,v,r,count] of [[945,139,17,6],[1114,135,22,11],[1164,-65,20,8],
    [1362,-232,27,10],[1557,-195,13,4],[1687,191,18,7],[575,401,13,4],
    [1404,452,15,5],[1722,160,16,6],[625,-92,9,3],[719,-88,10,3]]){
    for(let n=0;n<count;n++){
      const angle=n*2.4,rr=r*Math.sqrt(n/count);
      const x=u+rr*Math.cos(angle),z=v+rr*Math.sin(angle);
      if(distanceToStreet(x,z)>4)grow(x,z,4.8+rand()*4.4,.75+rand()*.35);
    }
  }
  for(let i=0;i<boundary.length;i++){
    const [x,y]=boundary[i],[u,v]=boundary[(i+1)%boundary.length];
    const count=Math.floor(Math.hypot(u-x,v-y)/14);
    for(let j=0;j<count;j++){
      if(rand()<.44)continue;
      const k=(j+rand()*.6)/count,s=x+(u-x)*k,t=y+(v-y)*k;
      if(distanceToStreet(s,t)>6)grow(s,t,4.3+rand()*4,.74+rand()*.29);
    }
  }
}

export function buildVillage9600(scene,batches,maps,treeAsset,windowLight,contact,software){
  const district=new T.Group();
  district.name='g18-east-9600-courtyards';
  scene.add(district);
  const sites=[];
  const {plot,finish}=courtyardHouses({scene:district,batches,maps,windowLight,ground,scale,point,rotation,software});
  parcelLayout(plot,(...args)=>sites.push(args),contact);
  villageTrees(sites,software);
  villageGround(district,maps,sites,software);
  finish();
  const [cx,cz]=point(809,666);
  const trees=treeAsset.mesh(sites.length,new T.Vector3(cx,0,cz));
  const obj=new T.Object3D(),tint=new T.Color();
  sites.forEach(([s,t,h,w],i)=>{
    const [x,z]=point(s,t);
    contact.stamp(x,z,h*.8,h*.8,105,{rx:1.55+h*.25,rz:1.55+h*.25});
    obj.position.set(x,insidePlot(s,t,boundary)?ground:-1.98,z);
    obj.scale.set(h*w,h,h*w);
    obj.rotation.y=i*2.39996;
    obj.updateMatrix();trees.setMatrixAt(i,obj.matrix);
    trees.setColorAt(i,tint.setHex(0xaab78f).multiplyScalar(.84+.21*Math.sin(i*16.91)));
  });
  district.add(trees);
}
