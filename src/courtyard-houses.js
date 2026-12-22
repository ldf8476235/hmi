import * as T from 'three';
import {exteriorFinish} from './surface-climate.js';
import {buildingShadows} from './daylight.js';

// A shallow raised ridge between two pitched planes. The vertical ends of
// the same mesh close the gables, avoiding a second material per dwelling.
function pitchedRoof(){
  const positions=[],uv=[];
  const profile=[[-.5,0],[-.026,.956],[-.018,1.025],[.018,1.025],[.026,.956],[.5,0]];
  function face(a,b,c){
    for(const p of [a,b,c]){
      positions.push(...p);
      uv.push(p[0]+.5,p[1]);
    }
  }
  for(let i=1;i<profile.length;i++){
    const [z,y]=profile[i-1],[nextZ,nextY]=profile[i];
    const a=[-.5,y,z],b=[.5,y,z],c=[-.5,nextY,nextZ],d=[.5,nextY,nextZ];
    face(a,c,b);face(b,c,d);
  }
  for(const side of [-.5,.5]){
    for(let i=1;i<profile.length;i++){
      const [z,y]=profile[i-1],[nextZ,nextY]=profile[i];
      const a=[side,0,0],b=[side,y,z],c=[side,nextY,nextZ];
      if(side>0)face(a,b,c);else face(a,c,b);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return geo;
}

function ceramicAndSheet(maps){
  const mat=new T.MeshStandardMaterial({map:maps.tile,roughness:.84});
  mat.customProgramCacheKey=()=>'courtyard-ridge-1';
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 roofCourse;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        float width=length(instanceMatrix[0].xyz);
        float pitch=length(vec2(length(instanceMatrix[1].xyz),.5*length(instanceMatrix[2].xyz)));
        roofCourse=vec3(uv*vec2(width,pitch),abs(normal.x));
      `);
    shader.fragmentShader='varying vec3 roofCourse;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
        vec3 tiles=texture2D(map,roofCourse.xy*vec2(.32,.41)).rgb;
        vec2 rib=roofCourse.xy*vec2(5.1,4.0);
        vec2 fade=1.-smoothstep(vec2(.13),vec2(.5),fwidth(rib));
        float wave=cos(rib.x*6.283185)*fade.x;
        float course=cos(rib.y*6.283185)*fade.y;
        float sheet=step(vColor.r+.025,vColor.b);
        vec3 clay=clamp(.64+tiles*2.36,.66,1.34)*(.97+.073*wave+.074*course);
        diffuseColor.rgb*=mix(clay,vec3(.97+.13*wave),sheet);
        diffuseColor.rgb*=1.-.25*smoothstep(.93,.995,vMapUv.y);
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.52,sheet);
      `);
  };
  exteriorFinish(mat,maps.climate,'roof');
  // Let the brick ends stay exposed in snow, even when both slopes are covered.
  const compile=mat.onBeforeCompile;
  mat.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      if(roofCourse.z>.9)diffuseColor.rgb=vec3(.345,.285,.215)*(.75+.18*vMapUv.y);
    `);
  };
  return mat;
}

function houseMaterial(maps,windowLight){
  // The single south-facing entrance uses the full facade. Other walls sample
  // just the brickwork above the lintels, so no doors open into a neighbour.
  const mat=new T.MeshLambertMaterial({map:maps.facades[0]});
  mat.customProgramCacheKey=()=>'courtyard-window-1';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.duskLight=windowLight;
    shader.vertexShader='varying float isFront;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nisFront=step(.9,normal.z);');
    shader.fragmentShader='uniform float duskLight; varying float isFront;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        vec2 masonryUV=vec2(vMapUv.x,.748+.24*abs(fract(vMapUv.y*1.48)*2.-1.));
        vec3 masonry=texture2D(map,mix(masonryUV,vMapUv,isFront)).rgb;
        float toe=smoothstep(.04,.27,vMapUv.y);
        float cap=smoothstep(.77,1.,vMapUv.y);
        diffuseColor.rgb*=masonry*1.60*(.63+.37*toe)*(1.-.36*cap);
      `).replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(duskLight>0. && isFront>.5){
          // Glass has a blue cast in the source photo. Exclude the central
          // doorway, keeping the window frames and vertical mullions dark.
          float pane=smoothstep(.012,.038,masonry.b-masonry.r);
          float room=floor(vMapUv.x*5.);
          float occupancy=smoothstep(.56,.80,fract(vColor.r*19.37+room*.387));
          pane*=step(.094,abs(vMapUv.x-.511));
          totalEmissiveRadiance+=vec3(.89,.445,.158)*occupancy*duskLight*pane;
        }
      `);
  };
  return mat;
}

export function courtyardHouses({scene,batches,maps,windowLight,ground,scale,point,rotation,software}){
  const houses=[],roofs=[],yards=[],masonry=[],details=[];
  const box=new T.BoxGeometry();
  function plot({u,v,width,depth,angle,seed,tile,wing,gate}){
    const [originX,originZ]=point(u,v);
    const theta=rotation-angle,c=Math.cos(theta),s=Math.sin(theta);
    const w=width*scale-.24,d=depth*scale-.24;
    if(w<3.8||d<4.8)return;
    const left=-w/2,right=w/2,rear=-d/2,front=d/2;
    let state=(seed*65537+Math.round(u*1237+v*3571))>>>0;
    const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const pick=list=>list[Math.floor(random()*list.length)];
    const tint=(color,factor)=>new T.Color(color).multiplyScalar(factor);
    const side=gate<0?-1:1;
    // All measurements here are metres in the parcel frame. A quarter turn
    // swaps local footprint extents and turns the entrance to face the yard.
    function add(items,x,z,span,run,y,h,color,turn=0){
      const across=Math.min(span,2*Math.max(0,right-Math.abs(x)));
      const along=Math.min(run,2*Math.max(0,front-Math.abs(z)));
      if(across<.01||along<.01)return;
      items.push([originX+x*c+z*s,ground+y,originZ-x*s+z*c,
        turn?along:across,h,turn?across:along,theta+turn*Math.PI/2,color]);
    }
    const baseMasonry=pick([0xb4a490,0x968a7c,0xb0a296,0x9a8c82,0xb9b2a4]);
    const plaster=tint(pick([0xffedd3,0xfff8ee,0xded8c7,0xe4e0da]),.83+random()*.29);
    const wallHeight=1.60+.43*random();
    const gateWidth=Math.min(w*.38,2.62+random()*.85);
    const gateX=side*(right-.63-gateWidth/2-random()*Math.min(.105*w,1.36));
    const gateZ=front-.23;
    const roofW=w*(.84+.15*random());
    const roofD=Math.min(d*(.34+random()*.15),5.25+2.3*random());
    const houseX=(w-roofW)*(.47-random()*.94);
    const houseZ=rear+roofD/2+.06;
    const yardStart=houseZ+roofD/2;
    const yardDepth=front-yardStart;
    const h=3.08+random()*.73;
    const rise=Math.min(1.97,roofD*(.182+.084*random()));
    const mainTile=tint(tile,.88+random()*.24);
    const sideTile=tint(wing,.85+random()*.25);
    add(houses,houseX,houseZ,roofW-.56,roofD-.66,h/2,h,plaster);
    add(roofs,houseX,houseZ,roofW,roofD,h,rise,mainTile);
    add(yards,0,(front+rear)*.5,w,d,.014,.042,pick([0xa59e8a,0xa39b90,0x948577,0xb6aa92,0xa59379]));
    for(const edge of [-1,1]){
      add(masonry,edge*(right-.09),0,.18,d,wallHeight*.5,wallHeight,baseMasonry);
    }
    add(masonry,0,rear+.09,w-.36,.18,wallHeight*.5,wallHeight,baseMasonry);
    for(const [a,b] of [[left+.18,gateX-gateWidth/2],[gateX+gateWidth/2,right-.18]]){
      add(masonry,(a+b)/2,gateZ,b-a,.23,wallHeight*.5,wallHeight,baseMasonry);
    }
    const gateH=wallHeight+.32+random()*.33;
    add(masonry,gateX,gateZ-.03,gateWidth,.15,gateH/2,gateH,pick([0x83483b,0x704238,0x4d5e63,0x525c51]));
    add(roofs,gateX,front-.58,gateWidth+.64,1.16,gateH,.26,pick([mainTile,sideTile]));
    if(!software){
      for(const dir of [-1,1])add(details,gateX+dir*gateWidth/2,front-.455,.36,.74,gateH/2,gateH+.08,0xc2b4a2);
      add(details,houseX,yardStart-.19,roofW-.09,.27,h-.07,.16,0x795d4b);
      add(details,houseX,yardStart+.02,Math.min(2.25,roofW*.26),.89,.099,.152,0xbfb4a5);
    }

    // Narrow courtyards omit the side room. On larger lots it occupies the
    // side opposite the gate, leaving the route to the main door open.
    if(w<6.2||yardDepth<3.8)return;
    const wingW=Math.min(w*(.21+.105*random()),3.9);
    const wingD=Math.min(10.2,yardDepth*(.51+random()*.36));
    const wingX=-side*(right-wingW/2-.19);
    const wingZ=yardStart+.28+wingD/2+(yardDepth-wingD-.55)*random()*.56;
    const wingH=2.39+random()*.64;
    add(houses,wingX,wingZ,wingW-.33,wingD-.39,wingH/2,wingH,tint(0xe6d9c3,.8+.18*random()),side);
    add(roofs,wingX,wingZ,wingW,wingD,wingH,.29+.105*wingW,sideTile,side);
    if(w>9&&yardDepth>6&&random()<.46){
      const shedW=Math.min(3.8,w*.24),shedD=Math.min(5.6,(yardDepth-2.4)*.62);
      const shedX=side*(right-shedW/2-.24),shedZ=yardStart+.28+shedD/2;
      add(masonry,shedX,shedZ,shedW-.28,shedD-.35,1.11,2.22,baseMasonry);
      add(roofs,shedX,shedZ,shedW,shedD,2.22,.29,sideTile,-side);
    }
  }

  function finish(){
    if(!houses.length)return;
    const paving=new T.MeshStandardMaterial({roughness:.95});
    const brick=new T.MeshLambertMaterial();
    exteriorFinish(paving,maps.climate,'paving');
    // Keep complete silhouettes at range. Drop only the small pilasters,
    // entrance steps and fascia when they resolve to less than a pixel.
    const layer=(items,geo,material)=>{if(items.length)batches(scene,geo,material,items);};
    layer(houses,box,houseMaterial(maps,windowLight));
    layer(roofs,pitchedRoof(),ceramicAndSheet(maps));
    layer(yards,box,paving);
    layer(masonry,box,brick);
    if(details.length){
      const bounds=new T.Box3();
      for(const [x,y,z] of details)bounds.expandByPoint(new T.Vector3(x,y,z));
      const center=bounds.getCenter(new T.Vector3()),radius=bounds.getSize(new T.Vector3()).length()*.5;
      const lod=new T.LOD(),near=new T.Group();
      lod.position.copy(center);
      near.position.copy(center).negate();
      batches(near,box,brick,details);
      lod.addLevel(near,0);
      lod.addLevel(new T.Group(),radius+410,.09);
      scene.add(lod);
    }
    if(!software)buildingShadows(scene,houses,maps.light,ground+.047);
  }
  return {plot,finish};
}
