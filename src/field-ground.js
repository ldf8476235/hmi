import * as T from 'three';
import { worldPoint } from './section.js';
import { buildFullLandscape } from './field-landscape.js';
import routes from './extended-routes.js';
import {farmFoilGLSL} from './farm-relief.js';

// Transition only while changing seasons. The remainder of a drive uses
// one source texture for each parcel and the original map coordinates.
function fieldMaterial(map, color, rowDepth, sample = false, software = false, ultraField = {value:0}) {
  if(software)return new T.MeshLambertMaterial({map,color,vertexColors:sample});
  const material = new T.MeshStandardMaterial({ map, color, roughness: 1, vertexColors: sample });
  const previousCrop={value:map},cropBlend={value:1},growth={value:1};
  material.userData.crop={previousCrop,cropBlend,growth};
  material.customProgramCacheKey = () => sample ? 'sample-field-v5' : 'classic-field-v2';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{previousCrop,cropBlend,growthLevel:growth,ultraField});
    shader.uniforms.rowDepth = { value: rowDepth };
    const edgeHeader=sample?'varying vec4 edgeInfo; varying float edgeKind;\n':'';
    shader.vertexShader = edgeHeader+(sample?'attribute vec4 parcelEdge; attribute float parcelKind;\n':'')+
      'varying vec2 fieldUV;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>', '#include <uv_vertex>\nfieldUV = uv;'+
      (sample?'edgeInfo=parcelEdge;edgeKind=parcelKind;':'')
    );
    const shapes=sample ? `
      float fieldHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float fieldNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(fieldHash(i),fieldHash(i+vec2(1.,0.)),f.x),
                   mix(fieldHash(i+vec2(0.,1.)),fieldHash(i+1.),f.x),f.y);
      }
    ` : '';
    shader.fragmentShader = edgeHeader+`
      uniform float rowDepth,cropBlend,growthLevel,ultraField;
      uniform sampler2D previousCrop;
      varying vec2 fieldUV;
      vec3 cropTexel(sampler2D nextCrop,vec2 p){
        vec3 c=texture2D(nextCrop,p).rgb;
        if(cropBlend<1.)c=mix(texture2D(previousCrop,p).rgb,c,cropBlend);
        return c;
      }
    `+shapes +(sample?farmFoilGLSL:'') +
      shader.fragmentShader.replace('#include <map_fragment>', sample ? `
        vec2 p=fieldUV;
        float broad=fieldNoise(p*.17);
        float medium=fieldNoise(p*vec2(.86,.32)+broad);
        float growth=fieldNoise(p*vec2(2.6,1.2)+medium);
        float phase=p.x*35.+1.4*fieldNoise(p*vec2(.15,.4));
        float resolved=1.-smoothstep(.4,2.6,fwidth(phase));
        float rows=sin(phase)*resolved;
        vec2 q=mat2(.83,.55,-.55,.83)*p;
        vec3 tex1=cropTexel(map,p*.81);
        vec3 tex2=cropTexel(map,q*.48+.31);
        vec3 tex=mix(tex1,tex2,.52+.22*(broad-.5));
        // Existing CC0 ground photographs supply detail, broad growth/thinning removes tile repetition.
        tex=mix(tex,vec3(dot(tex,vec3(.24,.63,.13))),.19);
        float mottling=.70+.26*broad+.21*medium+.10*growth;
        float wetSoil=smoothstep(.37,.74,.72*medium+.28*growth);
        float winterSoil=1.-smoothstep(.0,.39,growthLevel);
        vec3 soil=vec3(.24,.19,.14)*(.67+.65*broad);
        tex=mix(tex,soil,.20*winterSoil);
        diffuseColor.rgb *= tex*(.97+.18*wetSoil)*mottling*(1.+rowDepth*rows*(1.12-.29*growthLevel));
        float grain=fieldNoise(p*vec2(2.63,1.91));
        float border=min(min(edgeInfo.x,edgeInfo.z-edgeInfo.x),
                         min(edgeInfo.y,edgeInfo.w-edgeInfo.y));
        if(edgeKind<1.2){
          // Narrower subplots and headlands within each existing field.
          // edgeKind is constant within a parcel and shared by both directions.
          float crosswise=step(.91,edgeKind);
          float metre=mix(edgeInfo.x,edgeInfo.y,crosswise);
          float span=mix(edgeInfo.z,edgeInfo.w,crosswise);
          float count=floor(2.+fract(edgeKind*48.)*5.);
          float slot=metre/max(1.,span)*count;
          float rowWidth=span/count;
          float bankDist=min(fract(slot),1.-fract(slot))*rowWidth;
          float detail=1.-smoothstep(.65,3.,fwidth(metre));
          float strip=fract((floor(slot)+1.)*.618+edgeKind*23.);
          vec3 maturity=mix(vec3(.76,.88,.80),vec3(1.18,1.055,.95),strip);
          diffuseColor.rgb*=maturity;
          float narrow=(1.-smoothstep(.16,.75,bankDist+.36*(medium-.5)))*detail;
          vec3 earth=mix(vec3(.095,.087,.04),vec3(.22,.167,.095),broad);
          diffuseColor.rgb=mix(diffuseColor.rgb,earth,.74*narrow);
          float pass=abs(mod(metre+edgeKind*13.,13.4)-6.7);
          float tracks=1.-smoothstep(.13,.48,abs(pass-.92));
          diffuseColor.rgb*=1.-.17*tracks*detail*smoothstep(2.,6.,border);
          // A grass/soil fringe creeps into plantings instead of a perfectly cut texture seam.
          float weed=(1.-smoothstep(.1,2.+medium*2.4,border+(grain-.5)*1.6));
          vec3 fringe=mix(vec3(.155,.116,.067),vec3(.081,.134,.042),growthLevel)*(.76+.51*growth);
          diffuseColor.rgb=mix(diffuseColor.rgb,fringe,weed*(.38+.28*medium));
        }else if(edgeKind>1.7){
          // Two worn wheel bands separated by a broken green centre.
          float y=edgeInfo.y-edgeInfo.w*.5+.44*sin(edgeInfo.x*.042);
          float ruts=1.-smoothstep(.28,.57,abs(abs(y)-.69)+(growth-.5)*.23);
          float verge=smoothstep(.91,1.8,abs(y));
          diffuseColor.rgb*=mix(.66,1.22,ruts);
          vec3 vergeColor=mix(vec3(.154,.113,.066),vec3(.098,.135,.047),growthLevel);
          diffuseColor.rgb=mix(diffuseColor.rgb,vergeColor*(.7+.5*medium),.39*verge);
        }

      ` : `
        diffuseColor.rgb*=cropTexel(map,vMapUv);
        float phase = fieldUV.x * 47.;
        float resolved = 1. - smoothstep(.45, 2.8, fwidth(phase));
        float row = sin(phase + .22 * sin(fieldUV.y * .9)) * resolved;
        float patches = sin(fieldUV.x * .57 + sin(fieldUV.y * .21)) * sin(fieldUV.y * .36);
        diffuseColor.rgb *= 1. + rowDepth * row + .10 * patches;
      `);
    if(sample){
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        if(ultraField>.5&&edgeKind<1.2){
          float terrainRange=length(vViewPosition);
          float detailFade=1.-smoothstep(105.,360.,terrainRange);
          float relief,crop,mud,ridge;
          farmFoil(fieldUV,edgeInfo,edgeKind,growthLevel,relief,crop,mud,ridge);
          vec3 dPdx=dFdx(-vViewPosition),dPdy=dFdy(-vViewPosition);
          vec3 sy=cross(dPdy,normal),sx=cross(normal,dPdx);
          float det=dot(dPdx,sy);
          float signDet=det<0.?-1.:1.;
          vec3 grad=signDet*(dFdx(relief)*sy+dFdy(relief)*sx)/max(abs(det),.000001);
          normal=normalize(normal-grad*detailFade*.74);
          // Damp soil holds darker in the grooves; broad texture still
          // controls the crop and colour seen in the surrounding fields.
          vec3 loam=mix(vec3(.137,.095,.061),vec3(.24,.174,.104),clamp(mud,0.,1.));
          diffuseColor.rgb=mix(diffuseColor.rgb,loam,(.12+.14*(1.-ridge))*detailFade*(1.-crop));
          diffuseColor.rgb*=1.+detailFade*(.18*crop+.12*ridge-.082*(1.-ridge));
          roughnessFactor=clamp(roughnessFactor-.14*crop*detailFade,.65,1.);
        }
      `);
    }
  };
  return material;
}

export function buildFieldGround(scene, { furrows, green, grass }, treeAsset, software, contact, settlements) {
  const ultraField={value:0};
  const groundMaterial=(map,color,rowDepth,sample=false)=>fieldMaterial(map,color,rowDepth,sample,software,ultraField);
  const fields = [
    groundMaterial(green, 0xb9d383, .24),
    groundMaterial(grass, 0xd4bf8b, .27),
    groundMaterial(furrows, 0xc9ae88, .17),
    groundMaterial(green, 0xaac174, .20)
  ];
  fields.forEach((material,index)=>{material.userData.fieldIndex=index;});
  const track = groundMaterial(furrows, 0xdac4a0, 0);
  const bank = groundMaterial(grass, 0xb9c491, 0);
  const [originX, originZ] = worldPoint(routes.east.lineWGS84[0]);
  const [endX, endZ] = worldPoint(routes.east.lineWGS84.at(-1));
  const length = Math.hypot(endX-originX, endZ-originZ);
  const dx = (endX-originX)/length, dz = (endZ-originZ)/length;
  const project=(x,d)=>[originX+dx*d-dz*x,originZ+dz*d+dx*x];
  const sample=[
    groundMaterial(green,0x879f67,.16,true),groundMaterial(grass,0xc2ae78,.18,true),
    groundMaterial(furrows,0xa89372,.15,true),groundMaterial(green,0x66874b,.12,true),
    groundMaterial(furrows,0x9f8964,0,true),groundMaterial(grass,0x738451,0,true)
  ];
  sample.slice(0,4).forEach((material,index)=>{
    material.userData.fieldIndex=index;
    material.userData.naturalTints=[0xbfd7b4,0xe6e0c1,0xd6c7bb,0xabc4a2][index];
  });
  const a=-1080,b=Math.ceil((length+1080)/12)*12;
  const alignment=points=>points.map(p=>{
    const [wx,wz]=worldPoint(p),x=wx-originX,z=wz-originZ;
    return [x*dx+z*dz,-x*dz+z*dx];
  });
  // Adjacent parcels sample their irregular boundaries at different intervals.
  // A recessed soil plane covers the narrow gaps without modifying crop geometry.
  const [cx,cz]=project(0,(a+b)/2);
  const subsoil=new T.Mesh(new T.PlaneGeometry(9200,b-a).rotateX(-Math.PI/2),
    new T.MeshLambertMaterial({color:0x75694f,depthWrite:false}));
  // Draw after the sky (-10), before all terrain. On long triangles the depth
  // precision at grazing angles is insufficient for a small vertical offset.
  subsoil.renderOrder=-1;
  subsoil.position.set(cx,-2.16,cz);
  subsoil.rotation.y=Math.atan2(-dx,-dz);
  scene.add(subsoil);
  const groups = new Map();
  function clipped(material,left,right,from,to,across=false){
    if(from<a)parcel(material,left,right,from,Math.min(a,to),across);
    if(to>b)parcel(material,left,right,Math.max(b,from),to,across);
  }
  function parcel(material, left, right, from, to, across = false) {
    if (!groups.has(material)) groups.set(material, { positions: [], uvs: [], indices: [] });
    const { positions, uvs, indices } = groups.get(material);
    const first = positions.length / 3;
    for (const [x,d] of [[left,from],[right,from],[left,to],[right,to]]) {
      positions.push(originX + dx*d - dz*x, -2, originZ + dz*d + dx*x);
      uvs.push((across ? d : x)/4.2, (across ? -x : d)/4.2);
    }
    indices.push(first,first+1,first+2,first+2,first+1,first+3);
  }
  const lengths = [139,83,172,116,201,97,152];
  for (const side of [-1,1]) {
    const edges = side > 0 ? [0,123,238,438,720,1450,4600] : [0,-70,-178,-351,-660,-1450,-4600];
    for (let band=0; band<edges.length-1; band++) {
      const edge = edges[band+1], inner = edges[band], outer = edge-side*1.35;
      const phase = side>0 ? -66+band*17 : -19-band*13;
      for (let start=phase-4800; start<length+4600; start+=960) {
        let d=start;
        lengths.forEach((width,i)=>{
          const left=Math.min(inner,outer), right=Math.max(inner,outer);
          clipped(fields[(i+band*3+(side>0?0:2))%4],left,right,d,d+width-1.35,(i+band)%3===1);
          clipped(track,left,right,d+width-1.35,d+width);
          d+=width;
        });
        clipped(band===0?track:bank,Math.min(edge,outer),Math.max(edge,outer),start,d);
      }
    }
  }
  for (const [material,{positions,uvs,indices}] of groups) {
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs,2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh=new T.Mesh(geometry,material);
    mesh.receiveShadow=true;
    scene.add(mesh);
  }
  const reliefBanks=buildFullLandscape(scene,treeAsset,project,sample,{length,contact,settlements,east:alignment(routes.east.lineWGS84),west:alignment(routes.west.lineWGS84)});
  return {materials:[...groups.keys(),...sample],setUltra(value){ultraField.value=value?1:0;reliefBanks.visible=!!value;}};
}
