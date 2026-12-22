
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {forward,lengthM,visualLaneOffset,roadSection} from '../section.js';
import {center,elevation,heading} from '../roadway.js';
import {route,rampOffset} from './samples.js';

const random=seed=>{const q=Math.sin(17.31*seed+7.59)*17931.43;return q-Math.floor(q);};
const box=new T.BoxGeometry(1,1,1);
const cone=new T.CylinderGeometry(.035,.24,.63,12);
const reflector=new T.CylinderGeometry(.095,.145,.12,12);
const rock=new T.DodecahedronGeometry(1,0);
const roll=new T.CylinderGeometry(.18,.19,.63,16);
const lens=new T.SphereGeometry(1,10,6);
const standard=(color,options={})=>new T.MeshStandardMaterial({color,roughness:.78,...options});
const painted=(color,opacity)=>new T.MeshBasicMaterial({
  color,opacity,transparent:true,side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
});
const materials={
  rubber:standard(0x27292c),
  orange:standard(0xe76523,{roughness:.51}),
  reflective:standard(0xf3e9cc,{roughness:.42,emissive:0x805124,emissiveIntensity:.15}),
  amber:standard(0xffc952,{roughness:.27,emissive:0xff961c,emissiveIntensity:1.5}),
  red:standard(0xff6d48,{roughness:.36,emissive:0xcc3017,emissiveIntensity:.55}),
  steel:standard(0x505a5c,{metalness:.50,roughness:.46}),
  crate:standard(0xaa8053), board:standard(0x886a4c), seam:standard(0xceae7e),
  tarp:standard(0x303e4a,{roughness:.66}), binding:standard(0xe6ca75,{roughness:.57}),
  slate:standard(0x626064), clay:standard(0x847362),
  queue:painted(0xefb16b,.77), shoulder:painted(0x86dbb7,.76),
  merge:painted(0xa4dbee,.84), main:painted(0xe7b873,.69), closed:painted(0xe17663,.71),
  warning:painted(0xe8c887,.72)
};
function groundHighlight(color,opacity,hatch=false){
  const material=painted(color,opacity);
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 groundUv;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\ngroundUv=uv;');
    shader.fragmentShader='varying vec2 groundUv;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>', `
      float softSide=smoothstep(0.0,.16,min(groundUv.x,1.0-groundUv.x));
      float softEnds=smoothstep(0.0,.048,min(groundUv.y,1.0-groundUv.y));
      float weave=smoothstep(.80,.91,fract(groundUv.y*28.0+groundUv.x*.88));
      diffuseColor.a*=softSide*softEnds ${hatch?'*(.54+.46*weave)':''};
      #include <alphatest_fragment>
    `);
  };
  material.customProgramCacheKey=()=>hatch?'road-ground-hatch':'road-ground-wash';
  return material;
}
const warmZone=groundHighlight(0xf0a049,.54,true);
const workHatching=groundHighlight(0xf18148,.39,true);
const closedZone=groundHighlight(0xef654d,.38,true);
const shoulderZone=groundHighlight(0x75d8b6,.34);
const wetZone=groundHighlight(0x5fbddf,.35);
const warningZone=groundHighlight(0xffb16b,.35);
const waterMaterial=new T.MeshPhysicalMaterial({
  color:0x3b515d,roughness:.22,metalness:.24,clearcoat:.90,clearcoatRoughness:.13,
  transparent:true,opacity:.58,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2
});

waterMaterial.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 rwWaterUv;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>','#include <begin_vertex>\nrwWaterUv=uv;');
  shader.fragmentShader='varying vec2 rwWaterUv;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>', `
    float sideDistance=1.0-abs(rwWaterUv.x*2.0-1.0);
    float ripple=sin(rwWaterUv.y*32.0)*.12+sin(rwWaterUv.y*74.0)*.055;
    float ends=smoothstep(.0,.14,rwWaterUv.y)*smoothstep(.0,.16,1.0-rwWaterUv.y);
    diffuseColor.a*=smoothstep(.055,.44,sideDistance+ripple)*ends;
    #include <alphatest_fragment>
  `);
};
waterMaterial.customProgramCacheKey=()=>'rw-water-edges';

