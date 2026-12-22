import * as T from 'three';
import {forward,railX} from './section.js';
import {rampOpening} from './junctions.js';

// Cross-section of one pressed steel panel, viewed end-on. The three crests
// face the traffic; one indexed profile replaces the original pair of flat boxes.
const section=[
  [.014,.336],[.039,.349],[.029,.370],
  [-.035,.415],[-.047,.446],[-.035,.476],[.035,.511],
  [-.035,.552],[-.048,.587],[-.035,.614],[.035,.648],
  [-.035,.689],[-.048,.725],[-.034,.753],[.026,.790],
  [.037,.813],[.014,.832]
];
// A single 4 m pressing. All beams reuse this baked finish, right down to
// the joint washers, so moving past a splice adds no extra mesh or light.
export function galvanizedRailMaterial(){
  const canvas=document.createElement('canvas');
  const w=canvas.width=1024,h=canvas.height=128,ctx=canvas.getContext('2d');
  const surface=ctx.createLinearGradient(0,0,0,h);
  for(const [p,color] of [[0,'#e6ebec'],[.08,'#c3cacb'],[.47,'#bdc4c6'],
    [.80,'#bac0c0'],[.94,'#9a9e9b'],[1,'#818687']])surface.addColorStop(p,color);
  ctx.fillStyle=surface;ctx.fillRect(0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h);
  let seed=8942;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<pixels.data.length;i+=4){
    const grain=(rand()+rand()-1)*14;
    for(let k=0;k<3;k++)pixels.data[i+k]+=grain;
  }
  ctx.putImageData(pixels,0,0);
  for(let n=0;n<85;n++){
    ctx.fillStyle=rand()>.45?'#49575a0d':'#edf6ff0d';
    ctx.fillRect(rand()*w,rand()*h,8+rand()*102,1+rand()*1.2);
  }
  const joint=ctx.createLinearGradient(0,0,63,0);
  joint.addColorStop(0,'#49525852');joint.addColorStop(.59,'#a5abab24');
  joint.addColorStop(.60,'#e3eaef85');joint.addColorStop(.64,'#3c41498c');
  joint.addColorStop(.69,'#434d5340');joint.addColorStop(1,'#59646a00');
  ctx.fillStyle=joint;ctx.fillRect(0,0,63,h);
  // Washer and pressed bolt head shaded into the steel, with a faint drip.
  for(const x of [11,31])for(const y of [13,47,83,114]){
    const wash=ctx.createLinearGradient(x,y,x,y+14);
    wash.addColorStop(0,'#44463d30');wash.addColorStop(1,'#5f604f00');
    ctx.fillStyle=wash;ctx.fillRect(x-2,y,5,14);
    const cap=ctx.createRadialGradient(x-1,y-1,.25,x,y,4.9);
    cap.addColorStop(0,'#f0f3f3');cap.addColorStop(.53,'#a7aeae');
    cap.addColorStop(.70,'#48535b');cap.addColorStop(1,'#49545500');
    ctx.fillStyle=cap;ctx.fillRect(x-5,y-5,10,10);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.56,metalness:.33});
}

// The dark housing stays dark. Only the front-facing lens returns light
// near the viewing axis, fading after the headlamp's useful range.
export function outerReflectorMaterial(light){
  const material=new T.MeshStandardMaterial({color:0xe5e6d9,roughness:.39,metalness:.08});
  material.customProgramCacheKey=()=>'outer-rail-white-prism';
  material.onBeforeCompile=shader=>{
    shader.uniforms.solarCast=light;
    shader.fragmentShader='uniform vec4 solarCast;\n'+shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float markerDistance=length(vViewPosition);
      float alignment=smoothstep(.62,.97,vViewPosition.z/max(.01,markerDistance));
      float face=smoothstep(.5,.94,dot(normal,normalize(vViewPosition)));
      float returned=alignment*face*(1.-smoothstep(45.,225.,markerDistance));
      totalEmissiveRadiance+=vec3(2.35,2.25,1.87)*solarCast.w*returned;
      `);
  };
  return material;
}

export function corrugatedRailGeometry(){
  const positions=[],indices=[],uv=[];
  const bottom=section[0][1],height=section.at(-1)[1]-bottom;
  for(let i=0;i<section.length;i++){
    const [x,y]=section[i];
    positions.push(x,y,-.5,x,y,.5);
    const t=(y-bottom)/height;
    uv.push(0,t,1,t);
    if(i){
      const j=i*2;
      indices.push(j-2,j-1,j,j,j-1,j+1);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function outerRailSegment(d,side,elevation,survey){
  if(rampOpening(d,side)||(survey&&rampOpening(d+4,side)))return null;
  const x=railX(d,side,'outside'),next=railX(d+4,side,'outside');
  const z=-forward(d),dz=forward(d+4)-forward(d),y=elevation(d);
  const angle=-Math.atan2(next-x,dz);
  return {
    post:[x+side*.068,y+.373,z,.12,.746,.15,angle],
    beam:[(x+next)/2,(y+elevation(d+4))/2,z-dz/2,1,1,Math.hypot(next-x,dz)+.025,angle+(side<0?Math.PI:0)],
    reflector:d%24===0?[x-side*.014,y+.849,z,.095,.083,.065,angle]:null
  };
}
