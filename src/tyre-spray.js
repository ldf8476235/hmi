import * as T from 'three';

// The two rear tyre wakes of each nearby vehicle share a single draw.
// A moving particle is evaluated in vehicle space, then expanded in view space.
export function tyreSpray(world,climate){
  const particles=28, maxCars=36, count=particles*maxCars;
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3));
  geometry.setIndex([0,1,2,2,1,3]);
  const seed=new Float32Array(count*4);
  let state=81;
  for(let i=0;i<seed.length;i++){
    state=state*16807%2147483647;
    seed[i]=state/2147483647;
  }
  const anchors=new T.InstancedBufferAttribute(new Float32Array(maxCars*4),4,false,particles);
  const motion=new T.InstancedBufferAttribute(new Float32Array(maxCars*4),4,false,particles);
  anchors.setUsage(T.DynamicDrawUsage);
  motion.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('spraySeed',new T.InstancedBufferAttribute(seed,4));
  geometry.setAttribute('rearCentre',anchors);
  geometry.setAttribute('wakeMotion',motion);
  const dark={value:0};
  const material=new T.ShaderMaterial({
    uniforms:{weatherState:climate,night:dark},transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 spraySeed,rearCentre,wakeMotion;
      uniform vec4 weatherState;
      varying vec2 uvSpray;
      varying float mist;
      void main(){
        float age=fract(spraySeed.x+weatherState.w*(1.35+.62*spraySeed.y));
        vec2 back=wakeMotion.xy;
        vec2 side=vec2(back.y,-back.x);
        float speed=wakeMotion.z;
        float lateral=step(.5,spraySeed.z)*2.-1.;
        float inc=age*(1.1+speed*3.8);
        vec3 p=rearCentre.xyz;
        p.xz+=back*inc+side*lateral*(rearCentre.w+age*(spraySeed.w-.25)*.76);
        p.y+=inc*wakeMotion.w+.095+age*(.13+.53*spraySeed.y)*speed;
        vec4 view=viewMatrix*vec4(p,1.);
        float radius=(.085+age*(.28+.42*spraySeed.w))*(.68+.4*speed);
        view.xy+=position.xy*radius*vec2(1.25,.78);
        uvSpray=position.xy;
        mist=speed*(1.-age)*(1.-smoothstep(67.,125.,-view.z));
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      uniform float night;
      varying vec2 uvSpray;
      varying float mist;
      void main(){
        float soft=max(0.,1.-dot(uvSpray,uvSpray));
        vec3 tint=mix(vec3(.48,.56,.61),vec3(.105,.121,.145),night);
        gl_FragColor=vec4(tint,.15*mist*soft*soft);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='road-spray';
  mesh.frustumCulled=false;
  mesh.visible=false;
  mesh.renderOrder=3;
  world.add(mesh);
  let cars=0;
  return {
    begin(night){cars=0;dark.value=night;},
    emit(root,spec,kmh){
      if(!spec||!climate.value.x||!(kmh>9)||cars>=maxCars)return;
      const backX=Math.sin(root.rotation.y),backZ=Math.cos(root.rotation.y);
      const reach=spec.length*.415;
      const grade=-Math.tan(root.rotation.x);
      const p=root.position;
      anchors.setXYZW(cars,p.x+reach*backX,p.y+reach*grade,p.z+reach*backZ,spec.width*.409);
      motion.setXYZW(cars,backX,backZ,T.MathUtils.smoothstep(kmh,9,90),grade);
      cars++;
    },
    end(){
      mesh.visible=cars>0;
      if(!mesh.visible)return;
      geometry.instanceCount=particles*cars;
      anchors.needsUpdate=motion.needsUpdate=true;
    }
  };
}
