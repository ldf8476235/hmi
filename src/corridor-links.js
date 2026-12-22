import {crossingLight} from './crossing-light.js';
import {mappedRiver} from './waterway.js';
import {exteriorFinish} from './surface-climate.js';
import * as T from 'three';
import {replacedServiceFeature,serviceSpine,buildServiceArea} from './service-area.js';
import {keepOutsideMainline,followsMainline} from './mainline-envelope.js';
import {mappedBridgePlan,deckThickness} from './bridge-clearance.js';
import {ways,nearestRoadHeight} from './corridor-network.js';

const widths={motorway_link:6.9,trunk:9.5,secondary:7.2,tertiary:6.3,residential:4.5,unclassified:4.2,service:3.9,river:13,canal:5};
export function buildMappedLinks(scene,batches,{asphalt,gravel,grass,quality,treeAsset,light,climate}){
  const surfaces=new Map(), feet=[], decks=[], detail=new T.Group();
  detail.name='ultra-node-finish';detail.visible=false;scene.add(detail);
  const jointKey=p=>p.map(n=>n.toFixed(1)).join(',');
  const bridgeEnds=new Map(),bridgePlans=new Map();
  for(const f of ways.filter(w=>w.bridge && !w.g18)){
    const plan=mappedBridgePlan(f);
    bridgePlans.set(f,plan);
    feet.push(...plan.feet);
    for(const p of [f.points[0],f.points.at(-1)])bridgeEnds.set(jointKey(p),plan.height);
  }
  function strip(key,color,a,b,w,ay,by,clip=false) {
    if(!surfaces.has(key))surfaces.set(key,{color,pos:[]});
    const pos=surfaces.get(key).pos,dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    if(len<.01)return;
    const nx=-dz/len*w*.5,nz=dx/len*w*.5;
    const l=[a[0]+nx,ay,a[1]+nz],r=[a[0]-nx,ay,a[1]-nz],L=[b[0]+nx,by,b[1]+nz],R=[b[0]-nx,by,b[1]-nz];
    if(!clip){pos.push(...l,...r,...L,...L,...r,...R);return;}
    for(const poly of keepOutsideMainline([l,r,R,L],key==='edge'?.16:.055)){
      for(let i=1;i+1<poly.length;i++)pos.push(...poly[0],...poly[i],...poly[i+1]);
    }
  }
  for(const [index,f] of ways.entries()){
    if(f.survey||f.type==='legacy-link'||replacedServiceFeature(index)) continue;
    if(['services','building'].includes(f.type)){
      const pts=f.points.slice(0,-1);
      if(pts.length<3)continue;
      const shape=new T.Shape(pts.map(([x,z])=>new T.Vector2(x,-z)));
      const house=f.type==='building';
      const geo=house?new T.ExtrudeGeometry(shape,{depth:5.2,bevelEnabled:false}):new T.ShapeGeometry(shape);
      geo.rotateX(-Math.PI/2);
      const material=new T.MeshLambertMaterial({color:house?0xa69b8f:0x97938b,side:T.DoubleSide,
        transparent:!house,opacity:house?1:.33,depthWrite:house});
      const mesh=new T.Mesh(geo,material);
      mesh.position.y=-1.98;mesh.castShadow=house;mesh.receiveShadow=true;scene.add(mesh);
      continue;
    }
    const spine=serviceSpine(index),type=spine?'service-paved':f.type;
    const width=spine?7.1:widths[f.type];
    if(!width||f.g18||f.points.length<2)continue;
    if(f.type==='river'){
      scene.add(mappedRiver(f.points,width,grass,climate));
      continue;
    }
    const water=f.type==='canal',ramp=f.type==='motorway_link';
    const pts=f.points,first=pts[0],last=pts.at(-1);
    // True cross-over bridges stay intact; parallel ramps must never overlay the mainline.
    const plan=bridgePlans.get(f);
    if(plan?.overDeck&&!plan.alongside)decks.push({points:pts,width,height:plan.height});
    const clip=ramp&&(!f.bridge||followsMainline(pts));
    const base=water?-1.96:-1.89;
    const height=p=>{
      if(plan)return plan.height;
      let y=base;
      for(const q of [first,last]){
        const endHeight=bridgeEnds.get(jointKey(q));
        if(endHeight!=null)y=Math.max(y,endHeight-Math.hypot(p[0]-q[0],p[1]-q[1])*.075);
      }
      if(ramp){
        const near=nearestRoadHeight(p);
        y=Math.max(y,near.height-.012-Math.max(0,near.gap-12)*.042);
      }
      return y;
    };
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i],dx=b[0]-a[0],dz=b[1]-a[1],dist=Math.hypot(dx,dz);
      const steps=Math.max(1,Math.ceil(dist/(clip?4:22)));let prev=a,py=height(a);
      for(let j=1;j<=steps;j++){
        const t=j/steps,p=[a[0]+dx*t,a[1]+dz*t],y=height(p);
        strip(type,water?0x526a65:ramp?0x55595b:f.type==='service'?0x9f9482:0x8f8a80,prev,p,width,py,y,clip);
        if(plan&&!plan.alongside)strip('bridge-soffit',0x969a91,prev,p,width,py-deckThickness,y-deckThickness);
        if(ramp||f.bridge){
          const nx=-dz/(dist||1),nz=dx/(dist||1);
          for(const side of [-1,1]){
            const off=side*(width/2-.26);
            strip('edge',0xe2dfc9,[prev[0]+off*nx,prev[1]+off*nz],[p[0]+off*nx,p[1]+off*nz],.12,py+.024,y+.024,clip);
            if(plan&&!plan.alongside){
              const key='bridge-fascia';
              if(!surfaces.has(key))surfaces.set(key,{color:0x96988e,pos:[]});
              const pos=surfaces.get(key).pos;
              const k=side*width*.5;
              const A=[prev[0]+k*nx,py-.018,prev[1]+k*nz],B=[p[0]+k*nx,y-.018,p[1]+k*nz];
              const AA=[A[0],py-deckThickness,A[2]],BB=[B[0],y-deckThickness,B[2]];
              pos.push(...A,...AA,...B,...B,...AA,...BB);
              // Close the open sides of the existing caps and shade the drip edge.
              function wall(key,color,offset,lo,hi){
                if(!surfaces.has(key))surfaces.set(key,{color,pos:[]});
                const a=[prev[0]+offset*nx,py+hi,prev[1]+offset*nz];
                const b=[p[0]+offset*nx,y+hi,p[1]+offset*nz];
                const c=[a[0],py+lo,a[2]],d=[b[0],y+lo,b[2]];
                surfaces.get(key).pos.push(...a,...c,...b,...b,...c,...d);
              }
              wall('outer-web',0xaba89e,off+side*.17,0,.78);
              wall('inner-web',0x96938b,off-side*.17,0,.78);
              wall('drip-edge',0x585755,k+side*.012,-deckThickness,-deckThickness+.098);
            }
            if(f.bridge)strip('parapet',0x9c9d93,[prev[0]+off*nx,prev[1]+off*nz],[p[0]+off*nx,p[1]+off*nz],.34,py+.78,y+.78,clip);
          }
        }
        if(ramp||spine){
          const nx=-dz/(dist||1),nz=dx/(dist||1);
          const isThroat=ramp&&Math.min(nearestRoadHeight(prev).gap,nearestRoadHeight(p).gap)<31;
          for(const side of [-1,1]){
            const shoulder=side*(width*.5-.46);
            const A=[prev[0]+shoulder*nx,prev[1]+shoulder*nz],B=[p[0]+shoulder*nx,p[1]+shoulder*nz];
            strip(spine?'detail-service-curb':'detail-ramp-shoulder',spine?0xb1aa98:0x918978,
              A,B,spine?.22:.50,py+(spine?.08:.013),y+(spine?.08:.013),true);
            if(isThroat){
              // A short, low-contrast painted edge contrasts with the shoulder
              // at the split; clipped outside both fitted mainline envelopes.
              const off=side*(width*.5-.81);
              strip('detail-gore',0xd0cdbf,
                [prev[0]+off*nx,prev[1]+off*nz],[p[0]+off*nx,p[1]+off*nz],.13,py+.036,y+.036,true);
            }
          }
        }
        prev=p;py=y;
      }
    }
  }
  for(const [kind,{color,pos}] of surfaces){
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.computeVertexNormals();
    const unpaved=['unclassified','service'].includes(kind);
    const paved=['trunk','secondary','tertiary','residential','motorway_link','service-paved'].includes(kind);
    let mat;
    if(unpaved || paved){
      const uv=[];
      for(let i=0;i<pos.length;i+=3)uv.push(pos[i]/3.5,pos[i+2]/3.5);
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      mat=new T.MeshStandardMaterial({color:unpaved?0xc7bca7:0xb7b5b0,map:unpaved?gravel:asphalt,roughness:.94,side:T.DoubleSide});
      if(!['motorway_link','service-paved'].includes(kind)){
        mat.customProgramCacheKey=()=>'local-paving-v1';
        mat.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
            vec2 p=vMapUv;
            vec3 grain=texture2D(map,p*.68).rgb;
            vec3 broad=texture2D(map,mat2(.17,.12,-.12,.17)*p).rgb;
            diffuseColor.rgb*=mix(grain,broad,.42)*vec3(1.08,1.08,.96);
          `);
        };
      }
      exteriorFinish(mat,climate,'paving');
    }else mat=new T.MeshLambertMaterial({color,side:T.DoubleSide});
    const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;(kind.startsWith('detail-')?detail:scene).add(mesh);
  }
  crossingLight(scene,decks,light);
  buildServiceArea(scene,batches,quality,treeAsset,{asphalt,gravel,grass,light,climate});
  if(feet.length)batches(scene,new T.BoxGeometry(),new T.MeshLambertMaterial({color:0x99958e}),feet,true);
  return detail;
}
