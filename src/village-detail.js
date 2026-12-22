import {buildingShadows} from './daylight.js';
import {exteriorFinish} from './surface-climate.js';
import * as T from 'three';
import {worldPoint,northAngle} from './section.js';

const baseY = -2;
const pitchedRoof = () => {
  const geometry = new T.BufferGeometry();
  const a=[-.5,0,-.5], b=[.5,0,-.5], c=[.5,0,.5], d=[-.5,0,.5], u=[-.5,1,0], v=[.5,1,0];
  geometry.setAttribute('position',new T.Float32BufferAttribute([a,u,v,a,v,b,d,c,v,d,v,u,a,d,u,b,v,c].flat(),3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute([
    0,0,0,1,4,1, 0,0,4,1,4,0, 0,0,4,0,4,1, 0,0,4,1,0,1,
    0,0,1,0,.5,.4, 0,0,.5,.4,1,0
  ],2));
  geometry.computeVertexNormals();
  return geometry;
};

// The three local 1024 x 384 facade images share these four window openings.
// Store each in its own channel, retaining the mullions and mip-filtering at range.
function windowMask(){
  const w=256,h=96,bytes=new Uint8Array(w*h*4);
  [58,266,665,843].forEach((left,k)=>{
    for(let y=123;y<244;y+=4){
      for(let x=left+2;x<left+126;x+=4){
        if(Math.abs(y-163)<3||Math.abs(x-left-42)<3||Math.abs(x-left-87)<3)continue;
        bytes[((h-1-(y>>2))*w+(x>>2))*4+k]=255;
      }
    }
  });
  const mask=new T.DataTexture(bytes,w,h);
  mask.generateMipmaps=true;mask.minFilter=T.LinearMipmapLinearFilter;
  mask.magFilter=T.LinearFilter;mask.needsUpdate=true;
  return mask;
}
function houseFront(map,mask,light){
  const mat=new T.MeshLambertMaterial({map});
  mat.customProgramCacheKey=()=>'village-window-1';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.panes={value:mask};
    shader.uniforms.duskLight=light;
    shader.fragmentShader='uniform sampler2D panes; uniform float duskLight;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float eave=1.-smoothstep(.79,1.,vMapUv.y);
        float foot=smoothstep(0.,.26,vMapUv.y);
        diffuseColor.rgb*=1.64*(.61+.39*eave)*(.60+.40*foot);
      `).replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(duskLight>.001){
          // Stable per-house occupancy, shared across both driving directions.
          vec4 pick=fract(vColor.r*vec4(11.31,23.51,38.23,61.49));
          float rooms=dot(texture2D(panes,vMapUv),smoothstep(vec4(.71),vec4(.94),pick));
          totalEmissiveRadiance+=rooms*duskLight*vec3(.89,.41,.135);
        }
      `);
  };
  return mat;
}

export function villageBuildings(scene,batches,houses,textures){
  const mask=windowMask(),windowLight={value:0};
  const walls=[[],[],[]], roofs=[], ridges=[], yards=[], gates=[], details=[];
  const fadedTile=new T.Color(0xe1d9cb);
  const roofColors=[0x85837f,0x9f9482,0x657e8b,0x50687b,0xb16f5c,0x847974,0xb8b5a9];
  for(const [lon,lat,width,depth,height,style] of houses){
    const [x,z]=worldPoint([lon,lat]);
    const angle=-northAngle+Math.PI/2+(style%3-1)*.04;
    const cs=Math.cos(angle),sn=Math.sin(angle);
    const add=(items,dx,y,dz,w,h,d,color)=>{
      items.push([x+dx*cs+dz*sn,baseY+y,z-dx*sn+dz*cs,w,h,d,angle,color]);
    };
    const rise=1.35+(style%3)*.32;
    const weathering=.81+.19*Math.sin(lon*76341+lat*92477);
    add(walls[style%3],0,height/2,0,width,height,depth,new T.Color(weathering,weathering,weathering));
    const tileTint=new T.Color(roofColors[style]).lerp(fadedTile,.34);
    add(roofs,0,height,0,width+.75,rise,depth+.85,tileTint);
    add(ridges,0,height+rise,0,width+.88,.18,.24,0x66605a);
    // The enclosed entrance yard is only a few metres deep, leaving room for the lane.
    const edge=depth/2+3.4,wallHeight=1.65,entry=2.8;
    // Reuse the yard batch and stay inside the existing walls.
    add(yards,0,.012,depth/2+1.67,width*.965,.024,3.34,[0x908678,0x847b6e,0x998d7d][style%3]);
    add(yards,-entry/2,wallHeight/2,edge,width-entry,wallHeight,.22,0xb7a797);
    for(const side of [-1,1])add(yards,side*width*.49,wallHeight/2,depth/2+1.65,.22,wallHeight,3.5,0xb1a18e);
    // A shallow lintel over the existing entrance, contained within the yard.
    add(ridges,(width-entry)/2,2.08,edge-.14,entry+.28,.16,.66,roofColors[style]);
    add(gates,(width-entry)/2,1.0,edge,entry,2.0,.14,[0x655646,0x435c5b,0x74685e][style%3]);
    add(ridges,-entry/2,wallHeight+.04,edge,width-entry+.12,.13,.33,0x8b8273);
    if(style%3===0)add(details,width*.31,height+rise*.65,depth*.21,.48,1.42,.58,0x916e56);
  }
  buildingShadows(scene,walls.flat(),textures.light,baseY+.042);
  const box=new T.BoxGeometry();
  const dull=color=>new T.MeshLambertMaterial({color});
  // Reuse the window-free brickwork across the top of the facade atlas.
  const side=new T.MeshLambertMaterial({map:textures.facades[0]});
  side.customProgramCacheKey=()=>'village-gable-1';
  side.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float y=vMapUv.y;
      vec2 brick=vec2(vMapUv.x,.735+.25*abs(fract(y*1.55)*2.-1.));
      vec3 masonry=texture2D(map,brick).rgb;
      float footing=1.-smoothstep(.15,.16,y);
      float shade=(.56+.44*smoothstep(0.,.25,y))*(1.-.35*smoothstep(.84,1.,y));
      diffuseColor.rgb*=mix(1.61*masonry,vec3(.132,.119,.104),footing)*shade;
    `);
  };
  walls.forEach((items,i)=>{
    const facade=houseFront(textures.facades[i],mask,windowLight);
    batches(scene,box,[side,side,side,side,facade,facade],items,true);
  });
  const roof=new T.MeshStandardMaterial({map:textures.tile,roughness:.83,side:T.DoubleSide});
  roof.customProgramCacheKey=()=>'village-tile-v2';
  roof.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float tile=vMapUv.x*7.;
      float grooves=(1.-smoothstep(.03,.15,fract(tile)))*(1.-smoothstep(.18,.8,fwidth(tile)));
      float courses=cos(vMapUv.y*91.)*(1.-smoothstep(.05,.19,fwidth(vMapUv.y)));
      float painted=step(vColor.r+.035,vColor.b);
      vec3 metal=mix(vec3(.052,.119,.175),vec3(.14,.212,.244),vMapUv.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,metal,.73*painted);
      diffuseColor.rgb*=(1.-.38*grooves+.085*courses)*(1.-.22*smoothstep(.85,1.,vMapUv.y));
    `);
  };
  exteriorFinish(roof,textures.climate,'roof');
  batches(scene,pitchedRoof(),roof,roofs,true);
  for(const items of [ridges,yards,details,gates])batches(scene,box,dull(0xffffff),items,true);
  return windowLight;
}
