import * as T from 'three';
import {safeBankSection} from './farm-relief.js';
import {ways,atJunction,onBridge} from './corridor-network.js';
import {withinServiceArea} from './service-area.js';
import {withinVillage} from './village-9600-plan.js';
import {motorwayEdges} from './mainline-envelope.js';
import {roadCurve} from './road-curve.js';
import {stations} from './section.js';

const widths=[-4600,-2100,-1220,-720,-390,-120,75,250,430,670,960,1430,2240,4600];
const clamp=T.MathUtils.clamp, mix=T.MathUtils.lerp, smooth=T.MathUtils.smoothstep;
const n=(a,b)=>{const q=Math.sin(a*127.1+b*311.7)*43758.5453;return q-Math.floor(q);};

export function makeAlignment(data){
  const align=data.map(row=>row.slice()).sort((a,b)=>a[0]-b[0]);
  return d=>{
    let lo=0,hi=align.length-1;
    while(hi-lo>1){const m=(hi+lo)>>1;if(align[m][0]<d)lo=m;else hi=m;}
    const [a,x]=align[lo],[b,y]=align[hi];
    return mix(x,y,clamp((d-a)/Math.max(.001,b-a),0,1));
  };
}
function edge(i,d){
  const x=widths[i];
  if(i===0||i===widths.length-1)return x;
  return x+(27+(i%4)*8)*Math.sin(d*.0027+i*2.23)+11*Math.sin(d*.0071+i)+2.4*Math.sin(d*.043+i*.8)+.9*Math.sin(d*.097+i*3);
}
const dirtyWays=new Set(['motorway_link','service','tertiary','trunk','residential','river','canal','unclassified','secondary','track']);
function wayMask(settlements){
  const cells=new Set();
  for(const way of ways){
    if(way.g18||!dirtyWays.has(way.type))continue;
    for(let i=1;i<way.points.length;i++){
      const [x,z]=way.points[i-1],[u,v]=way.points[i];
      const steps=Math.max(1,Math.ceil(Math.hypot(u-x,v-z)/8));
      for(let j=0;j<=steps;j++){
        const a=Math.floor(mix(x,u,j/steps)/12),b=Math.floor(mix(z,v,j/steps)/12);
        for(let p=-1;p<=1;p++)for(let q=-1;q<=1;q++)cells.add((a+p)+','+(b+q));
      }
    }
  }
  return (x,z)=>!cells.has(Math.floor(x/12)+','+Math.floor(z/12))&&settlements.plantedSpace(x,z,3.5);
}

