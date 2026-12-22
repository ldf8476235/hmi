import * as T from 'three';

// Each streak is a narrow camera-facing quad. Projection of its velocity sets its
// direction on screen, including the apparent wind of a moving vehicle.
export function precipitation(snow) {
  const count = snow ? 2700 : 4900;
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, -1,1,0, 1,1,0],3));
  geometry.setIndex([0,1,2,2,1,3]);
  const seeds=new Float32Array(count*4);
  let random=1907;
  for(let i=0;i<seeds.length;i++) {
    random=random*16807%2147483647;
    seeds[i]=random/2147483647;
  }
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4));
  geometry.instanceCount=count;
  const uniforms={
    clock:{value:0}, cameraVelocity:{value:new T.Vector3()}, floorY:{value:0},
    sunset:{value:0}, night:{value:0}, viewportY:{value:900},
    beamOrigin:{value:new T.Vector3()}, beamAxis:{value:new T.Vector2(0,-1)}
  };
  const material=new T.ShaderMaterial({
    uniforms,defines:snow?{SNOW:1}:{},transparent:true,depthWrite:false,
    side:T.DoubleSide,
    vertexShader:`
      attribute vec4 seed;
      uniform float clock,floorY,viewportY,night,sunset;
      uniform vec3 cameraVelocity,beamOrigin;
      uniform vec2 beamAxis;
      varying vec2 shape;
      varying float opacity, variation, beam;
      void main(){
        vec3 span=mix(vec3(40.,26.,40.),vec3(108.,50.,108.),step(.68,seed.w));
        float t=clock,phase=seed.z*35.;
        vec2 gust=vec2(sin(t*.43+phase),cos(t*.32+seed.x*17.));
        #ifdef SNOW
          vec3 velocity=vec3(.55+1.1*seed.y,-mix(.65,2.2,seed.x),.32);
          vec3 drift=t*velocity + vec3(gust.x*.68,sin(t*.79+phase)*.10,gust.y*.57);
        #else
          vec3 velocity=vec3(1.8+seed.y,-mix(12.,20.,seed.x),.8);
          vec3 drift=t*velocity;
        #endif
        vec3 rel=mod(seed.xyz*span+drift-cameraPosition+.5*span,span)-.5*span;
        vec3 p=cameraPosition+rel;
        vec3 view=(viewMatrix*vec4(p,1.)).xyz;
        float depth=max(.1,-view.z);
        float pixelWorld=2.*depth/(projectionMatrix[1][1]*viewportY);
        shape=position.xy; variation=seed.y;
        vec2 delta=p.xz-beamOrigin.xz;
        float along=dot(delta,beamAxis);
        float sideways=abs(dot(delta,vec2(-beamAxis.y,beamAxis.x)));
        beam=smoothstep(0.,3.,along)*(1.-smoothstep(20.,65.,along))*
          (1.-smoothstep(.9,3.+max(along,0.)*.18,sideways))*
          (1.-smoothstep(.7,3.4,abs(p.y-beamOrigin.y)));
        opacity=smoothstep(.5,2.8,depth)*(1.-smoothstep(.34,.50,length(rel.xz/span.xz)))*
          smoothstep(floorY-.08,floorY+.22,p.y);
        #ifdef SNOW
          float radius=max(pixelWorld*.68,mix(.009,.041,seed.w));
          float angle=t*(seed.z-.5)*2.+phase;
          vec2 rot=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*vec2(shape.x,shape.y*(.66+.28*seed.x));
          view.xy+=rot*radius;
          opacity*=.57+.36*seed.y;
        #else
          vec3 motion=mat3(viewMatrix)*(velocity-cameraVelocity);
          vec2 projected=motion.xy+view.xy*motion.z/depth;
          vec2 axis=projected/max(.001,length(projected));
          vec2 crossAxis=vec2(-axis.y,axis.x);
          float halfLength=clamp(length(projected)*.010,.032,.32);
          view.xy+=axis*shape.y*halfLength+crossAxis*shape.x*max(pixelWorld*.65,.006);
          opacity*=mix(.21,.58,seed.w);
        #endif
        gl_Position=projectionMatrix*vec4(view,1.);
      }`,
    fragmentShader:`
      uniform float night,sunset;
      varying vec2 shape;
      varying float opacity,variation,beam;
      void main(){
        #ifdef SNOW
          float edge=1.-smoothstep(.4,1.,length(shape));
          vec3 color=mix(vec3(.86,.91,.97),vec3(.16,.21,.31),night);
        #else
          float edge=(1.-smoothstep(.18,1.,abs(shape.x)))*(1.-smoothstep(.45,1.,abs(shape.y)));
          vec3 color=mix(vec3(.53,.63,.72),vec3(.075,.11,.17),night);
        #endif
        color+=vec3(.82,.76,.62)*beam*max(night,sunset*.32);
        gl_FragColor=vec4(color,edge*opacity);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=5;
  mesh.visible=false;
  return mesh;
}
