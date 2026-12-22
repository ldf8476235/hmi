import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Simplify the existing model without replacing the tree with a whole-tree
// card. Every tier keeps original branches and individually oriented leaves.
const tiers=[
  {grid:27, stride:12, spread:3.65},
  {grid:53, stride:5, spread:2.36},
  {grid:95, stride:2, spread:1.76}
];
const tints={
  spring:[1.08,1.12,.90,.79],summer:[1,1.04,.96,1],
  autumn:[1.72,1.08,.60,.59],winter:[.88,.79,.60,.055]
};
const maxIndex=65535;
const noise=i=>((Math.imul(i+1013904223,374761393)^Math.imul(i+97,668265263))>>>0)/4294967296;

function buffer(positions,normals,uvs,ranks,indices){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  g.setAttribute('leafRank',new T.Float32BufferAttribute(ranks,1));
  g.setIndex(new T.BufferAttribute(new (positions.length/3>maxIndex?Uint32Array:Uint16Array)(indices),1));
  return g;
}

export function simplifyBranches(src,grid){
  const {position:p,normal:n,uv}=src.attributes,idx=src.index.array;
  const table=new Map(),out=[],nx=[],uvs=[],ranks=[],indices=[],remap=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    // Preserve the continuous main stem more finely than outer twigs.
    const radial=Math.hypot(x,z);
    const r=radial<.063?grid*2.35:grid;
    const key=[Math.round(x*r),Math.round(y*r),Math.round(z*r),r].join(',');
    let j=table.get(key);
    if(j===undefined){
      j=out.length/3;table.set(key,j);
      out.push(x,y,z);nx.push(n.getX(i),n.getY(i),n.getZ(i));uvs.push(uv.getX(i),uv.getY(i));ranks.push(0);
    }
    remap[i]=j;
  }
  for(let i=0;i<idx.length;i+=3){
    const a=remap[idx[i]],b=remap[idx[i+1]],c=remap[idx[i+2]];
    if(a!==b&&b!==c&&a!==c)indices.push(a,b,c);
  }
  const result=buffer(out,nx,uvs,ranks,indices);
  result.computeVertexNormals();
  return result;
}

export function sampleLeaves(src,stride,spread){
  const {position:p,normal:n,uv}=src.attributes,idx=src.index.array;
  const positions=[],normals=[],uvs=[],ranks=[],indices=[];
  for(let i=0;i<idx.length/6;i+=stride){
    const card=i+Math.min(Math.floor(noise(i)*stride),idx.length/6-i-1);
    const a=6*card;
    const corners=[idx[a],idx[a+1],idx[a+2],idx[a+5]];
    if(new Set(corners).size!==4)throw new Error('Tree asset leaf is not a four-vertex quad');
    const x=corners.reduce((s,j)=>s+p.getX(j),0)/4;
    const y=corners.reduce((s,j)=>s+p.getY(j),0)/4;
    const z=corners.reduce((s,j)=>s+p.getZ(j),0)/4;
    const b=positions.length/3,rank=noise(card+3981);
    for(const j of corners){
      positions.push(x+(p.getX(j)-x)*spread,y+(p.getY(j)-y)*spread,z+(p.getZ(j)-z)*spread);
      normals.push(n.getX(j),n.getY(j),n.getZ(j));uvs.push(uv.getX(j),uv.getY(j));ranks.push(rank);
    }
    indices.push(b,b+1,b+2,b,b+2,b+3);
  }
  return buffer(positions,normals,uvs,ranks,indices);
}

export async function createTreeVolume(url){
  const gltf=await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(gltf.scene),size=bounds.max.y-bounds.min.y;
  const parts={};
  gltf.scene.traverse(node=>{if(node.isMesh)parts[node.material.name]=node;});
  if(!parts.branches||!parts.leaves||!(size>0))throw new Error('3D tree branches or leaves missing');
  const normalize=node=>node.geometry.clone().applyMatrix4(node.matrixWorld).translate(0,-bounds.min.y,0)
    .scale(1/size,1/size,1/size);
  const branches=normalize(parts.branches),leaves=normalize(parts.leaves);
  const geometry=tiers.map(({grid,stride,spread})=>{
    const wood=simplifyBranches(branches,grid),leaf=sampleLeaves(leaves,stride,spread);
    const g=mergeGeometries([wood,leaf],true);
    if(!g)throw new Error('Failed to merge 3D tree meshes');
    g.computeBoundingBox();g.computeBoundingSphere();
    wood.dispose();leaf.dispose();
    return g;
  });
  branches.dispose();leaves.dispose();

  const bark=new T.MeshLambertMaterial({
    map:parts.branches.material.map,color:new T.Color(0x9a8a73)
  });
  const foliage=new T.MeshLambertMaterial({
    map:parts.leaves.material.map,color:new T.Color(0xe0e7c8),side:T.DoubleSide,alphaTest:.23
  });
  const leafTone={value:new T.Color()},density={value:1},snow={value:0},daylight={value:1},target=new T.Color();
  foliage.customProgramCacheKey=()=>'natural-tree-leaves-v1';
  foliage.onBeforeCompile=shader=>{
    shader.uniforms.leafTone=leafTone;shader.uniforms.leafDensity=density;shader.uniforms.treeSnow=snow;shader.uniforms.leafDaylight=daylight;
    shader.vertexShader='attribute float leafRank; varying float leafSeed; varying float leafHeight;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        leafSeed=leafRank;
        leafHeight=position.y;
        float lean=fract(dot(instanceMatrix[3].xz,vec2(.197,.113)))-.5;
        transformed.x+=lean*.065*position.y*position.y;
      `);
    shader.fragmentShader='uniform vec3 leafTone; uniform float leafDensity; uniform float treeSnow; uniform float leafDaylight; varying float leafSeed; varying float leafHeight;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        // Retain thin leaflets in the mip chain instead of thinning the whole
        // summer canopy as each card shrinks on screen.
        diffuseColor*=texture2D(map,vMapUv,-.75);
      `).replace('#include <alphatest_fragment>',`
        #include <alphatest_fragment>
        if(leafSeed>leafDensity)discard;
        float mottling=.84+.28*leafSeed;
        diffuseColor.rgb*=leafTone*mottling;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.57,.63),
          treeSnow*smoothstep(.49,.98,leafHeight)*.53);
      `).replace('#include <normal_fragment_begin>',`
        #include <normal_fragment_begin>
        // Leaflets are largely translucent. Blend in crown-up sky light to
        // avoid alternating black and bright cards as the view rotates.
        normal=normalize(normal+normalize(mat3(viewMatrix)*vec3(0.,1.,0.))*.61);
      `).replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=diffuseColor.rgb*leafDaylight*.47;
      `);
  };
  let season='summer',prior=season,blend=1,weather='sunny';
  function tint(){
    const from=tints[prior],to=tints[season];
    leafTone.value.setRGB(...from.slice(0,3)).lerp(target.setRGB(...to.slice(0,3)),blend)
      .multiplyScalar(weather==='rain'?.84:1);
    density.value=T.MathUtils.lerp(from[3],to[3],blend);
    snow.value=weather==='snow'?1:0;
  }
  tint();
  return {geometry,material:[bark,foliage],season(name,from,mix){season=name;prior=from;blend=mix;tint();},weather(mode){weather=mode;tint();},daylight(value){daylight.value=value;}};
}

export function treeVolumeLevel(distance){
  return distance<150?2:distance<475?1:0;
}
