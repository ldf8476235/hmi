import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {exteriorFinish} from './surface-climate.js';
import {villagePoint,ground,boundary,orchards,streets} from './village-9600-plan.js';

// Build the apron and alley texture once. Keep the original agricultural
// surface visible between the settlement boundary and the approach tracks.
function groundMap(trees,software){
  const canvas=document.createElement('canvas');
  canvas.width=software?1024:2048;
  canvas.height=software?512:1024;
  const g=canvas.getContext('2d');
  g.scale(canvas.width/1616,canvas.height/840);
  g.translate(-288,332);
  g.fillStyle='#94856e';g.fillRect(288,-332,1616,840);
  function stroke(line,w,color){
    g.beginPath();
    line.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
    g.lineJoin='round';g.lineCap='round';
    g.strokeStyle=color;g.lineWidth=w;g.stroke();
  }
  const ring=[...boundary,boundary[0]];
  stroke(ring,31,'#61633c');
  stroke(ring,13,'#646841');
  for(const [s,t,h] of trees){
    const r=h*1.48;
    const shade=g.createRadialGradient(s,t,0,s,t,r);
    shade.addColorStop(0,'#1b2516e0');shade.addColorStop(.5,'#354527a9');
    shade.addColorStop(1,'#45572e00');
    g.fillStyle=shade;g.fillRect(s-r,t-r,2*r,2*r);
  }
  for(const [w,line] of streets)stroke(line,w+4.5,'#756b57');
  for(const [w,line] of streets){
    stroke(line,w+1.6,'#aa9e85');
    stroke(line,w,w>10?'#bbb5a3':'#afa58e');
    if(w>9){
      for(const side of [-1,1]){
        const dx=line.at(-1)[0]-line[0][0],dy=line.at(-1)[1]-line[0][1];
        const offset=side*1.66/Math.hypot(dx,dy);
        stroke(line.map(([x,y])=>[x-dy*offset,y+dx*offset]),.91,'#82796544');
      }
    }
  }
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

function footprint(polygon,y,apron=false){
  const shape=new T.Shape(polygon.map(([s,t])=>new T.Vector2(s,-t)));
  const geometry=new T.ShapeGeometry(shape);
  const {position,uv}=geometry.attributes;
  for(let i=0;i<position.count;i++){
    const s=position.getX(i),t=-position.getY(i),[x,z]=villagePoint(s,t);
    position.setXYZ(i,x,y,z);
    if(apron)uv.setXY(i,(s-288)/1616,1-(t+332)/840);
    else uv.setXY(i,s/17,t/18);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Outbound strips end at a field track or the toe of the embankment.
// They sit below the village floor so no triangle crosses a courtyard.
function approachGeometry(){
  const parts=[];
  for(const [width,line] of streets){
    for(let i=1;i<line.length;i++){
      const [u,v]=line[i-1],[s,t]=line[i];
      if(Math.min(u,s)>=420&&Math.max(u,s)<1730&&Math.min(v,t)>=-170&&Math.max(v,t)<415)continue;
      const r=width*.49/Math.hypot(s-u,t-v);
      const a=(v-t)*r,b=(s-u)*r;
      parts.push(footprint([[u+a,v+b],[u-a,v-b],[s-a,t-b],[s+a,t+b]],-1.915));
    }
  }
  const merged=mergeGeometries(parts);
  parts.forEach(g=>g.dispose());
  return merged;
}

export function villageGround(scene,maps,trees,software){
  const surface=new T.MeshStandardMaterial({map:groundMap(trees,software),roughness:.96});
  surface.customProgramCacheKey=()=>'east-courtyard-ground-1';
  surface.onBeforeCompile=shader=>{
    shader.uniforms.villageStone={value:maps.gravel};
    shader.fragmentShader='uniform sampler2D villageStone;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
        #include <map_fragment>
        vec2 repeatUV=vMapUv*vec2(133.,67.);
        float grain=texture2D(villageStone,repeatUV).g;
        diffuseColor.rgb*=clamp(.76+1.2*grain,.73,1.32);
      `);
  };
  exteriorFinish(surface,maps.climate,'paving');
  const pads=[boundary,[[368,-197],[411,-197],[417,-149],[366,-146]]]
    .map(poly=>footprint(poly,ground,true));
  scene.add(new T.Mesh(mergeGeometries(pads),surface));
  pads.forEach(geo=>geo.dispose());
  const gravel=new T.MeshStandardMaterial({map:maps.gravel,color:0xd2c6a3,roughness:.94});
  exteriorFinish(gravel,maps.climate,'paving');
  scene.add(new T.Mesh(approachGeometry(),gravel));
  const floor=new T.MeshStandardMaterial({map:maps.grass,color:0x99ae70,roughness:.95});
  exteriorFinish(floor,maps.climate,'grass');
  const parts=orchards.map(poly=>footprint(poly,-1.949));
  const rows=mergeGeometries(parts);
  parts.forEach(g=>g.dispose());
  scene.add(new T.Mesh(rows,floor));
}
