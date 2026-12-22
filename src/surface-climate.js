// A shared uniform drives the small surfaces outside the main carriageway.
// x = rain, y = snowfall, z = crop growth, w = wind time in seconds.
export function exteriorFinish(material,climate,kind){
  const compile=material.onBeforeCompile.bind(material);
  const key=material.customProgramCacheKey();
  const roof=kind==='roof',grass=kind==='grass',paved=kind==='paving';
  material.customProgramCacheKey=()=>key+'-exterior-'+kind;
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.outdoorClimate=climate;
    shader.vertexShader='varying vec3 surfacePlace;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        vec4 patchPosition=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          patchPosition=instanceMatrix*patchPosition;
        #endif
        surfacePlace=(modelMatrix*patchPosition).xyz;
      `);
    shader.fragmentShader='uniform vec4 outdoorClimate; varying vec3 surfacePlace;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float surfaceRain=outdoorClimate.x;
        float surfaceSnow=outdoorClimate.y;
        ${grass?`
          float growing=outdoorClimate.z;
          vec3 dormant=vec3(.218,.152,.089)*(.65+diffuseColor.g);
          diffuseColor.rgb=mix(dormant,diffuseColor.rgb,.13+.87*growing);
        `:''}
        diffuseColor.rgb*=1.-surfaceRain*${roof?'.26':'.21'};
        if(surfaceSnow>0.){
          vec2 landPoint=surfacePlace.xz;
          float ridge=.5+.25*sin(dot(landPoint,vec2(.35,.16)))+.25*sin(dot(landPoint,vec2(1.61,-.79)));
          float snowWeight=${paved?'.30+.18*ridge':roof?'.71+.19*ridge':'.57+.28*ridge'};
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.73,.80),surfaceSnow*snowWeight);
        }
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,${grass?'.77':roof?'.54':'.45'},surfaceRain);
        roughnessFactor=mix(roughnessFactor,.91,surfaceSnow);
      `);
  };
  return material;
}
