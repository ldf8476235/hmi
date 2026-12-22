import * as THREE from 'three';

const vertexShader = `
varying vec2 coord;
varying vec3 normalWorld;
varying vec3 positionWorld;
void main() {
  coord = uv;
  normalWorld = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.);
  positionWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = `
uniform sampler2D daylight, night, surface;
uniform vec3 sun;
uniform float drift;
varying vec2 coord;
varying vec3 normalWorld;
varying vec3 positionWorld;
void main() {
  vec3 n = normalize(normalWorld);
  vec3 view = normalize(cameraPosition - positionWorld);
  float incidence = dot(n, sun);
  float lit = smoothstep(-.105, .17, incidence);
  float diffuse = pow(max(incidence, 0.), .58);
  vec3 terrain = texture2D(daylight, coord).rgb;
  vec2 cloudUV = vec2(fract(coord.x + drift), coord.y);
  float clouds = smoothstep(.12, .92, texture2D(surface, cloudUV).b);
  float shadow = smoothstep(.12, .9, texture2D(surface, cloudUV + vec2(.0018,.0008)).b);
  terrain *= 1. - .29 * shadow;
  vec3 day = mix(terrain, vec3(.94,.955,1.), clouds * .96);
  vec3 nightColor = texture2D(night, coord).rgb;
  vec3 color = day * (.025 + .99 * diffuse);
  color += nightColor * (1. - lit) * (1. - .65 * clouds);
  float ocean = 1. - smoothstep(.07, .65, texture2D(surface, coord).g);
  float spec = pow(max(dot(n, normalize(sun + view)), 0.), 65.);
  color += vec3(.55,.54,.46) * ocean * spec * lit * (1. - clouds);
  float rim = pow(1. - max(dot(n, view), 0.), 3.5);
  color += vec3(.19,.48,.82) * rim * (.075 + .85 * smoothstep(-.18,.54,incidence));
  gl_FragColor = vec4(color, 1.);
}`;

const atmosphereShader = `
uniform vec3 sun;
varying vec3 normalWorld;
varying vec3 positionWorld;
void main(){
  vec3 n = normalize(normalWorld);
  float edge = abs(dot(n, normalize(cameraPosition-positionWorld)));
  float light = smoothstep(-.22,.55,dot(sun,n));
  float intensity = smoothstep(.01,.32,edge);
  gl_FragColor = vec4(.24,.56,.98, intensity * intensity * (.04 + .55*light));
}`;

export async function createPlanet(canvas, reducedMotion) {
  const renderer = new THREE.WebGLRenderer({canvas, alpha:true, antialias:true, powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 30);
  const scene = new THREE.Scene();
  const globe = new THREE.Group();
  globe.rotation.order = 'ZXY';
  scene.add(globe);
  const loader = new THREE.TextureLoader();
  const files = ['earth_day_4096.jpg','earth_night_4096.jpg','earth_bump_roughness_clouds_4096.jpg'];
  const textures = await Promise.all(files.map(file => loader.loadAsync('/textures/' + file)));
  textures.forEach(texture => {
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  });

  const sun = { value: new THREE.Vector3() };
  const drift = { value: 0 };
  const sphere = new THREE.SphereGeometry(1, 144, 96);
  globe.add(new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: {
      daylight:{value:textures[0]}, night:{value:textures[1]}, surface:{value:textures[2]}, sun, drift
    }
  })));
  const air = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
    vertexShader, fragmentShader:atmosphereShader, uniforms:{sun}, side:THREE.BackSide,
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending
  }));
  air.scale.setScalar(1.025);
  globe.add(air);

  const angles = {day:-.88, dusk:-1.7, night:-2.78};
  let angle = angles.day, goal = angle, zoom = 1, orbiting = !reducedMotion;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    const radiusInView = .9 * Math.min(1,camera.aspect);
    camera.position.z = Math.sqrt(1 + (1/(Math.tan(THREE.MathUtils.degToRad(17.5))*radiusInView*zoom))**2);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  function reset() {
    globe.rotation.set(.22,-1.94,-.18,'ZXY');
    zoom = 1;
    resize();
  }
  reset();
  function scale(factor) {
    zoom = THREE.MathUtils.clamp(zoom*factor,.68,1.5);
    resize();
  }
  function rotate(dx,dy) {
    globe.rotation.y += dx*.005;
    globe.rotation.x = THREE.MathUtils.clamp(globe.rotation.x + dy*.005,-1.45,1.45);
  }
  const pointers = new Map();
  function span() {
    const [a,b] = [...pointers.values()];
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const before = pointers.size === 2 ? span() : 0;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if (before > 0) scale(span()/before);
    else if (pointers.size === 1) rotate(event.clientX-previous.x,event.clientY-previous.y);
  });
  canvas.addEventListener('lostpointercapture',event => pointers.delete(event.pointerId));
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    scale(Math.exp(-Math.sign(event.deltaY)*.055));
  }, {passive:false});
  canvas.addEventListener('keydown',event=>{
    const keys = {ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
    if (keys[event.key]) {event.preventDefault(); rotate(...keys[event.key]);}
    if (event.key === '+' || event.key === '=') scale(1.1);
    if (event.key === '-') scale(1/1.1);
  });

  let last = performance.now();
  renderer.setAnimationLoop(now=>{
    const dt = Math.min(.05, Math.max(0,(now-last)/1000));
    last = now;
    if (document.hidden) return;
    if (orbiting && !pointers.size) {
      globe.rotation.y += dt*.018;
      drift.value = (drift.value + dt*.00026) % 1;
    }
    angle = reducedMotion ? goal : THREE.MathUtils.damp(angle, goal, 3.0, dt);
    sun.value.set(Math.sin(angle),.33,Math.cos(angle)).normalize();
    renderer.render(scene,camera);
  });
  return {setMode:mode=>{goal=angles[mode];}, setSpin:value=>{orbiting=value;}, scale, reset};
}
