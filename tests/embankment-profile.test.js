import assert from 'node:assert/strict';
import test from 'node:test';
import {bankFractions,bankHeight} from '../src/embankment-profile.js';

test('graded bank retains its existing shoulder and toe',()=>{
  for(const height of [1.1,1.26,2,5,7]){
    assert.ok(Math.abs(bankHeight(0,height)-(height-.045))<1e-10);
    assert.ok(Math.abs(bankHeight(1,height)+2.04)<1e-10);
    assert.equal(bankHeight(-1,height),bankHeight(0,height));
    assert.equal(bankHeight(2,height),bankHeight(1,height));
    let prev=bankHeight(0,height);
    for(let i=1;i<=100;i++){
      const next=bankHeight(i/100,height);
      assert.ok(next<prev);prev=next;
    }
    const slope=(a,b)=>(bankHeight(a,height)-bankHeight(b,height))/(b-a);
    const [top,bench,face,toe]=bankFractions;
    assert.ok(slope(top,bench)<slope(bench,face));
    assert.ok(slope(face,toe)<slope(bench,face));
  }
});