export function buildFullLandscape(scene,treeAsset,project,mats,{length,contact,settlements,east,west}){
  const from=-1080,to=Math.ceil((length+1080)/12)*12;
  const motorway=makeAlignment(east), opposite=makeAlignment(west);
  // Raise only the far horizon: mainline, exits, settlements and near fields keep their level.
  function ground(x,d){
    const fringe=Math.min(Math.abs(x-motorway(d)),Math.abs(x-opposite(d)));
    const fade=smooth(d,from,from+425)*(1-smooth(d,to-425,to))*smooth(fringe,1230,2300);
    const roll=Math.pow(.5+.5*Math.sin(x*.0025+d*.0022),1.8)*33+
      Math.pow(.5+.5*Math.cos(x*.0044-d*.0028),2.4)*17;
    return -2+fade*roll;
  }
  const [field,stubble,tilled,green,soil,margin]=mats;
  const matIndex=[field,stubble,tilled,green,soil,margin], layers=new Map(), trees=new Map();
  const allowed=wayMask(settlements), up=new T.Color(),obj=new T.Object3D();
  const berms=new Map(),relief=new T.Group();
  relief.name='ultra-farm-bank-detail';
  relief.visible=false;
  scene.add(relief);
  const bankMaterial=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  function ridgeRow(i,at,a,b,seed,crosswise){
    const steps=Math.ceil((b-a)/(crosswise?14:9));
    const foot=.37+.26*n(seed,i+9);
    for(let j=0;j<steps;j++){
      const start=mix(a,b,j/steps),end=mix(a,b,(j+1)/steps),mid=(start+end)/2;
      const locate=t=>crosswise?[t,at]:[edge(i+1,t)-at,t];
      const samples=[start,mid,end].map(t=>{
        const [x,d]=locate(t),[worldX,worldZ]=project(x,d),[left,right]=motorwayEdges(worldZ);
        return {x,d,worldX,worldZ,left,right};
      });
      if(samples.some(({x,d})=>Math.min(Math.abs(x-motorway(d)),Math.abs(x-opposite(d)))>690))continue;
      if(!safeBankSection(samples,[motorway,opposite],(x,z)=>allowed(x,z)&&!withinServiceArea(x,z)&&!withinVillage(x,z)))continue;
      const {worldX,worldZ}=samples[1], cx=Math.floor(worldX/175)*175+87.5, cz=Math.floor(worldZ/175)*175+87.5;
      const key=cx+','+cz;
      if(!berms.has(key))berms.set(key,{cx,cz,xyz:[],colors:[],indices:[]});
      const {xyz,colors,indices}=berms.get(key),base=xyz.length/3;
      for(const [k,t] of [start,end].entries()){
        const [x,d]=locate(t);
        const taper=j===0&&k===0||j===steps-1&&k===1?.48:1;
        const height=(.11+.085*n(seed,j+k*.13))*taper;
        for(const [side,level] of [[-1,0],[-.31,.87],[.22,1],[1,0]]){
          const X=x+(crosswise?0:side*foot), D=d+(crosswise?side*foot:0);
          const [wx,wz]=project(X,D);
          xyz.push(wx-cx,ground(X,D)-.022+level*height,wz-cz);
          const color=up.setHex(level>.1?0x937a4e:0x776442).multiplyScalar(.84+.27*n(seed+side,t));
          colors.push(color.r,color.g,color.b);
        }
      }
      for(let k=0;k<3;k++){
        const s=base+k;
        if(crosswise)indices.push(s,s+1,s+4,s+1,s+5,s+4);
        else indices.push(s,s+4,s+1,s+1,s+4,s+5);
      }
    }
  }
  const treesPalette=[0x92a08c,0xadb79c,0xc0bc9e,0x8b9b85,0xa2b184,0xc5be93];
  function strip(index,i,d0,d1,left,right,angle,shade,phase,softness=0){
    const k=index+':'+Math.floor((d0-from)/1040)+':'+Math.floor(i/3);
    if(!layers.has(k))layers.set(k,{index,xyz:[],uv:[],colors:[],edgeUV:[],ids:[]});
    const {xyz,uv,colors,edgeUV,ids}=layers.get(k);
    const c=Math.cos(angle),s=Math.sin(angle);
    const rows=Math.max(1,Math.round((d1-d0)/12));
    const cols=Math.max(1,Math.ceil((right-left)*(widths[i+1]-widths[i])/(i>1&&i<11?29:83)));
    const start=xyz.length/3;
    for(let v=0;v<=rows;v++){
      const t=v/rows;
      for(let j=0;j<=cols;j++){
        const u=mix(left,right,j/cols);
        const warp = d=>{
          const taper=Math.min(1,(d-from)/20,(to-d)/20);
          return taper*Math.sin(u*Math.PI)*(
            2.65*Math.sin(u*6+i*1.29+d*.019)+1.92*Math.sin(u*12+d*.032));
        };
        const d=mix(d0+warp(d0),d1+warp(d1),t);
        const x=mix(edge(i,d),edge(i+1,d),u);
        const rowWidth=(edge(i+1,d)-edge(i,d))*(right-left);
        edgeUV.push(j/cols*rowWidth,v/rows*(d1-d0),rowWidth,d1-d0,softness);

        const [wx,wz]=project(x,d);
        xyz.push(wx,ground(x,d),wz);
        uv.push((x*c+d*s)/4.2+phase,(d*c-x*s)/4.2+phase*.37);
        const tint=shade*(.96+.08*n(x*.07,d*.014));
        colors.push(tint,tint,tint);
        if(j&&v){
          const z=start+v*(cols+1)+j;
          ids.push(z-cols-2,z-cols-1,z-1,z-1,z-cols-1,z);
        }
      }
    }
  }
  function plant(wx,wz,y,wide,h,angle,color,shape){
    const size=132,ix=Math.floor(wx/size),iz=Math.floor(wz/size),key=ix+','+iz;
    if(!trees.has(key))trees.set(key,{cx:(ix+.5)*size,cz:(iz+.5)*size,items:[]});
    const radius=2.1+h*wide*.50;
    contact.stamp(wx,wz,radius,radius,112,{rx:1.55+h*wide*.26,rz:1.55+h*shape*.26,angle});
    trees.get(key).items.push([wx,y,wz,wide,h,angle,color,shape]);
  }
  // Satellite-visible orchard pockets share the surrounding field tree batches.
  for(const [x,z] of settlements.gardens){
    const count=2+Math.floor(n(x,z)*3);
    for(let i=0;i<count;i++){
      const a=x+Math.cos(i*2.4)*3.6,b=z+Math.sin(i*2.4)*3.6;
      if(!allowed(a,b))continue;
      const h=3.4+n(a,b)*3.5;
      plant(a,b,-2,.78+n(b,a)*.28,h,n(i,a)*6.28,treesPalette[i],.90+n(a,i)*.20);
    }
  }
  function tree(x,d,wide,serial){
    const ax=motorway(d), bx=opposite(d);
    const lo=Math.min(ax,bx), hi=Math.max(ax,bx), margin=51;
    if((x>lo-margin&&x<hi+margin)||d<from+64||d>to-58)return;
    if(Math.min(Math.abs(x-ax),Math.abs(x-bx))>1400&&n(d,x)<.39)return;
    const [wx,wz]=project(x,d);
    if(!allowed(wx,wz)||withinServiceArea(wx,wz)||withinVillage(wx,wz))return;
    const r=n(serial,d);
    const h=3.0+r*r*8.2;
    plant(wx,wz,ground(x,d),wide*(.78+n(d,serial)*.4),h,r*6.28,
      treesPalette[Math.floor(n(serial+12,x)*treesPalette.length)],.72+n(d*.55,serial+8)*.57);
  }
  // Breaks between planted runs open views to the fields and settlements.
  // Use the common eastbound alignment for both views and the surveyed edge
  // of the current road to keep the toe, ditches and bridge approaches clear.
  const stationAt=roadCurve(stations,p=>p.along,p=>p.metre);
  for(const side of [-1,1]){
    for(let run=0,start=12;start<length;run++){
      const band=n(run+47,side);
      const end=Math.min(length,start+48+band*112);
      const spacing=5.4+n(run,side+22)*2.7;
      const tall=n(run+12,side-1)>.44;
      const inset=24+n(run+9,side+33)*10;
      const height=tall?9.7+band*2.2:6.2+band*1.7;
      const width=tall?.60:.91;
      for(let row=0;row<2;row++){
        if(row&&band<.54)continue;
        for(let j=0;j*spacing<end-start;j++){
          const d=start+(j+.5*row)*spacing+1.8*(n(start,j+row*29)-.5);
          if(n(d+33,side)<(row?.39:.10))continue;
          const edge=side>0?Math.max(motorway(d),opposite(d)):Math.min(motorway(d),opposite(d));
          const offset=inset+row*6.2+(n(d,run)-.5)*2.1+Math.sin(.022*d+run)*1.4;
          const [x,z]=project(edge+side*offset,d);
          if(!allowed(x,z)||withinServiceArea(x,z)||withinVillage(x,z))continue;
          const [left,right]=motorwayEdges(z);
          if(x>left-11.4&&x<right+11.4)continue;
          const station=stationAt(-z);
          if(onBridge(station)||atJunction(station))continue;
          const h=height*(.81+.33*n(d+51,run))*(row?.78:1);
          const tint=treesPalette[Math.floor(n(run*17+side,j+row*9)*treesPalette.length)];
          plant(x,z,-2,width*(.86+.27*n(j+10,start)),h,n(d,91+side)*6.28,tint,.80+.37*n(d,side));
        }
      }
      start=end+54+157*n(run*11+73,side+3);
    }
  }
  for(let i=0;i<widths.length-1;i++){
    let d=from,j=0;
    while(d<to){
      const a=d;
      const raw=7+Math.floor(n(i+33,j)*20);
      d=Math.min(to,a+raw*12);
      const terrain=Math.abs(edge(i,(a+d)/2)-motorway((a+d)/2));
      const far=smooth(terrain,950,2400);
      const idx=n(i,j+13), kind=idx<.35?0:idx<.60?3:idx<.88?1:2;
      const shade=(.75+.26*n(i+28,j+1))*(1-.11*far);
      const angle=n(i+51,j)<.46?(n(i,j)*.26-.13):1.57+(n(i,j)*.24-.12);
      const fraction=clamp((2.7+n(j,i)*6)/(widths[i+1]-widths[i]),.004,.056);
      const cut=Math.max(a+1,d-(2+n(i+1,j)*3));
      // Full-width continuous ground; these three strips share their boundaries.
      strip(kind,i,a,cut,0,1-fraction,angle,shade,n(i,j)*11,.82+n(j,i+23)*.18);
      strip(5,i,a,cut,1-fraction,1,0,.89+n(j,i)*.12,0,1.3);
      const track=n(j+21,i)<.54;
      if(terrain<880&&i>1&&i<widths.length-2){
        const inset=fraction*(widths[i+1]-widths[i]);
        ridgeRow(i,inset*.55,a+3,cut-2.8,i*151+j,false);
        if(!track&&n(i+17,j)>.36)ridgeRow(i,cut+1.15,edge(i,cut)+5,edge(i+1,cut)-5,i*817+j,true);
      }
      strip(track?4:5,i,cut,d,0,1,0,.88,0,track?2:1.3);
      if(i>1&&i<widths.length-2){
        for(let t=a+6;t<cut;t+=3.9+n(i,t)*5.2){
          const canopy=.57+.28*Math.sin(t*.081+i*2)+.15*Math.sin(t*.24);
          const line=edge(i+1,t)-fraction*(widths[i+1]-widths[i])*.48+(n(t,i+19)-.5)*4.8;
          if(n(t,i)<canopy*.97)tree(line,t,1.04+n(t,i+52)*.52,i);
        }
        if(n(i+13,j)>.41){
          const left=edge(i,cut),right=edge(i+1,cut);
          for(let x=left+12;x<right-8;x+=5+n(j,x)*8){
            if(n(i,x)>.23&&n(i+7,x)>=.48)tree(x,cut+1+(n(x,j)-.5)*7,1.12,i+j+37);
          }
        }
      }
      j++;
    }
  }
  for(const {index,xyz,uv,colors,edgeUV,ids} of layers.values()){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.setAttribute('parcelEdge',new T.Float32BufferAttribute(edgeUV.flatMap((v,i)=>i%5===4?[]:[v]),4));
    g.setAttribute('parcelKind',new T.Float32BufferAttribute(edgeUV.filter((v,i)=>i%5===4),1));
    g.setIndex(ids);g.computeVertexNormals();
    const mesh=new T.Mesh(g,matIndex[index]);mesh.receiveShadow=true;scene.add(mesh);
  }
  for(const {cx,cz,xyz,colors,indices} of berms.values()){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh=new T.Mesh(geometry,bankMaterial);
    mesh.receiveShadow=true;
    const lod=new T.LOD();
    lod.position.set(cx,0,cz);
    lod.addLevel(mesh,0);
    lod.addLevel(new T.Group(),260,.075);
    relief.add(lod);
  }
  const warm=new T.Color(0xc9c998);
  for(const {cx,cz,items} of trees.values()){
    const root=new T.LOD();root.position.set(cx,0,cz);root.userData.roadsideDetail=true;
    root.userData.roadsideTreeBatch=true;
    const mesh=treeAsset.mesh(items.length);
    items.forEach(([x,y,z,wide,h,a,color,shape],j)=>{
      obj.position.set(x-cx,y,z-cz);
      obj.scale.set(h*wide,h,h*wide*shape);
      obj.rotation.set(0,a,0);
      obj.updateMatrix();mesh.setMatrixAt(j,obj.matrix);
      mesh.setColorAt(j,up.setHex(color).lerp(warm,.22));
    });
    // Keep the far visibility limit; the same billboards are used up close.
    root.addLevel(mesh,0);
    root.addLevel(new T.Group(),1850,.10);
    scene.add(root);
  }
  return relief;
}
