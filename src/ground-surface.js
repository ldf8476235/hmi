import * as T from 'three';

// Keep the same turf palette from the window to the horizon. The satellite
// image supplies parcel-scale variation, not raw highlights from roofs and soil.
function turfMaterial(map, green, dry, useParcels) {
  const material = new T.MeshStandardMaterial({map, roughness: .98});
  material.userData.seasonTint={value:new T.Color(0xffffff)};
  material.customProgramCacheKey = () => useParcels ? 'parcel-turf' : 'slope-turf-v2';
  material.onBeforeCompile = shader => {
    shader.uniforms.seasonTint=material.userData.seasonTint;
    shader.uniforms.liveTurf = {value:green};
    shader.uniforms.dryTurf = {value:dry};
    shader.vertexShader = (useParcels?'':'attribute float bankFraction; varying float bankT;\n') + 'varying vec2 turfMetres;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nturfMetres=position.xz;' + (useParcels?'':'bankT=bankFraction;')
    );
    shader.fragmentShader = (useParcels?'':'varying float bankT;\n') + `
      varying vec2 turfMetres;
      uniform sampler2D liveTurf, dryTurf;
      uniform vec3 seasonTint;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 base = diffuseColor.rgb;
      vec2 p = turfMetres;
      vec2 rotated = mat2(.86,.51,-.51,.86)*p;
      const vec3 weights=vec3(.25,.59,.16);
      float dry=dot(texture2D(dryTurf,rotated*.19).rgb,weights);
      float green=dot(texture2D(liveTurf,p*.51).rgb,weights);
      float broad=dot(texture2D(liveTurf,rotated*.045).rgb,weights);
      float fine=smoothstep(.015,.31,mix(green,dry,.42));
      float grazing=1.-smoothstep(45.,270.,length(vViewPosition));
      float parcel=${useParcels ? 'smoothstep(-.065,.115,(base.g-base.r)/(base.g+base.r+.025))' : '.42'};
      vec3 olive=mix(vec3(.137,.143,.058),vec3(.088,.121,.044),parcel);
      float variation=.93+.13*smoothstep(.014,.29,broad);
      diffuseColor.rgb=seasonTint * olive * variation * mix(1.,.79+.40*fine,grazing);
      ${useParcels?'':`
      // Mottled gravel on the shoulder, dry earth on the face and a darker toe.
      float speckle=smoothstep(.055,.27,dry);
      float soilPatch=smoothstep(.105,.22,broad+.08*fine);
      float bare=(1.-smoothstep(.04,.22,bankT+.14*(broad-.15)))*(.48+.36*speckle);
      bare=max(bare,.38*soilPatch*smoothstep(.12,.42,bankT)*(1.-smoothstep(.69,.98,bankT)));
      vec3 dryBank=mix(vec3(.105,.082,.051),vec3(.225,.177,.113),speckle);
      diffuseColor.rgb=mix(diffuseColor.rgb,dryBank,bare);
      diffuseColor.rgb*=1.-.19*smoothstep(.72,.99,bankT);
      ` }
    `);
  };
  return material;
}

export const corridorGround = ({satellite,green,grass}) => turfMaterial(satellite,green,grass,true);
export const embankmentGround = ({green,grass}) => turfMaterial(grass,green,grass,false);
