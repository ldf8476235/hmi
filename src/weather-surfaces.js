import {edgeLight} from './daylight.js';
import {finishLanePaint,roadGrain} from './road-finish.js';
// Road-space coordinates keep the cleared wheel paths on the lane through bends.
const roadHash = `
  float wxHash(vec2 p){
    vec3 v=fract(vec3(p.xyx)*.1031);
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
`;

export function weatherSurfaces(asphalt,surrounds,light,paint) {
  const rain={value:0}, snow={value:0}, time={value:0};
  const weather={wxRain:rain,wxSnow:snow,wxStone:{value:roadGrain()}};
  if(paint)finishLanePaint(paint,weather);
  asphalt.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,weather,{wxTime:time});
    shader.vertexShader='attribute float laneOffset; varying vec2 wxRoad;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nwxRoad=vec2(laneOffset,position.z);');
    shader.fragmentShader='varying vec2 wxRoad; uniform sampler2D wxStone; uniform float wxRain,wxSnow,wxTime;\n'+roadHash+
      shader.fragmentShader.replace('#include <map_fragment>',`
        vec4 wxGrain=texture2D(wxStone,wxRoad*.28);
        float dryVariation=texture2D(wxStone,wxRoad*vec2(.024,.0033)).a;
        float paving=texture2D(wxStone,wxRoad*vec2(.102,.0087)+.34).a;
        #ifdef USE_MAP
          // Change the orientation and phase of the photographed aggregate
          // gradually along the road, keeping the wear fixed to the pavement.
          vec2 rotatedUv=mat2(.86,.51,-.51,.86)*(vMapUv*vec2(.78,.62))+vec2(.29,.73);
          vec3 aggregate=mix(texture2D(map,vMapUv+dryVariation*.16).rgb,
                             texture2D(map,rotatedUv-dryVariation*.24).rgb,.28+.44*dryVariation);
          diffuseColor.rgb*=mix(vec3(.136,.133,.135),aggregate,.68);
        #endif
      `).replace('#include <color_fragment>',`
        #include <color_fragment>
        // The broad polished tracks survive at distance. Thin seams and the
        // visible depth of the stones fade out once their footprint is subpixel.
        float viewRange=length(vViewPosition);
        float footprint=min(1.,fwidth(wxRoad.x));
        float closeRoad=1.-smoothstep(18.,68.,viewRange);
        float travelBand=1.-smoothstep(7.15,7.50,abs(wxRoad.x));
        float lateralDry=mod(wxRoad.x,3.75)-1.875;
        float wander=.16*(dryVariation-.5)+.047*(paving-.5);
        float trackDist=abs(abs(lateralDry+wander)-.804);
        float tyres=(1.-smoothstep(.07,.50+footprint*.65,trackDist))
                    *(.44+.36*dryVariation+.20*paving)*travelBand;
        float strip=floor(wxRoad.x/3.75);
        float station=wxRoad.y+strip*31.;
        float block=floor(station/96.);
        float age=wxHash(vec2(strip,block));
        float along=mod(station,96.);
        float boundary=1.875-abs(lateralDry);
        float fine=1.-smoothstep(.03,.24,footprint);
        float seam=(1.-smoothstep(.012,.042+footprint,abs(lateralDry+1.69+.05*(paving-.5))))*fine;
        // Infrequent, staggered resurfacing, with a narrow sealed perimeter.
        float patchStart=6.+31.*wxHash(vec2(block,strip+3.5));
        float patchEnd=patchStart+6.+20.*age;
        float patchEdge=min(min(along-patchStart,patchEnd-along),boundary-.18);
        patchEdge+=.07*(paving-.5)+.025*(wxGrain.b-.5);
        float patched=step(.72,age);
        float aaPatch=clamp(fwidth(wxRoad.y),.045,.9);
        float repair=patched*smoothstep(-aaPatch,aaPatch,patchEdge);
        float tar=patched*(1.-smoothstep(.012,.06+footprint,abs(patchEdge)))*closeRoad;
        float blendAge=smoothstep(0.,14.,along)*(1.-smoothstep(80.,96.,along));
        float grit=wxGrain.b-.5;
        diffuseColor.rgb*=.92+.11*dryVariation+.085*paving+.33*grit*closeRoad-.21*tyres-.16*seam;
        diffuseColor.rgb*=1.+.10*blendAge*(age-.5)-.19*repair-.24*tar;
        // Soft occlusion at the median foot and a quieter, compacted inner strip.
        float inner=wxRoad.x+8.4;
        float edgeAO=.41+.59*smoothstep(.18,.98,inner);
        diffuseColor.rgb*=edgeAO*(.90+.10*smoothstep(.72,1.65,inner));
        float wxPuddle=0., wxCover=0.;
        if(wxRain>0.){
          float runnel=texture2D(wxStone,wxRoad*vec2(.047,.0107)).a;
          float basin=.56*runnel+.23*dryVariation+.21*paving+.10*tyres+.05*grit;
          wxPuddle=smoothstep(.34,.81,basin);
          diffuseColor.rgb*=.67-.25*wxPuddle;
        }else if(wxSnow>0.){
          float drift=texture2D(wxStone,wxRoad*vec2(.053,.021)).a;
          float scatter=texture2D(wxStone,wxRoad*vec2(.28,.085)).a;
          float edge=trackDist+.105*(scatter-.5)+.045*grit;
          float tracks=(1.-smoothstep(.08,.39+.24*footprint,edge))*travelBand;
          float slush=.34+.37*drift+.14*scatter+.09*grit;
          wxCover=mix(slush*(1.-tracks*.91),.87,smoothstep(6.9,7.65,abs(wxRoad.x)));
          diffuseColor.rgb*=1.-tracks*.35;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.69,.76)*(.88+.12*scatter),wxCover);
        }
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(.86-.23*tyres-.055*repair-.12*tar+.06*grit,.45,.96);
        roughnessFactor=mix(roughnessFactor,mix(.49,.225,wxPuddle)+.025*grit,wxRain);
        roughnessFactor=mix(roughnessFactor,mix(.37,.97,wxCover),wxSnow);
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 wxSlope=(wxGrain.rg-.5)*closeRoad*(.22-.07*tyres-.14*wxPuddle-.08*wxCover);
        if(wxPuddle>.02 && viewRange<46.){
          vec2 uv=wxRoad*4.5, cell=floor(uv);
          vec2 delta=fract(uv)-(.25+.5*vec2(wxHash(cell),wxHash(cell+91.)));
          float dropAge=fract(wxTime*1.47+wxHash(cell+23.));
          float r=length(delta), front=r-dropAge*.45;
          float ring=sin(front*82.)*exp(-abs(front)*24.)*(1.-dropAge)*smoothstep(0.,.10,dropAge);
          wxSlope+=delta/max(r,.02)*ring*.084*wxPuddle*(1.-smoothstep(16.,46.,viewRange));
        }
        normal=normalize(normal+mat3(viewMatrix)*vec3(wxSlope.x,0.,wxSlope.y));
      `).replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        // Wet asphalt still reflects the clouded sky, with a softer sun lobe.
        reflectedLight.directSpecular*=1.-wxRain*(.35+.27*wxPuddle);
        reflectedLight.indirectSpecular*=1.-.13*wxRain;
      `);
    edgeLight(shader,light,false);
  };
  asphalt.customProgramCacheKey=()=>'weathered-asphalt-v7';

  for (const mat of surrounds) {
    const original=mat.onBeforeCompile.bind(mat), key=mat.customProgramCacheKey();
    mat.customProgramCacheKey=()=>key+'-weathered-ground-v2';
    mat.onBeforeCompile=(shader,renderer)=>{
      original(shader,renderer);
      Object.assign(shader.uniforms,weather);
      shader.vertexShader='varying vec2 wxGround;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nwxGround=position.xz;');
      shader.fragmentShader='uniform sampler2D wxStone; uniform float wxRain,wxSnow; varying vec2 wxGround;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        diffuseColor.rgb*=1.-.20*wxRain;
        if(wxSnow>0.){
          float coverage=.54+.32*texture2D(wxStone,wxGround*.014).a+
                         .09*texture2D(wxStone,wxGround*.12).a;
          ${mat.userData.roadShoulder?'coverage=mix(.83,coverage,smoothstep(.0,1.7,marginM.x));':''}
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.63,.70,.77),coverage*wxSnow);
        }`);
      if(mat.userData.roadShoulder){
        shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          float vergeWater=(1.-smoothstep(.18,.8,marginM.y))*.09;
          roughnessFactor=mix(roughnessFactor,.46-vergeWater+.09*grit,wxRain);
          diffuseColor.rgb*=1.-wxRain*(.17+.12*dust);
        `);
      }
    };
  }
  return {rain,snow,time};
}

