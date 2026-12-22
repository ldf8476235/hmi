import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BufferGeometry,BufferAttribute} from 'three';
import {simplifyBranches,sampleLeaves,treeVolumeLevel} from '../src/tree-volume.js';

const asset=readFileSync(new URL('../public/highway/trees/tree.glb',import.meta.url));
const jsonLen=asset.readUInt32LE(12);
const json=JSON.parse(asset.subarray(20,20+jsonLen));
const bin=28+jsonLen;
function geometryFor(primitive){
  const geometry=new BufferGeometry();
  function accessor(index){
    const a=json.accessors[index],view=json.bufferViews[a.bufferView];
    const start=bin+(view.byteOffset??0)+(a.byteOffset??0);
    const channels={SCALAR:1,VEC2:2,VEC3:3}[a.type];
    const values=a.componentType===5126?new Float32Array(a.count*channels):new Uint16Array(a.count*channels);
    for(let i=0;i<values.length;i++)values[i]=a.componentType===5126?asset.readFloatLE(start+4*i):asset.readUInt16LE(start+2*i);
    return new BufferAttribute(values,channels);
  }
  for(const [name,index] of Object.entries(primitive.attributes))
    geometry.setAttribute({POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv'}[name],accessor(index));
  return geometry.setIndex(accessor(primitive.indices)).scale(1/83.69017,1/83.69017,1/83.69017);
}
test('each tier retains 3D branch structure and intact individual leaf quads',()=>{
  const branches=geometryFor(json.meshes[0].primitives[0]),leaves=geometryFor(json.meshes[1].primitives[0]);
  const result=[];
  for(const [grid,stride,spread] of [[27,12,3.65],[53,5,2.36],[95,2,1.76]]){
    const b=simplifyBranches(branches,grid), l=sampleLeaves(leaves,stride,spread);
    b.computeBoundingBox();l.computeBoundingBox();
    assert.ok(b.boundingBox.max.y>.9&&b.boundingBox.min.y<.025);
    assert.ok(l.boundingBox.max.z-l.boundingBox.min.z>.45);
    assert.equal(l.index.count%6,0);
    assert.equal(l.attributes.position.count,l.index.count*2/3);
    assert.ok(l.index.count<leaves.index.count);
    result.push([b.index.count,l.index.count]);
  }
  assert.ok(result[0][0]<result[1][0]&&result[1][0]<result[2][0]);
  assert.ok(result[0][1]<result[1][1]&&result[1][1]<result[2][1]);
  assert.deepEqual([50,200,800].map(treeVolumeLevel),[2,1,0]);
});
