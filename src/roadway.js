import {buildRoadsideFinish} from './roadside-finish.js';
import {reflectiveFinish} from './daylight.js';
import {shoulderDistances,finishShoulder,bridgeContact} from './road-finish.js';
import {mainlineStart,mainlineEnd} from './mainline-envelope.js';
import {motorwayPier} from './bridge-clearance.js';
import {weatherSurfaces} from './weather-surfaces.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {bankFractions,bankHeight} from './embankment-profile.js';
import { embankmentGround } from './ground-surface.js';
import { roadHeight, atJunction, onBridge } from './corridor-network.js';
import { buildMappedLinks } from './corridor-links.js';
import {buildJunctions} from './junction-mesh.js';
import {rampOpening,auxiliaryStripe,stripeJoin} from './junctions.js';
import {bayArrows,bayStation,intersectsBay} from './road-bays.js';
import { buildFarmland } from './farmland.js';
import { buildMedianBarrier } from './median-barrier.js';
import { corrugatedRailGeometry, outerRailSegment, galvanizedRailMaterial, outerReflectorMaterial } from './outer-guardrail.js';

import { lengthM, lateral, forward, oppositeX, railX, roadSection, surveyedRoadActive } from './section.js';
export const center = d => lateral(d) - 9.17;
export const elevation = roadHeight;
export function roadPitch(d){
  return Math.atan2(elevation(d+2)-elevation(d-2),forward(d+2)-forward(d-2));
}
export function heading(d, side = 1) {
  const axis = side > 0 ? lateral : oppositeX;
  return -Math.atan2(axis(d+1)-axis(d-1), forward(d+1)-forward(d-1));
}
const start = mainlineStart, end = mainlineEnd;
const material = (color, options={}) => new T.MeshStandardMaterial({color, ...options});