// Event stations for reverse traffic increase in its travel direction, then
// map back to the immutable scene station for both the mesh and its overlays.
const sceneStation=(d,side)=>side===-1?lengthM-d:d;
function eventX(d,offset,side,fit=true){
  const metres=sceneStation(d,side);
  const across=fit?visualLaneOffset(metres,offset,side):offset;
  return side===-1?roadSection(metres,-1).axis-(across-9.17):center(metres)+across;
}
function put(group,d,offset,y=0,side=1,fit=true){
  const metres=sceneStation(d,side);
  group.position.set(eventX(d,offset,side,fit),elevation(metres)+y,-forward(metres));
  group.rotation.y=heading(metres,side)+(side===-1?Math.PI:0);
}

function piece(group,geometry,material,x,y,z,sx=1,sy=1,sz=1,shadow=false){
  const mesh=new T.Mesh(geometry,material);
  mesh.position.set(x,y,z);
  mesh.scale.set(sx,sy,sz);
  mesh.castShadow=shadow;mesh.receiveShadow=shadow;
  group.add(mesh);
  return mesh;
}

function stationGroup(parent,d,offset){
  const group=new T.Group();
  put(group,d,offset,0,parent.userData.eventSide);parent.add(group);
  return group;
}

function band(parent,from,to,offset,width,material,fit=true){
  if(to-from<.08)return;
  const count=Math.ceil((to-from)/(material===waterMaterial?.55:2.7));
  const xyz=[],uv=[],indices=[];
  for(let n=0;n<=count;n++){
    const side=parent.userData.eventSide??1,d=T.MathUtils.lerp(from,to,n/count),off=offset(d),w=width(n/count);
    const edge=v=>eventX(d,v,side,fit),metres=sceneStation(d,side);
    const y=elevation(metres)+.064,z=-forward(metres);
    xyz.push(edge(off-w/2),y,z,edge(off+w/2),y,z);
    uv.push(0,n/count,1,n/count);
    if(n){const i=n*2;indices.push(i-2,i-1,i,i-1,i+1,i);}
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  const mesh=new T.Mesh(geo,material);
  mesh.userData.localGeometry=true;
  parent.add(mesh);
  return mesh;
}

function dashed(parent,from,to,offset,material,length=2.9,gap=4.5,width=.11,fit=true){
  const batch=new T.Group();batch.userData.eventSide=parent.userData.eventSide;
  for(let d=from;d<to;d+=length+gap)band(batch,d,Math.min(to,d+length),offset,()=>width,material,fit);
  if(!batch.children.length)return;
  const geometries=batch.children.map(mesh=>mesh.geometry);
  const merged=mergeGeometries(geometries);
  for(const geo of geometries)geo.dispose();
  const mesh=new T.Mesh(merged,material);
  mesh.userData.localGeometry=true;
  parent.add(mesh);
}

function coneAt(parent,d,x,tilt=0){
  const group=stationGroup(parent,d,x);
  const upright=new T.Group();
  upright.rotation.z=tilt;
  group.add(upright);
  piece(group,box,materials.rubber,0,.045,0,.56,.077,.54);
  piece(upright,cone,materials.orange,0,.36,0,1,1,1,true);
  piece(upright,reflector,materials.reflective,0,.46,0);
}

function barrier(parent,d,x,angle=0){
  const g=stationGroup(parent,d,x);
  g.rotation.y+=angle;
  for(const side of [-1,1]){
    piece(g,box,materials.steel,side*.56,.425,0,.064,.81,.064);
    piece(g,box,materials.rubber,side*.56,.045,0,.26,.10,.42);
  }
  piece(g,box,materials.orange,0,.60,0,1.28,.16,.11,true);
  for(const x of [-.42,0,.42])piece(g,box,materials.reflective,x,.60,.061,.18,.124,.012);
}

function arrowBoard(parent,d,x){
  const g=stationGroup(parent,d,x);
  for(const side of [-1,1]){
    piece(g,box,materials.steel,.51*side,.77,0,.08,1.48,.09);
    piece(g,box,materials.rubber,.51*side,.06,0,.31,.12,.49);
  }
  piece(g,box,materials.rubber,0,1.26,.01,1.55,.68,.15,true);
  for(const [x,y] of [[-.57,0],[-.36,.20],[-.36,-.20],[-.16,0],[.06,0],[.28,0],[.50,0]]){
    piece(g,lens,materials.amber,x,1.26+y,.093,.048,.048,.025);
  }
}

function workZone(parent,from,to,lane,event){
  if(event.closed!=null)arrowBoard(parent,from+11,lane+.33);
  const last=event.workZone?to:Math.min(to,from+160);
  for(let d=from,i=0;d<=last;d+=8,i++){
    const shifted=event.shift&&i===2;
    const offset=lane+1.22-2.87*Math.min(1,i/4)-(shifted?.82:0);
    coneAt(parent,d,offset,shifted?.45:0);
  }
  for(let d=from+48;d<last-2;d+=24)barrier(parent,d,lane-1.32,Math.PI/2);
}

function triangle(parent,d,offset){
  const group=stationGroup(parent,d,offset);
  piece(group,box,materials.steel,0,.065,-.025,.30,.085,.31);
  piece(group,box,materials.red,0,.16,0,.56,.066,.06);
  for(const direction of [-1,1]){
    const leg=piece(group,box,materials.red,.139*direction,.389,0,.068,.53,.06);
    leg.rotation.z=direction*.53;
  }
}

function crashDebris(parent,d,lane){
  const group=stationGroup(parent,d,lane);
  for(let i=0;i<13;i++){
    const side=i%2?1:-1;
    const shard=piece(group,rock,[materials.rubber,materials.steel,materials.slate][i%3],
      side*(1.15+random(i+3)*.9),.045,random(i+40)*5.8-3.4,
      .05+random(i+5)*.12,.04,.06+random(i+10)*.15);
    shard.rotation.y=random(i+8)*Math.PI;
  }
  piece(group,box,materials.rubber,-1.7,.1,-1.5,.68,.15,.18).rotation.y=.52;
  piece(group,box,materials.red,1.69,.07,-2.6,.25,.105,.13).rotation.y=-.34;
  return group;
}

let cargoSticker;
function shippingSticker(){
  if(cargoSticker)return cargoSticker;
  const canvas=document.createElement('canvas');
  canvas.width=128;canvas.height=64;
  const ink=canvas.getContext('2d');
  ink.fillStyle='#e4d8be';ink.fillRect(0,0,128,64);
  ink.fillStyle='#4d463e';
  for(let x=13;x<111;x+=4+random(x)*3)ink.fillRect(x,13,1.5+random(x+9)*2,28);
  ink.fillRect(13,47,59,2);ink.fillRect(13,53,38,2);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  cargoSticker=standard(0xffffff,{map,roughness:.87});
  return cargoSticker;
}
function shipment(group,x,y,z,width,height,depth,tilt){
  const carton=new T.Group();carton.position.set(x,y,z);carton.rotation.set(.08,-.21,tilt);group.add(carton);
  piece(carton,box,materials.crate,0,0,0,width,height,depth,true);
  piece(carton,box,materials.seam,0,height/2+.004,0,width*.12,.009,depth+.018);
  piece(carton,box,materials.seam,0,0,depth/2+.004,width*.12,height,.009);
  piece(carton,box,shippingSticker(),width*.24,height*.12,depth/2+.012,width*.30,height*.27,.008);
  piece(carton,box,materials.board,-width*.28,height*.17,depth/2+.008,width*.22,.009,.009);
}
function cargo(parent,d,offset){
  const group=stationGroup(parent,d,offset);
  group.rotation.y+=.28;
  for(const x of [-.33,.33])piece(group,box,materials.board,x,.046,.13,.10,.077,.84,true);
  for(let i=0;i<4;i++)piece(group,box,materials.seam,0,.10,.14+(i-1.5)*.23,.88,.068,.157,true);
  shipment(group,.00,.325,.10,.68,.42,.61,-.07);
  shipment(group,.68,.184,-.56,.38,.33,.36,-.19);
  const bundle=new T.Group();
  bundle.position.set(-.65,.169,-.53);bundle.rotation.set(0,.19,1.57);group.add(bundle);
  piece(bundle,roll,materials.tarp,0,0,0,1,1,1,true);
  for(const y of [-.19,.19])piece(bundle,roll,materials.binding,0,y,0,1.032,.047,1.032);
  for(let i=0;i<10;i++){
    const seed=i+5;
    const fragment=piece(group,i%4===0?rock:box,i%3===0?materials.board:materials.seam,
      (random(seed)-.5)*1.74,.05+random(seed+33)*.046,-.76-random(seed+105)*2.04,
      .061+random(seed+68)*.14,.021+random(seed+15)*.043,.08+random(seed+22)*.23,true);
    fragment.rotation.set(random(seed+4)*.31,random(seed+12)*6.28,.11);
  }
  return group;
}

function puddles(parent,from,to,lane,fit=true){
  const last=Math.min(from+66,to);
  for(let d=from,i=0;d+4<last;d+=9,i++){
    const end=Math.min(last,d+6+5*random(i+1)),shift=(random(i+10)-.42)*1.4;
    band(parent,d,end,s=>lane+shift+.3*Math.sin(s*4.5+i),
      s=>Math.sin(s*Math.PI)**.58*(.87+1.95*random(i+17)),waterMaterial,fit);
  }
}

function rockfall(parent,from,lane,closed,lateral){
  const located=Number.isFinite(lateral);
  if(located)band(parent,Math.max(0,from-4),Math.min(lengthM,from+4),()=>9.17+lateral,()=>3.15,closedZone,false);
  for(let i=0;i<21;i++){
    const seed=i+24,scale=.08+random(seed)*.36;
    const spread=closed?4.3:2.0;
    const x=18.7-random(seed+18)*spread;
    const d=located?from+(random(seed+86)-.5)*6:from+2+random(seed+86)*14;
    if(d<0||d>lengthM)continue;
    const group=stationGroup(parent,d,x);
    if(located)group.position.x=eventX(d,9.17+lateral+(random(seed+18)-.5)*2.3,parent.userData.eventSide,false);
    const stone=piece(group,rock,i%3?materials.slate:materials.clay,0,scale*.44,0,
      scale*(.9+random(seed+4)),scale*.68,scale*1.21,true);
    stone.rotation.set(random(seed+19),random(seed+11)*6.28,random(seed+3));
  }
  if(closed)triangle(parent,Math.max(0,from-7),lane+.85);
}

export function incidentLayer(scene){
  const root=new T.Group();root.name='road-events';scene.add(root);
  let lastKey='';
  const mobileGeometry=new T.PlaneGeometry(2.9,14).rotateX(-Math.PI/2);
  const tracks=[];
  return events=>{
    const valid=events.filter(e=>e.fine&&Number.isFinite(e.from)&&e.from<=lengthM&&Number.isFinite(route.offsets[e.lane]))
      .map(e=>e.side===-1?{...e,from:lengthM-e.to,to:lengthM-e.from}:e);
    const mobile=valid.filter(e=>e.type==='blind'||e.type==='maint');
    tracks.forEach(mesh=>{mesh.visible=false;});
    mobile.forEach((event,i)=>{
      if(!tracks[i]){tracks[i]=new T.Mesh(mobileGeometry,warningZone);scene.add(tracks[i]);}
      const mesh=tracks[i],loc=event.from+2;
      const located=Number.isFinite(event.lateral);
      put(mesh,loc,located?9.17+event.lateral:route.offsets[event.lane],.065,event.side,!located);
      mesh.visible=true;
    });
    const still=valid.filter(e=>e.type!=='blind'&&e.type!=='maint');
    const key=still.map(e=>[e.id,e.type,e.closed,e.shoulderOpen,e.shift,e.clean,e.rescue,
      e.from,e.lateral,e.lane,e.side,e.workZone,Math.round((e.to-e.from)*100)].join('/')).join('|');
    if(key===lastKey)return;
    lastKey=key;
    root.traverse(node=>{if(node.userData.localGeometry)node.geometry.dispose();});
    root.clear();
    for(const event of still){
      root.userData.eventSide=event.side??1;
      const from=Math.max(0,event.from),to=Math.min(lengthM,Math.max(from+5,event.to),from+245);
      const lane=route.offsets[event.closed??event.lane];
      if(event.closed!=null){
        band(root,from,to,()=>lane,()=>3.35,closedZone);
      }
      switch(event.type){
      case 'flow':
        for(const x of route.offsets.slice(0,4)){
          band(root,from,to,()=>x,()=>3.58,warmZone);
          dashed(root,from,to,()=>x-1.62,materials.queue,3.3,6.0,.11);
        }
        if(event.shoulderOpen){
          band(root,from,to,()=>18.15,()=>2.65,shoulderZone);
          dashed(root,from,to,()=>18.15,materials.shoulder,4,5,.14);
        }
        break;
      case 'work':
        if(event.closed==null)band(root,from,to,()=>lane,()=>3.25,event.workZone?workHatching:warningZone);
        workZone(root,from,to,lane,event);
        break;
      case 'merge':
        dashed(root,Math.max(0,from-37),to,d=>rampOffset(d),materials.merge,3.6,5.2,.11,false);
        dashed(root,from,to,()=>route.offsets[3],materials.main,2.9,7.6);
        break;
      case 'debris': {
        const located=Number.isFinite(event.lateral);
        const offset=located?9.17+event.lateral:lane;
        band(root,Math.max(0,from-4),to,()=>offset,()=>2.9,closedZone,!located);
        const load=cargo(root,from,lane);
        if(located)load.position.x=eventX(from,offset,event.side,false);
        break;
      }
      case 'accident':
        if(!event.clean){
          if(event.pointAccident){
            const debris=crashDebris(root,from,lane);
            if(Number.isFinite(event.lateral))debris.position.x=eventX(from,9.17+event.lateral,event.side,false);
            triangle(root,Math.max(0,from-23),lane+1.08);
            break;
          }
          if(event.closed==null)band(root,from,to,()=>lane,()=>3.25,event.workZone?workHatching:warningZone);
          triangle(root,Math.max(0,from-15),lane+1.08);
        }
        if(event.closed!=null){
          for(let i=0;i<9;i++)coneAt(root,from+i*7,lane+1.14-2.41*Math.min(1,i/5));
          dashed(root,from+39,to,()=>lane-1.53,materials.closed,3,3.6,.15);
        }
        break;
      case 'water': {
        const located=Number.isFinite(event.lateral);
        const offset=located?9.17+event.lateral:lane;
        band(root,from,to,()=>offset,()=>3.15,wetZone,!located);
        puddles(root,from,to,offset,!located);
        break;
      }
      case 'slope':
        if(event.wetApproach)puddles(root,Math.max(0,from-20),Math.min(to,from+30),lane);
        rockfall(root,from,lane,event.closed!=null,event.lateral);
        if(event.closed!=null)dashed(root,from,to,()=>lane-1.43,materials.warning,3.7,4.8,.16);
        break;
      }
    }
  };
}



