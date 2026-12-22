import {edgeLight} from './daylight.js';
import * as T from 'three';

// A single repeatable tile for the carriageway and paint. RG stores the slope
// of the aggregate, B its height and A a smooth 16-cell variation field.
// Mip filtering averages out the stones when the road is seen at a grazing angle.
export function roadGrain(){
  const size=256,mask=size-1;
  const data=new Uint8Array(size*size*4);
  let seed=183413;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)>>>24);
  const stones=Uint8Array.from({length:size*size},random);
  const field=Uint8Array.from({length:16*16},random);
  const height=(x,y)=>stones[(y&mask)*size+(x&mask)];
  const tile=(x,y)=>field[(y&15)*16+(x&15)];
  const smooth=t=>t*t*(3-2*t);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const k=(y*size+x)*4;
    const i=x>>4,j=y>>4,u=smooth((x&15)/16),v=smooth((y&15)/16);
    const top=tile(i,j)*(1-u)+tile(i+1,j)*u;
    const bottom=tile(i,j+1)*(1-u)+tile(i+1,j+1)*u;
    data[k]=128+.49*(height(x-1,y)-height(x+1,y));
    data[k+1]=128+.49*(height(x,y-1)-height(x,y+1));
    data[k+2]=height(x,y);
    data[k+3]=top*(1-v)+bottom*v;
  }
  const texture=new T.DataTexture(data,size,size);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.magFilter=T.LinearFilter;
  texture.generateMipmaps=true;
  texture.anisotropy=2;
  texture.needsUpdate=true;
  return texture;
}

// Compose with the headlamp return already installed on the surveyed markings.
export function finishLanePaint(material,weather){
  const compile=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-mineral-beads';
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    Object.assign(shader.uniforms,weather);
    shader.vertexShader='varying vec2 paintMeter;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          paintMeter=(instanceMatrix*vec4(position,1.)).xz;
        #else
          paintMeter=position.xz;
        #endif
      `);
    shader.fragmentShader='varying vec2 paintMeter; uniform sampler2D wxStone; uniform float wxRain,wxSnow;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec4 beads=texture2D(wxStone,paintMeter*.32);
        float worn=smoothstep(.58,.94,beads.a)*smoothstep(.56,.86,beads.b);
        float agePaint=texture2D(wxStone,paintMeter*vec2(.04,.016)).a;
        float chalk=.85+.12*agePaint+.16*(beads.b-.5)-.38*worn;
        diffuseColor.rgb*=chalk*(1.-.16*wxRain);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.75,.79),wxSnow*(.33+.29*agePaint));
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(.71,.41,wxRain)+.10*wxSnow+.12*(beads.b-.5);
      `).replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        totalEmissiveRadiance*=mix(.87,1.16,agePaint)*(1.-.21*wxRain-.24*wxSnow);
      `);
  };
}

// Distances are measured on each existing section, even through widening and tapers.
// Every row is stored in increasing world X, so the opposing strip runs backwards.
export function shoulderDistances(rows,side){
  const distances=new Float32Array(rows.length*4);
  rows.forEach((row,i)=>{
    const w=Math.abs(row[3]-row[2]);
    if(side>0)distances[4*i+1]=distances[4*i+2]=w;
    else distances[4*i]=distances[4*i+3]=w;
  });
  return distances;
}

export function finishShoulder(material,gravel,light){
  material.userData.roadShoulder=true;
  material.customProgramCacheKey=()=>'shoulder-margin-2';
  material.onBeforeCompile=shader=>{
    shader.uniforms.edgeStone={value:gravel};
    shader.vertexShader='attribute vec2 shoulderDistance; varying vec2 marginM;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nmarginM=shoulderDistance;');
    shader.fragmentShader='varying vec2 marginM; uniform sampler2D edgeStone;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        // Weathering only, never a new stripe. Preserve the surveyed paint at x=0.
        vec3 stone=texture2D(edgeStone,vMapUv*1.38).rgb;
        float grit=clamp(dot(stone,vec3(.68,1.35,.47)),0.,1.);
        float edge=marginM.y+.52*(grit-.46)+.12*sin(vMapUv.y*1.7+grit);
        float dust=1.-smoothstep(.06,1.30,edge);
        float joint=1.-smoothstep(.045,.31,marginM.x);
        float dirtLine=1.-smoothstep(.015,.055+min(.26,fwidth(marginM.y)),abs(edge-.38));
        diffuseColor.rgb*=.87+.19*grit-.14*joint-.14*dirtLine;
        vec3 fines=mix(stone*.66,vec3(.205,.166,.117)*(.42+grit),.65);
        diffuseColor.rgb=mix(diffuseColor.rgb,fines,.54*dust);
        diffuseColor.rgb*=.61+.39*smoothstep(.0,.44,marginM.y);
      `);
    edgeLight(shader,light,true);
  };
}

// Diffuse contact beneath the existing elevated deck. One static, feathered mesh,
// with no depth writes, light sources, shadow maps or moving vehicle projections.
export function bridgeContact(){
  const xyz=[],rgba=[],indices=[];
  const edge=[-6,-2,2,6];
  let last=-Infinity;
  return {
    row(d,left,right,z){
      const base=xyz.length/3;
      for(let i=0;i<8;i++){
        const x=(i<4?left:right)+edge[i%4];
        const strength=[0,.14,.41,.52,.52,.41,.14,0][i];
        xyz.push(x,-1.865,z);
        rgba.push(.003,.005,.009,strength);
        if(i && d===last+4){
          const b=base+i,a=b-8;
          indices.push(a-1,a,b-1,b-1,a,b);
        }
      }
      last=d;
    },
    addTo(scene,light){
      if(!indices.length)return;
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(rgba,4));
      geo.setIndex(indices);
      const mat=new T.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,toneMapped:false});
      mat.onBeforeCompile=shader=>{
        shader.uniforms.solarCast=light;
        shader.vertexShader='uniform vec4 solarCast;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          transformed.xz+=solarCast.xy*(6.6*solarCast.z);
        `);
      };
      scene.add(new T.Mesh(geo,mat));
    }
  };
}
