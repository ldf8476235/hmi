import * as T from 'three';

// The default 4 m contact map is unchanged. In ultra, lazily bake a finer
// 2 m atlas using compact tree roots and oriented building footprints.
export function groundContact(){
  const width=1024,height=4096,cell=4;
  const pixels=new Uint8Array(width*height),sources=[];
  const active={value:0},contactMap={value:null};
  let standard=null,fine=null;
  function stamp(x,z,rx,rz,strength,foot=null){
    sources.push([x,z,rx,rz,strength,foot]);
    const u=x/cell+width/2-.5,v=(1536-z)/cell-.5;
    const a=rx/cell,b=rz/cell;
    for(let j=Math.max(1,Math.ceil(v-b));j<=Math.min(height-2,v+b);j++){
      for(let i=Math.max(1,Math.ceil(u-a));i<=Math.min(width-2,u+a);i++){
        const r=Math.max(0,1-((u-i)/a)**2-((v-j)/b)**2);
        const index=j*width+i;
        pixels[index]=Math.max(pixels[index],Math.round(strength*r*r*(3-2*r)));
      }
    }
  }
  function texture(data,w,h){
    const map=new T.DataTexture(data,w,h,T.RedFormat);
    map.magFilter=T.LinearFilter;
    map.minFilter=T.LinearMipmapLinearFilter;
    map.generateMipmaps=true;
    map.needsUpdate=true;
    return map;
  }
  function fineContact(){
    const w=width*2,h=height*2,res=cell/2,data=new Uint8Array(w*h);
    for(const [x,z,rx,rz,strength,foot] of sources){
      const X=foot?.rx??rx*.65,Z=foot?.rz??rz*.65;
      const angle=foot?.angle??0,c=Math.cos(angle),s=Math.sin(angle);
      const half=foot?.box?Math.hypot(X,Z)+1.65:Math.max(X,Z);
      const u=x/res+w/2-.5,v=(1536-z)/res-.5,pad=half/res;
      for(let iy=Math.max(1,Math.ceil(v-pad));iy<=Math.min(h-2,Math.floor(v+pad));iy++){
        for(let ix=Math.max(1,Math.ceil(u-pad));ix<=Math.min(w-2,Math.floor(u+pad));ix++){
          const dx=(ix-u)*res,dz=(v-iy)*res;
          const A=c*dx-s*dz,B=s*dx+c*dz;
          let coverage;
          if(foot?.box){
            const border=Math.max(Math.abs(A)-X,Math.abs(B)-Z);
            coverage=1-T.MathUtils.smoothstep(border,-.35,1.65);
          }else{
            coverage=Math.max(0,1-(A/X)**2-(B/Z)**2);
          }
          const k=iy*w+ix;
          const amount=Math.round(Math.min(164,strength*1.16)*coverage*coverage*(3-2*coverage));
          data[k]=Math.max(data[k],amount);
        }
      }
    }
    return texture(data,w,h);
  }
  function setUltra(on,maxTextureSize){
    if(on&&maxTextureSize>=height*2)fine??=fineContact();
    contactMap.value=on&&fine?fine:standard;
    active.value=on?1:0;
  }
  function apply(materials){
    standard=texture(pixels,width,height);
    contactMap.value=standard;
    for(const material of materials){
      const compile=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
      material.customProgramCacheKey=()=>key+'-field-contact-2';
      material.onBeforeCompile=(shader,renderer)=>{
        compile(shader,renderer);
        shader.uniforms.contactMap=contactMap;
        shader.uniforms.ultraContact=active;
        shader.vertexShader='varying vec2 contactUV;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>',`#include <begin_vertex>
          contactUV=vec2(.5+position.x/${width*cell}.,(1536.-position.z)/${height*cell}.);`);
        shader.fragmentShader='uniform sampler2D contactMap; uniform float ultraContact; varying vec2 contactUV;\n'+
          shader.fragmentShader.replace('#include <alphatest_fragment>',`
            #include <alphatest_fragment>
            float groundContactMask=texture2D(contactMap,contactUV).r;
            if(ultraContact>.5){
              vec3 earth=diffuseColor.rgb*vec3(1.10,.91,.72);
              diffuseColor.rgb=mix(diffuseColor.rgb,earth,groundContactMask*.50);
            }
            diffuseColor.rgb*=1.-groundContactMask;
          `);
      };
    }
  }
  return {stamp,apply,setUltra};
}