function surface(batch, rows, mat, uvScale=4, surfaceProfile=null) {
  const positions=[], indices=[], uvs=[];
  for (const row of rows) {
    const [index, d, left, right, leftY, rightY, startStripe=false] = row;
    positions.push(center(d)+left,elevation(d)+leftY,-forward(d),center(d)+right,elevation(d)+rightY,-forward(d));
    uvs.push(left/uvScale,d/uvScale,right/uvScale,d/uvScale);
    if(index&&!startStripe) {
      const i=index*2;
      indices.push(i-2,i-1,i,i,i-1,i+1);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  if(surfaceProfile){
    const outer=typeof surfaceProfile==='number';
    const side=outer?surfaceProfile:(surfaceProfile[0]<0?1:-1);
    const frame=new Float32Array(rows.length*6);
    const edge=d=>{
      if(outer)return railX(d,side,'outside');
      const s=roadSection(d,side);
      return s.axis+side*s.inside;
    };
    for(const [i,d] of rows){
      const slope=(edge(d+2)-edge(d-2))/(forward(d+2)-forward(d-2));
      const x=edge(d),gap=outer&&atJunction(d);
      for(let j=0;j<2;j++){
        const offset=(outer?-side:side)*(positions[6*i+j*3]-x);
        frame.set([gap?0:side,gap?0:side*slope,offset],6*i+j*3);
      }
    }
    geo.setAttribute('edgeFrame',new T.BufferAttribute(frame,3));
  }
  if(typeof surfaceProfile==='number'){
    geo.setAttribute('shoulderDistance',new T.BufferAttribute(shoulderDistances(rows,surfaceProfile),2));
  }else if(surfaceProfile){
    const lateral=new Float32Array(rows.length*2);
    for(let i=0;i<rows.length;i++)lateral.set(surfaceProfile,2*i);
    geo.setAttribute('laneOffset',new T.BufferAttribute(lateral,1));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if(!batch.has(mat))batch.set(mat,[]);
  batch.get(mat).push(geo);
}
function batches(scene,geo,mat,items,shadows=false) {
  // Partition long linear runs so the GPU only draws batches inside the camera frustum.
  if(items.length>450){
    const chunks=new Map();
    for(const item of items){
      const key=Math.floor(item[2]/384);
      if(!chunks.has(key)) chunks.set(key,[]);
      chunks.get(key).push(item);
    }
    if(chunks.size>1){
      for(const chunk of chunks.values()) batches(scene,geo,mat,chunk,shadows);
      return;
    }
  }
  const mesh = new T.InstancedMesh(geo,mat,items.length);
  const object=new T.Object3D();
  items.forEach(([x,y,z,w,h,l,angle=0,color],i)=>{
    object.position.set(x,y,z); object.rotation.y=angle; object.scale.set(w,h,l);
    object.updateMatrix(); mesh.setMatrixAt(i,object.matrix);
    if(color) mesh.setColorAt(i,new T.Color(color));
  });
  mesh.castShadow=shadows;mesh.receiveShadow=true;scene.add(mesh);
  return mesh;
}
function addBayArrows(scene,white){
  const positions=[];
  for(const ring of bayArrows){
    const path=ring.map(([x,along])=>new T.Vector2(x/1000,along/1000));
    const triangles=T.ShapeUtils.triangulateShape(path,[]);
    const points=path.map(p=>[p.x,elevation(bayStation(p.y))+.037,-p.y]);
    for(const [a,b,c] of triangles)positions.push(...points[a],...points[b],...points[c]);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.computeVertexNormals();
  const arrows=new T.Mesh(geo,white);
  arrows.receiveShadow=true;
  scene.add(arrows);
}

export function buildRoad(scene,asphalt,treeAsset,maps,software=false){
  asphalt.wrapS=asphalt.wrapT=T.RepeatWrapping;
  asphalt.colorSpace=T.SRGBColorSpace;asphalt.anisotropy=8;
  const road=material(0xb4bec0,{map:asphalt,roughness:.93});
  const verge=embankmentGround(maps),gravel=material(0xbab3a0,{map:maps.gravel}),white=material(0xefece1);
  reflectiveFinish(white,maps.light,false);
  const isSurvey=surveyedRoadActive(),shoulder=material(0xa9b0b0,{map:asphalt,roughness:.94});
  const apron=material(0x919b9c,{map:asphalt,roughness:.97});
  if(isSurvey)addBayArrows(scene,white);
  finishShoulder(shoulder,maps.gravel,maps.light);
  const contact=bridgeContact();
  const bridgeConcrete=material(0xaaa79b,{side:T.DoubleSide});
  const zinc=galvanizedRailMaterial();
  const postSteel=material(0x838b8e,{roughness:.72,metalness:.26});
  const marks=[],posts=[],beams=[],reflectors=[],piers=[];
  const box=new T.BoxGeometry();
  const roadSegment=192;
  const batch=new Map();
  for(let begin=start;begin<end;begin+=roadSegment){
    const finish=Math.min(begin+roadSegment,end),strip=(mat,profile,surfaceProfile=null)=>{
      const rows=[];
      for(let d=begin;d<=finish;d+=4) rows.push([rows.length,d,...profile(d)]);
      surface(batch,rows,mat,4,surfaceProfile);
    };
    // The fitted values are measured in the same section plane as the existing mesh.
    const axis=(d,side)=>roadSection(d,side).axis-center(d);
    for(const side of [-1,1]){
      const ribbon=(mat,left,right,y=0)=>strip(mat,d=>{
        const s=roadSection(d,side),a=s.axis-center(d);
        const L=typeof left==='function'?left(s,d):left, R=typeof right==='function'?right(s,d):right;
        return [a+Math.min(side*L,side*R),a+Math.max(side*L,side*R),y,y];
      },mat===shoulder?side:mat===road?(side>0?[-8.4,isSurvey?7.59:10.6]:[isSurvey?7.59:10.6,-8.4]):null);
      // Collapse the dusty shoulder and gravel strips at an open throat.
      // Their replacement is a single continuation of the driving surface.
      const join=d=>isSurvey&&rampOpening(d,side);
      const asphaltEdge=(s,d)=>join(d)?s.outside+.30:isSurvey?s.outerLine+s.auxiliary:s.outside;
      const gravelEdge=(s,d)=>s.outside+(join(d) ? .30 : 0);
      ribbon(road,s=>s.inside,asphaltEdge);
      if(isSurvey)ribbon(shoulder,asphaltEdge,gravelEdge);
      ribbon(gravel,gravelEdge,s=>s.outside+.30,-.012);
      ribbon(white,s=>s.innerLine-.085,s=>s.innerLine+.085,.024);
      if(!isSurvey)ribbon(white,s=>s.outerLine-.09,s=>s.outerLine+.09,.024);
      if(isSurvey){
        // Keep the non-driving paved apron beyond the rail separate from
        // both the fifth lane and the original shoulder material.
        const apronRows=[],splitRows=[];
        const hasBay=intersectsBay(begin,finish,side);
        for(let t=begin;hasBay&&t<=finish;t+=4){
          const s=roadSection(t,side);
          if(!s.bay)continue;
          const axis=s.axis-center(t);
          const a=axis+side*(s.outside+.30),b=a+side*s.apron;
          const outerY=-.012-.033*Math.min(1,s.apron);
          apronRows.push([apronRows.length,t,Math.min(a,b),Math.max(a,b),
            side>0?-.012:outerY,side>0?outerY:-.012]);
          const split=axis+side*(s.outerLine+s.bay.inner);
          const half=Math.min(.10,s.bay.inner*.5);
          splitRows.push([splitRows.length,t,split-half,split+half,.028,.028]);
        }
        if(apronRows.length>1)surface(batch,apronRows,apron);
        if(splitRows.length>1)surface(batch,splitRows,white);
        const auxiliaryEdge=[];
        const edgeAt=t=>{
          const s=roadSection(t,side);
          if(s.bay)return s.bay.width;
          return auxiliaryStripe(t,side,s.auxiliary);
        };
        const pushEdge=(t,width,first,endpoint)=>{
          const s=roadSection(t,side),x=(endpoint??(s.axis+side*(s.outerLine+width)))-center(t);
          auxiliaryEdge.push([auxiliaryEdge.length,t,x-.10,x+.10,.03,.03,first]);
        };
        let previous=edgeAt(begin);
        for(let t=begin+4;t<=finish;t+=4){
          const width=edgeAt(t);
          const seam=stripeJoin(t-4,t,side);
          if(seam){
            if(seam.sign>0){
              pushEdge(t-4,previous,true);
              pushEdge(seam.d,0,false,seam.x);
            }else{
              pushEdge(seam.d,0,true,seam.x);
              pushEdge(t,width,false);
            }
          }else if(previous!==null&&width!==null&&(previous>0||width>0)){
            pushEdge(t-4,previous,true);
            pushEdge(t,width,false);
          }
          previous=width;
        }
        if(auxiliaryEdge.length>1)surface(batch,auxiliaryEdge,white);
        // Dashes use the same station/offset profile as the lane separators.
        // A rigid box at the carriageway angle drifts where the lane curves or widens.
        const dashes=[[],[]];
        for(let d=begin;d<finish;d+=12){
          const sample=roadSection(d+3,side);
          for(let j=0;j<4;j++){
            if(sample.dashFlags[j]<.55)continue;
            let first=true;
            for(let t=d;t<=d+6;t+=2){
              const s=roadSection(t,side);
              const x=s.axis-center(t)+side*(j===3?s.outerLine:s.divisions[j]);
              const rows=dashes[j===3?1:0];
              rows.push([rows.length,t,x-.095,x+.095,.033,.033,first]);
              first=false;
            }
          }
        }
        if(dashes[0].length)surface(batch,dashes[0],white);
        if(dashes[1].length)surface(batch,dashes[1],white);
        // Lay down only the continuous portions of the surveyed white lines here.
        for(let j=0;j<4;j++){
          const rows=[];
          const flush=()=>{if(rows.length>=2)surface(batch,rows,white);rows.length=0;};
          for(let d=begin;d<=finish;d+=4){
            const s=roadSection(d,side);
            if(s.dashFlags[j]>=.55){flush();continue;}
            const a=s.axis-center(d)+side*(j===3?s.outerLine:s.divisions[j]);
            const half=j===3&&s.bay?.inner>0 ? .20 : .095;
            rows.push([rows.length,d,a-half,a+half,.024,.024]);
          }
          flush();
        }
      }
      const below=[], innerFace=[], outerFace=[];
      function flushDeck(){
        for(const rows of [below,innerFace,outerFace]){
          if(rows.length>1)surface(batch,rows,bridgeConcrete);
          rows.length=0;
        }
      }
      for(let d=begin;d<=finish;d+=4){
        if(!onBridge(d)){flushDeck();continue;}
        const s=roadSection(d,side),mid=axis(d,side),edgeA=mid+side*(s.inside+.02),edgeB=mid+side*(s.outside-.01);
        if(side===1&&d<finish){
          const other=roadSection(d,-1);
          contact.row(d,other.axis-other.outside,s.axis+s.outside,-forward(d));
        }
        const left=Math.min(edgeA,edgeB),right=Math.max(edgeA,edgeB);
        below.push([below.length,d,left,right,-.30,-.30]);
        innerFace.push([innerFace.length,d,left,left+.025,-.03,-.30]);
        outerFace.push([outerFace.length,d,right-.025,right,-.30,-.03]);
      }
      flushDeck();
      const bankPositions=[],bankUV=[],bankT=[],bankIndices=[];
      const cols=bankFractions.length;
      for(let d=begin;d<=finish;d+=4){
        const s=roadSection(d,side),roadY=elevation(d),bridge=onBridge(d);
        const top=s.outside+(s.apron??0)+.30,span=bridge?.04:2.50+roadY;
        const row=bankT.length;
        for(let i=0;i<cols;i++){
          const f=bankFractions[side>0?i:cols-1-i],x=s.axis+side*(top+span*f);
          const y=bridge?roadY-.03-.93*f:bankHeight(f,roadY);
          bankPositions.push(x,y,-forward(d));
          bankUV.push(x/4,d/4);bankT.push(f);
          if(row&&i) {
            const b=row+i,a=b-cols;
            bankIndices.push(a-1,a,b-1,b-1,a,b);
          }
        }
      }
      const bank=new T.BufferGeometry();
      bank.setAttribute('position',new T.Float32BufferAttribute(bankPositions,3));
      bank.setAttribute('uv',new T.Float32BufferAttribute(bankUV,2));
      bank.setAttribute('bankFraction',new T.Float32BufferAttribute(bankT,1));
      bank.setIndex(bankIndices);bank.computeVertexNormals();
      if(!batch.has(verge))batch.set(verge,[]);
      batch.get(verge).push(bank);
      for(let d=begin;d<finish;d+=4){
        const a=axis(d,side),z=-forward(d),y=elevation(d);
        if(onBridge(d) && d%32===0){
          piers.push(...motorwayPier(center(d)+a,z,y,heading(d,side)));
        }
        const ss=roadSection(d,side);
        if(!isSurvey&&d%12===0){
          for(const off of ss.divisions)marks.push([center(d)+a+side*off,y+.031,z,.15,.012,6,heading(d,side)]);
        }
        const guard=outerRailSegment(d,side,elevation,isSurvey);
        if(!guard)continue;
        posts.push(guard.post);
        beams.push(guard.beam);
        if(guard.reflector)reflectors.push(guard.reflector);
      }
    }
    // Retain the original geometry sampling and submit adjacent sections together.
    if((begin-start)%(roadSegment*2)===0&&finish<end)continue;
    for(const [mat,geometries] of batch){
      const merged=geometries.length===1?geometries[0]:mergeGeometries(geometries);
      if(geometries.length>1)for(const geo of geometries)geo.dispose();
      const mesh=new T.Mesh(merged,mat);mesh.receiveShadow=true;scene.add(mesh);
    }
    batch.clear();
  }
  contact.addTo(scene,maps.light);
  if(piers.length)batches(scene,box,material(0xb3b0a6),piers,true);
  if(marks.length)batches(scene,box,white,marks);
  batches(scene,box,postSteel,posts,true);
  batches(scene,corrugatedRailGeometry(),zinc,beams,true);
  const marker=outerReflectorMaterial(maps.light);
  // Keep the existing 24 m anchors, adding a housing and a larger reflective face.
  const backs=reflectors.map(([x,y,z,w,h,l,a])=>[x,y+.037,z,w+.05,h+.115,l,a]);
  const faces=reflectors.map(([x,y,z,w,h,l,a])=>[x,y+.052,z,w+.015,h+.045,l+.012,a]);
  batches(scene,box,postSteel,backs);
  batches(scene,box,marker,faces);
  buildMedianBarrier(scene,start,end,elevation);
  const {fieldMaterials,windowLight,fieldUltra}=buildFarmland(scene,{maps,treeAsset,batches,software});
  const linkFinish=buildMappedLinks(scene,batches,{light:maps.light,climate:maps.climate,asphalt,gravel:maps.gravel,grass:maps.grass,quality:{lite:software},treeAsset});
  const roadsideFinish=buildRoadsideFinish(scene,start,end,elevation,isSurvey,maps);
  const weather=weatherSurfaces(road,[verge,gravel,...(isSurvey?[shoulder,apron]:[]),...fieldMaterials],maps.light,white);
  buildJunctions(scene,batches,road,white);
  const colorAdjust=new T.Color();
  function setSeason(preset,from=preset,blend=1){
    verge.userData.seasonTint.value.setHex(from.turf).lerp(colorAdjust.setHex(preset.turf),blend);
    for(const field of fieldMaterials){
      const {fieldIndex:index,crop,naturalTints}=field.userData;
      if(crop)crop.growth.value=T.MathUtils.lerp(from.growth,preset.growth,blend);
      if(index===undefined)continue;
      field.map=maps[preset.cover[index]];
      if(crop){
        crop.previousCrop.value=maps[from.cover[index]];
        crop.cropBlend.value=crop.previousCrop.value===field.map?1:blend;
      }
      field.color.setHex(from.fields[index]).lerp(colorAdjust.setHex(preset.fields[index]),blend);
      if(naturalTints)field.color.multiply(colorAdjust.setHex(naturalTints));
    }
  }
  return {...weather,setSeason,windowLight,fieldUltra(value,maxTextureSize){fieldUltra(value,maxTextureSize);roadsideFinish.visible=linkFinish.visible=!!value;}};
}
