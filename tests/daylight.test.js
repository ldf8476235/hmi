import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Vector4} from 'three';
import {solarProjection} from '../src/daylight.js';
import {riverRibbon} from '../src/waterway.js';

test('A low sun casts away from its azimuth with bounded reach',()=>{
  const cast=new Vector4();
  const sun=new Vector3(.9,.12,-.3).normalize();
  assert.equal(solarProjection(cast,sun,1,0,0),cast);
  assert.ok(cast.x<0 && cast.y>0 && Math.hypot(cast.x,cast.y)<=1/.28);
  const clear=cast.z;
  solarProjection(cast,sun,1,1,0);
  assert.ok(clear>0 && cast.z<.05*clear);
  sun.y=-.2;
  solarProjection(cast,sun,1,0,1);
  assert.equal(cast.z,0);
  assert.equal(cast.w,1);
});

test('The mapped river retains its centre and span and has continuous banks',()=>{
  const g=riverRibbon([[0,0],[0,0],[10,0],[20,5]],13);
  const {position,uv,normal}=g.attributes;
  assert.equal(position.count,18);
  assert.equal(g.index.count,60);
  for(const a of [position,uv,normal])assert.ok(a.array.every(Number.isFinite));
  assert.equal(position.getZ(3)-position.getZ(2),13);
  assert.equal(uv.getY(8),10);
  for(const i of [2,3,8,9,14,15])assert.ok(normal.getY(i)>.95);
  assert.equal((position.getX(8)+position.getX(9))*.5,10);
  assert.equal((position.getZ(8)+position.getZ(9))*.5,0);
  g.dispose();
});
