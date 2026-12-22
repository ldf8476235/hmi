import * as T from 'three';
import {buildingShadows} from './daylight.js';
import {sitePoint,scale,rot,gardens,walkways,inPoly} from './service-plan.js';
import {nearServiceRoad} from './junctions.js';
import {serviceSurface} from './service-surface.js';
import {buildServiceBuildings} from './service-buildings.js';
import {buildServiceParking} from './service-parking.js';

export {sitePoint,withinServiceArea} from './service-plan.js';

// Replace the service polygons, internal roads, and coarse building footprints.
// Both mapped through roads and bridge approaches continue beyond these yards.
const replaced=new Set([22,23,46,47,48,49,50,51,52,53]);
export const replacedServiceFeature=index=>replaced.has(index);
export const serviceSpine=index=>index===54||index===57;
const ground=-1.815;

function inWalkway(x,y){
  for(const path of walkways){
    for(let k=1;k<path.length;k++){
      const [u,v]=path[k-1],dx=path[k][0]-u,dy=path[k][1]-v;
      const t=T.MathUtils.clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy),0,1);
      if((x-u-t*dx)**2+(y-v-t*dy)**2<22)return true;
    }
  }
  return false;
}

function landscaping(tree,quality){
  let state=55213;
  const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  const pitch=quality.lite?18:12.8;
  for(const [index,shape] of gardens.entries()){
    const xs=shape.map(p=>p[0]),ys=shape.map(p=>p[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const open=index===1||index===7;
    for(let row=0,v=minY+5;v<maxY;v+=pitch,row++){
      for(let u=minX+5+(row%2)*pitch*.42;u<maxX;u+=pitch){
        const x=u+(random()-.5)*5,y=v+(random()-.5)*5;
        if(!inPoly(x,y,shape)||inWalkway(x,y)||random()<(open?.57:.17))continue;
        if(index===0&&Math.abs(x-513)<29&&Math.abs(y-623)<35)continue;
        if(index===5&&x>1033&&y>854)continue;
        if(index===6&&x>1123&&x<1186&&y<1118)continue;
        if(index===9&&x>1105&&y>600)continue;
        tree(x,y,open?2.5+random()*1.9:3.25+random()*3.65);
      }
    }
  }
  // Shelter belts stop at the four entry and exit throats.
  for(const path of [
    [[309,1036],[316,761],[326,562],[337,453],[557,461],[680,468],[716,456]],
    [[318,1041],[450,1068],[511,1093],[552,1147],[638,1195],[764,1267]],
    [[770,500],[765,747],[760,906],[763,997]],
    [[943,495],[1014,550],[1108,617]],
    [[1198,591],[1239,768],[1279,947],[1348,1262],[1240,1302],[1088,1337],[1002,1360]],
    [[926,702],[932,845],[939,1058],[947,1283]]
  ]){
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
      const count=Math.floor(Math.hypot(dx,dz)/(quality.lite?17:10.6));
      for(let j=0;j<count;j++){
        const t=(j+.25+random()*.45)/count;
        tree(x+dx*t+random()*2-1,z+dz*t+random()*2-1,3.15+random()*2.6);
      }
    }
  }
}

function lightPools(solarCast){
  return new T.ShaderMaterial({
    uniforms:{solarCast},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 coord;
      void main(){
        coord=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec4 solarCast;
      varying vec2 coord;
      void main(){
        float pool=1.-smoothstep(.02,1.,dot(coord,coord));
        gl_FragColor=vec4(.98,.79,.53,.27*pool*solarCast.w);
      }`
  });
}

function yardLighting({add,glow,pool,textures,quality}){
  const pole=new T.MeshStandardMaterial({color:0x768182,metalness:.33,roughness:.62});
  const head=new T.MeshStandardMaterial({color:0xe3e3d7});
  head.customProgramCacheKey=()=>'service-pole-1';
  head.onBeforeCompile=shader=>{
    shader.uniforms.solarCast=textures.light;
    shader.fragmentShader='uniform vec4 solarCast;\n'+shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=solarCast.w*vec3(2.7,2.16,1.48);
      `);
  };
  for(const [u,v] of [[433,571],[445,770],[429,970],[603,604],[595,798],[591,960],
    [728,687],[720,896],[1015,717],[1026,884],[1053,1013],[1100,1192],[1170,794],
    [1206,953],[1245,1165],[1148,1263]]){
    add(pole,u,v,.43,.43,ground+4,8);
    add(pole,u,v,3.8,.36,ground+8,.19);
    add(head,u,v,4.3,1.12,ground+7.86,.18);
    if(!quality.lite)add(glow,u,v,49,51,ground+.068,1,0,undefined,pool);
  }
}

export function buildServiceArea(scene,batch,quality,treeAsset,textures){
  const scope=new T.Group();
  scope.name='gu-an-south-service-area';
  scene.add(scope);
  const box=new T.BoxGeometry(),pool=new T.PlaneGeometry().rotateX(-Math.PI/2);
  const batches=new Map(),shelter=[],trees=[];
  const glow=lightPools(textures.light);
  // Plan positions and horizontal sizes are in image pixels. Vertical dimensions
  // are in metres. Rotate each local X axis once into Three's XZ ground plane.
  function add(mat,u,v,w,l,y,h,angle=0,color=undefined,geo=box,shadow=false){
    const [x,z]=sitePoint(u,v);
    const key=mat.uuid+':'+geo.uuid+':'+shadow;
    if(!batches.has(key))batches.set(key,{mat,geo,shadow,items:[]});
    batches.get(key).items.push([x,y,z,w*scale,h,l*scale,rot-angle,color]);
  }
  function tree(u,v,height){
    const [x,z]=sitePoint(u,v);
    // Keep the trunk and crown off the pavement; filtered trees also cast no baked contact shadow.
    if(!nearServiceRoad(x,z,Math.max(1.25,height*.46)))trees.push([u,v,height]);
  }
  const site={add,scope,sitePoint,scale,rot,ground,quality,textures,box,glow,pool,shelter,tree};
  buildServiceBuildings(site);
  buildServiceParking(site);
  landscaping(tree,quality);
  serviceSurface(site,trees);
  yardLighting(site);
  buildingShadows(scope,shelter,textures.light,ground+.022);
  if(treeAsset&&trees.length){
    const t=new T.Object3D(),tint=new T.Color();
    const [cx,cz]=sitePoint(835,895);
    const mesh=treeAsset.mesh(trees.length,new T.Vector3(cx,ground,cz));
    trees.forEach(([u,v,h],i)=>{
      const [x,z]=sitePoint(u,v);
      t.position.set(x,ground,z);
      const w=h*(.79+.14*Math.sin(u*47+v));
      t.scale.set(w,h,w);
      t.rotation.y=(u+v*5.04)%6.28;
      t.updateMatrix();mesh.setMatrixAt(i,t.matrix);
      mesh.setColorAt(i,tint.setHex(0xb2bf95).multiplyScalar(.90+.14*Math.cos(i*1.71)));
    });
    scope.add(mesh);
  }
  for(const {geo,mat,items,shadow} of batches.values())batch(scope,geo,mat,items,shadow);
}
