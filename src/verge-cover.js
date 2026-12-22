import * as T from 'three';
import {forward,lateral,lengthM,roadSection} from './section.js';
import {roadHeight,onBridge,atJunction,ways} from './corridor-network.js';
import {bankHeight} from './embankment-profile.js';
import {withinServiceArea} from './service-area.js';
import {withinVillage} from './village-9600-plan.js';

function scrubGeometry(){
  const positions=[],colors=[];
  // Irregular mats of short grass with taller seed stems at the edges.
  const blades=26;
  for (let i=0;i<blades;i++) {
    const angle=i*2.39996, s=Math.sin(angle), c=Math.cos(angle);
    const radius=.04+.43*Math.sqrt((i+.5)/blades);
    const x=c*radius, z=s*radius;
    const seed=i%6===0;
    const h=(seed?.29:.105)+.14*(.5+.5*Math.sin(i*17.3)), w=seed?.008:.015+.008*(i%3);
    const lean=.04+.085*(.5+.5*Math.cos(i*7.1));
    const left=[x-w*s,0,z+w*c], right=[x+w*s,0,z-w*c];
    const a=[x+c*lean*.42-w*s*.52,h*.74,z+s*lean*.42+w*c*.52];
    const b=[x+c*lean*.42+w*s*.52,h*.74,z+s*lean*.42-w*c*.52];
    const tip=[x+c*lean,h,z+s*lean];
    positions.push(...left,...right,...a,...a,...right,...b,...a,...b,...tip);
    const root=[.045,.054,.023], mid=[.146,.175,.064];
    const end=seed?[.34,.287,.122]:[.21,.224,.097];
    colors.push(...root,...root,...mid,...mid,...root,...mid,...mid,...mid,...end);
    if(seed){
      const crown=[.40,.333,.16];
      positions.push(tip[0]-.015*s,h,tip[2]+.015*c,tip[0]+.015*s,h,tip[2]-.015*c,
        tip[0]+.045*c,h+.09,tip[2]+.045*s);
      colors.push(...end,...end,...crown);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const normals=new Float32Array(positions.length);
  for(let i=1;i<normals.length;i+=3)normals[i]=1;
  g.setAttribute('normal',new T.BufferAttribute(normals,3));return g;
}

export function vergeCover(scene,treeAsset,plantedSpace){
  const tufts=scrubGeometry(),pebble=new T.IcosahedronGeometry(1,0);
  const grass=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),rock=new T.MeshLambertMaterial({color:0x867b66});
  grass.color=treeAsset.grassTint;
  grass.onBeforeCompile = shader => {
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 tuftCentre=(modelViewMatrix*instanceMatrix[3]).xyz;
      transformed.y*=1.-smoothstep(54.,91.,-tuftCentre.z);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  const dummy=new T.Object3D();
  const skip=new Map();
  // Keep the near-ground details out of mapped junctions, access roads and water.
  for(const way of ways){
    if(way.g18 || !['motorway_link','service','tertiary','trunk','residential','river','canal','unclassified','secondary'].includes(way.type))continue;
    for(let i=1;i<way.points.length;i++){
      const [x,z]=way.points[i-1],[u,v]=way.points[i],n=Math.max(1,Math.ceil(Math.hypot(x-u,z-v)/6));
      for(let j=0;j<=n;j++){
        const xx=Math.floor((x+(u-x)*j/n)/8),zz=Math.floor((z+(v-z)*j/n)/8);
        for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)skip.set((xx+a)+','+(zz+b),1);
      }
    }
  }
  const allowed=(x,z)=>!skip.has(Math.floor(x/8)+','+Math.floor(z/8));
  let seed=601;
  function rand(){seed=16807*seed%2147483647;return seed/2147483647;}
  for(let start=0;start<lengthM;start+=56){
    const ref=start+28, group=new T.Group(), cx=lateral(ref),cz=-forward(ref);
    const vegetation=[],stones=[];
    // Distribute clumps in colonies along the toe, with earth showing between them.
    for(let i=0;i<96;i++){
      const centreD=start+rand()*56, side=i%2?1:-1;
      const crest=i%3===0;
      const centreOffset=crest?.45+rand()*.7:1.2+Math.pow(rand(),1.8)*21;
      const count=3+Math.floor(rand()*8);
      const colony=.73+.38*rand();
      for(let j=0;j<count;j++){
        const d=centreD+(rand()-.5)*3.7;
        if(d<0||d>lengthM||onBridge(d)||atJunction(d))continue;
        const section=roadSection(d,side),axis=section.axis;
        const yRoad=roadHeight(d), shoulder=section.outside+(section.apron??0)+.30, toe=shoulder+2.50+yRoad;
        const offset=Math.max(shoulder+.27,centreOffset+(rand()-.5)*(crest?.74:2.3)+shoulder);
        const x=axis+side*offset,z=-forward(d);
        if(!allowed(x,z)||withinServiceArea(x,z)||withinVillage(x,z)||!plantedSpace(x,z,.4))continue;
        const frac=Math.max(0,Math.min(1,(offset-shoulder)/(toe-shoulder)));
        const y=bankHeight(frac,yRoad);
        const onBank=offset<toe, inDrain=offset>=toe+.7 && offset<=toe+1.58;
        const isRock=inDrain || (offset<shoulder+.75 && rand()<.3);
        const size=isRock?.023+rand()*.079:colony*(.48+rand()*.58);
        (isRock?stones:vegetation).push([x-cx,onBank?y-.023:inDrain?-1.93:-1.994,z-cz,rand()*6.28,size,colony]);
      }
    }
    for(const [items,g,m,isRock] of [[vegetation,tufts,grass,false],[stones,pebble,rock,true]]){
      if(!items.length)continue;
      const obj=new T.InstancedMesh(g,m,items.length);
      const tint=new T.Color();
      items.forEach(([x,y,z,a,k,colony],i)=>{
        dummy.position.set(x,y,z);dummy.rotation.y=a;dummy.scale.set(k,isRock?k*.46:k*colony,isRock?k*.74:k);
        dummy.updateMatrix();obj.setMatrixAt(i,dummy.matrix);
        if(!isRock)obj.setColorAt(i,tint.setRGB(1.2-.26*colony,.56+.47*colony,.72+.31*colony));
      });group.add(obj);
    }
    const lod=new T.LOD();lod.position.set(cx,0,cz);lod.userData.vergeDetail=true;
    lod.addLevel(group,0);lod.addLevel(new T.Group(),118,.12);scene.add(lod);
  }
}
