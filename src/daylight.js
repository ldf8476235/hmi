import * as T from 'three';

// X,Z displacement per metre of caster height, direct-light weight, night weight.
// A finite grazing limit keeps the projections local at dawn and dusk.
export function solarProjection(value,sun,direct,cloud,night){
  const scale=1/Math.max(.28,sun.y);
  return value.set(-sun.x*scale,-sun.z*scale,
    direct*(1-.96*cloud)*T.MathUtils.smoothstep(sun.y,.02,.20),night);
}

// Flatten simple, stationary building envelopes onto the ground. Only their
// shared sunlight uniform changes. No per-frame traversal or shadow map.
export function buildingShadows(scene,items,light,base){
  if(!items.length)return;
  const mat=new T.ShaderMaterial({
    uniforms:{solarCast:light,baseY:{value:base}},transparent:true,depthWrite:false,
    vertexShader:`
      uniform vec4 solarCast;
      uniform float baseY;
      varying float strength;
      void main(){
        vec3 world=(instanceMatrix*vec4(position,1.)).xyz;
        world.xz+=solarCast.xy*max(0.,world.y-baseY);
        world.y=baseY;
        vec4 v=modelViewMatrix*vec4(world,1.);
        strength=.43*solarCast.z*(1.-smoothstep(460.,1250.,-v.z));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying float strength;
      void main(){gl_FragColor=vec4(.055,.083,.117,strength);}
    `
  });
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,items.length);
  const obj=new T.Object3D();
  items.forEach(([x,y,z,w,h,d,angle],i)=>{
    obj.position.set(x,y,z);obj.scale.set(w,h,d);obj.rotation.y=angle;
    obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);
  });
  mesh.computeBoundingSphere();mesh.boundingSphere.radius+=45;
  mesh.name='fixed-building-projection';
  scene.add(mesh);
}

// Project the sun onto each sampled cross section, following its local tangent.
export function edgeLight(shader,light,outer){
  shader.uniforms.solarCast=light;
  shader.vertexShader='attribute vec3 edgeFrame; varying vec3 projected; uniform vec4 solarCast;\n'+
    shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      projected=vec3(dot(edgeFrame.xy,solarCast.xy),edgeFrame.z,solarCast.z);
    `);
  shader.fragmentShader='varying vec3 projected; uniform vec4 solarCast;\n'+
    shader.fragmentShader.replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      float penumbra=.045+min(.42,fwidth(projected.y)*.55);
      ${outer?`
        // The beam is raised above the ground. Leave the gap below it open.
        float reach=max(0.,-projected.x);
        float shade=smoothstep(.34*reach-penumbra,.34*reach+penumbra,projected.y)
                   *(1.-smoothstep(.84*reach-penumbra,.84*reach+penumbra,projected.y));
        shade*=smoothstep(.04,.23,reach)*step(-2.,projected.y);
      `:`
        float reach=1.29*max(0.,projected.x);
        float shade=1.-smoothstep(reach-penumbra,reach+penumbra,projected.y+.13);
      `}
      reflectedLight.directDiffuse*=1.-.86*shade*projected.z;
      reflectedLight.directSpecular*=1.-.93*shade*projected.z;
    `);
}

// Static reflector anchors and lane paint respond to headlamp range without a new light.
export function reflectiveFinish(material,light,marker){
  material.customProgramCacheKey=()=>marker?'rail-lens-v1':'lane-paint-v1';
  material.onBeforeCompile=shader=>{
    shader.uniforms.solarCast=light;
    shader.fragmentShader='uniform vec4 solarCast;\n'+shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float r=length(vViewPosition);
      float beam=smoothstep(.60,.96,vViewPosition.z/max(r,.01));
      float returnLight=beam*(1.-smoothstep(45.,${marker?'225.':'132.'},r));
      totalEmissiveRadiance+=solarCast.w*returnLight*${marker?'vec3(3.25,1.52,.25)':'vec3(.146,.158,.174)'};
      `);
  };
}
