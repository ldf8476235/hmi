import {assetUrl} from './assets.js';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {worldPoint} from './section.js';
import {createTreeVolume,treeVolumeLevel} from './tree-volume.js';

const directory='highway/trees/';
// The original 84-unit billboard, normalized to the baked tree's height.
const billboardSize=84/83.69017028808594;
const viewSize=256;
const viewPadding=16;
const viewStride=viewSize+2*viewPadding;
const atlasWidth=2*viewStride;
// The four atlases already contain leaf colour. Adjust only their chroma and
// exposure here, and tint the live/dry mix of the verge from the same state.
const foliage={
  spring:{crown:[1.11,1.04,.92],grass:[.98,1.17,.96],cutoff:.26},
  summer:{crown:[.91,1.02,1.04],grass:[.76,1.01,.92],cutoff:.29},
  autumn:{crown:[1.07,1.13,1.06],grass:[1.52,1.03,.78],cutoff:.24},
  winter:{crown:[1.25,1.18,1.13],grass:[1.29,.94,1.14],cutoff:.105}
};

function makeAtlas(images){
  const canvas=document.createElement('canvas');
  canvas.width=atlasWidth;
  canvas.height=viewSize;
  const ctx=canvas.getContext('2d');
  images.forEach((image,index)=>{
    const x=index*viewStride+viewPadding;
    ctx.drawImage(image,x,0);
    // Extend the outer pixels so filtering does not sample the other view.
    ctx.drawImage(image,0,0,1,viewSize,x-viewPadding,0,viewPadding,viewSize);
    ctx.drawImage(image,viewSize-1,0,1,viewSize,x+viewSize,0,viewPadding,viewSize);
  });
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

export async function loadRoadsideTree(loader){
  const seasons=['spring','summer','autumn','winter'];
  const atlases=new Map(await Promise.all(seasons.map(async season=>{
    const prefix=season==='summer'?'tree':season;
    const textures=await Promise.all([0,1].map(i=>loader.loadAsync(assetUrl(directory+prefix+'-view-'+i+'.png'))));
    return [season,makeAtlas(textures.map(texture=>texture.image))];
  })));
  const planes=[0,1].map(index=>{
    const plane=new T.PlaneGeometry(billboardSize,billboardSize);
    plane.translate(0,billboardSize/2,0).rotateY(index*Math.PI/2);
    const uv=plane.getAttribute('uv');
    const x=index*viewStride+viewPadding;
    for(let vertex=0;vertex<uv.count;vertex++){
      uv.setX(vertex,(x+uv.getX(vertex)*viewSize)/atlasWidth);
    }
    return plane;
  });
  const geometry=mergeGeometries(planes);
  planes.forEach(plane=>plane.dispose());
  // Crossed foliage cards left bright outlines with MSAA alpha-to-coverage.
  // Keep the season's cutout mask and leave alpha-to-coverage off on the cards.
  const material=new T.MeshLambertMaterial({
    map:atlases.get('summer'),side:T.DoubleSide,alphaTest:foliage.summer.cutoff
  });
  const grassTint=new T.Color();
  const batches=[];
  let volume=null,pending=null,ultra=false,currentWeather='sunny';
  const position=new T.Vector3();
  // Bounds are in the shared longitudinal (world Z) coordinate.
  const treeWindow={value:new T.Vector3()};
  let lastMin=Infinity,lastMax=Infinity;
  const batchSlack=8;
  function followWindow(min,max){
    const window=treeWindow.value;
    if(min===undefined){
      if(!window.z)return;
      window.z=0;lastMin=Infinity;lastMax=Infinity;
      for(const {m,lod} of batches){
        m.visible=true;
        if(lod)lod.autoUpdate=true;
      }
      return;
    }
    const entering=!window.z;
    window.set(min,max,1);
    if(!entering&&Math.abs(min-lastMin)<batchSlack&&Math.abs(max-lastMax)<batchSlack)return;
    lastMin=min;lastMax=max;
    for(const batch of batches){
      const {m}=batch;
      if(batch.min===undefined){
        batch.lod=m.parent?.isLOD?m.parent:null;
        batch.min=Infinity;batch.max=-Infinity;
        const matrix=m.instanceMatrix.array;
        for(let i=0;i<m.count;i++){
          position.fromArray(matrix,i*16+12).applyMatrix4(m.matrixWorld);
          batch.min=Math.min(batch.min,position.z);
          batch.max=Math.max(batch.max,position.z);
        }
      }
      // Override the old 1850m field-tree LOD only in this mode.
      if(entering&&batch.lod)batch.lod.autoUpdate=false;
      m.visible=batch.max>=min-batchSlack&&batch.min<=max+batchSlack;
    }
  }
  // Same placements/instance buffers as HD; the solid geometry is created only
  // when requested. Recompute bounds when swapping shapes to keep culling exact.
  function mesh(count,anchor=null){
    const m=new T.InstancedMesh(geometry,material,count);
    m.userData.roadsideTreeBatch=true;
    batches.push({m,anchor,tier:-1});
    return m;
  }
  function refresh(camera){
    if(!ultra||!volume)return;
    for(const batch of batches){
      const {m}=batch;
      if(batch.anchor)position.copy(batch.anchor).applyMatrix4(m.matrixWorld);
      else if(m.parent?.isLOD)position.setFromMatrixPosition(m.parent.matrixWorld);
      else position.setFromMatrixPosition(m.matrixWorld);
      const level=treeVolumeLevel(position.distanceTo(camera));
      if(batch.tier===level)continue;
      batch.tier=level;
      m.geometry=volume.geometry[level];m.material=volume.material;
      m.boundingSphere=null;
    }
  }
  async function prepareUltra(){
    if(volume)return;
    pending??=createTreeVolume(assetUrl(directory+'tree.glb')).then(asset=>{volume=asset;})
      .catch(error=>{pending=null;throw error;});
    await pending;
  }
  function setUltra(enabled){
    if(enabled===ultra)return;
    ultra=enabled;
    if(enabled){
      volume.season(season,previous,leafBlend.value);
      volume.weather(currentWeather);
    }else for(const batch of batches){
      batch.tier=-1;
      batch.m.geometry=geometry;batch.m.material=material;batch.m.boundingSphere=null;
    }
  }
  const precipitation={value:new T.Vector2()};
  const priorLeaves={value:atlases.get('summer')},leafBlend={value:1};
  material.customProgramCacheKey=()=>'foliage-card-light-5';
  material.onBeforeCompile=shader=>{
    shader.uniforms.foliageWeather=precipitation;
    shader.uniforms.treeWindow=treeWindow;
    shader.uniforms.priorLeaves=priorLeaves;
    shader.uniforms.leafBlend=leafBlend;
    // A fixed, per-tree lean breaks the repeated outline without moving the
    // foot of either card. The normals follow a rounded crown, not the planes.
    shader.vertexShader='varying vec4 treeCrown; uniform vec3 treeWindow;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      if(treeWindow.z>0.){
        float treeZ=(modelMatrix*instanceMatrix[3]).z;
        if(treeZ<treeWindow.x||treeZ>treeWindow.y){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
      }
      float seed=fract(dot(instanceMatrix[0].xz,vec2(.717,.346))+instanceMatrix[1].y*.47);
      transformed.xz+=vec2(seed-.5,fract(seed*7.31)-.5)*.085*position.y;
      treeCrown=vec4(mat3(instanceMatrix)*vec3(position.x,0.,position.z)/max(.1,instanceMatrix[1].y),seed);
      treeCrown.y=position.y;
    `);
    shader.fragmentShader='uniform vec2 foliageWeather; varying vec4 treeCrown; uniform sampler2D priorLeaves; uniform float leafBlend;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        vec4 seasonLeaves=texture2D(map,vMapUv);
        if(leafBlend<1.){
          vec4 lastLeaves=texture2D(priorLeaves,vMapUv);
          float alpha=mix(lastLeaves.a,seasonLeaves.a,leafBlend);
          vec3 premultiplied=mix(lastLeaves.rgb*lastLeaves.a,seasonLeaves.rgb*seasonLeaves.a,leafBlend);
          seasonLeaves=vec4(premultiplied/max(.001,alpha),alpha);
        }
        diffuseColor*=seasonLeaves;
      `).replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      float coverage=diffuseColor.a;
      #ifndef USE_COLOR
        diffuseColor.rgb*=vec3(.37,.42,.32);
      #endif
      float height=smoothstep(.15,.95,treeCrown.y);
      // The atlas uses straight RGB, not premultiplied RGB. Unpremultiplying
      // again here turns partially covered leaf edges into a bright outline.
      float solidLeaf=smoothstep(alphaTest,min(1.,alphaTest+.3),coverage);
      float brightness=mix(.72,1.14,height)*mix(.82,1.,solidLeaf);
      vec3 leaves=diffuseColor.rgb*brightness;
      float grey=dot(leaves,vec3(.27,.60,.13));
      leaves=mix(leaves,vec3(grey),.16);
      leaves*=mix(vec3(.88,.97,1.06),vec3(1.17,1.05,.90),treeCrown.w);
      float frost=foliageWeather.y*height*smoothstep(.012,.16,grey+.042*treeCrown.w);
      diffuseColor.rgb=mix(leaves*(1.-.17*foliageWeather.x),vec3(.58,.66,.72),.69*frost);
    `).replace('#include <normal_fragment_begin>',`
      #include <normal_fragment_begin>
      vec3 crownNormal=vec3(treeCrown.x*1.24,.82+.5*treeCrown.y,treeCrown.z*1.24);
      normal=normalize(mat3(viewMatrix)*crownNormal+normal*.11);
    `);
  };
  let season='summer',previous='summer';
  const priorColor=new T.Color();
  function updateTint(){
    const preset=foliage[season],from=foliage[previous],blend=leafBlend.value;
    material.color.setRGB(...from.crown).lerp(priorColor.setRGB(...preset.crown),blend);
    material.alphaTest=T.MathUtils.lerp(from.cutoff,preset.cutoff,blend);
    grassTint.setRGB(...from.grass).lerp(priorColor.setRGB(...preset.grass),blend)
      .multiplyScalar(1-.17*precipitation.value.x);
    if(precipitation.value.y)grassTint.setRGB(2.2,2.25,3.35);
  }
  function setSeason(name,from=name,blend=1){
    season=name;
    previous=from;
    material.map=atlases.get(season);
    priorLeaves.value=blend===1?material.map:atlases.get(from);
    leafBlend.value=blend;
    if(ultra)volume.season(name,from,blend);
    updateTint();
  }
  function setWeather(mode){
    currentWeather=mode;
    if(ultra)volume.weather(mode);
    precipitation.value.set(mode==='rain'?1:0,mode==='snow'?1:0);
    updateTint();
  }
  updateTint();
  return {mesh,grassTint,setSeason,setWeather,prepareUltra,setUltra,refresh,followWindow,daylight(value){if(ultra)volume.daylight(value);}};
}

export function plantRoadsideTrees(scene,asset,trees){
  const chunkSize=216, chunks=new Map();
  for(const [lon,lat,height,variant] of trees){
    const [x,z]=worldPoint([lon,lat]);
    const ix=Math.floor(x/chunkSize),iz=Math.floor(z/chunkSize),key=ix+','+iz;
    let chunk=chunks.get(key);
    if(!chunk){
      chunk={x:(ix+.5)*chunkSize,z:(iz+.5)*chunkSize,trees:[]};
      chunks.set(key,chunk);
    }
    const angle=variant*1.47+Math.sin(lon*8834+lat*731);
    chunk.trees.push([x-chunk.x,z-chunk.z,height,angle]);
  }

  const transform=new T.Object3D();
  for(const {x,z,trees:items} of chunks.values()){
    const mesh=asset.mesh(items.length);
    mesh.position.set(x,-2,z);
    const tint=new T.Color();
    mesh.userData.roadsideDetail=true;
    items.forEach(([localX,localZ,height,angle],i)=>{
      transform.position.set(localX,0,localZ);
      transform.rotation.y=angle;
      const spread=.81+.24*Math.sin(2.13*angle+height)+.13*Math.cos(3.17*angle);
      transform.scale.set(height*spread,height,height*(.94+.22*Math.cos(angle*4.1)));
      transform.updateMatrix();
      mesh.setMatrixAt(i,transform.matrix);
      mesh.setColorAt(i,tint.setHex(0xa1ac96).multiplyScalar(.87+.19*Math.sin(angle+height)));
    });
    scene.add(mesh);
  }
}
