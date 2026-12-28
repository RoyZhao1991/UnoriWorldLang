import assert from 'node:assert/strict';
import test from 'node:test';
import {mapField} from './forward-field.mjs';

const cubic={u0:-2,u1:2,v0:-1,v1:1,
  evaluate:(u,v)=>({receiver:[u*u*u-u,v],dx:[3*u*u-1,0],dy:[0,1]})};
test('folds retain the negative middle branch, including at triangle boundaries',()=>{
  for(const quadratic of [true,false]){
    const {query}=mapField(cubic,{step:.25,bucket:.1,quadratic});
    for(const v of [0,.02,-.3]){
      const a=query(0,v).roots.sort((x,y)=>x.u-y.u);
      assert.equal(a.length,3);
      for(let i=0;i<3;i++){
        assert.ok(Math.abs(a[i].u-(i-1))<1e-12);
        assert.ok(Math.abs(a[i].v-v)<1e-12);
        assert.equal(Math.sign(a[i].jacobian),[1,-1,1][i]);
      }
      // Each branch transports nonnegative power, regardless of parity.
      assert.ok(Math.abs(a.reduce((s,r)=>s+1/Math.abs(r.jacobian),0)-2)<1e-12);
    }
    for(const x of [-.5,-.2,.2,.5]){
      const {roots}=query(x,.03);
      assert.equal(roots.length,Math.abs(x)<.38?3:1);
      assert.ok(roots.every(p=>p.residual<=2e-14));
    }
  }
});
test('skewed orientation-reversing affine field is solved without a Newton correction',()=>{
  const {query}=mapField({u0:0,u1:1,v0:-1,v1:1,evaluate:(u,v)=>({
    receiver:[2*v-u,3*u+v],dx:[-1,3],dy:[2,1]})},{step:.4,bucket:.2});
  const r=query(.27,1.36);
  assert.equal(r.roots.length,1);
  assert.equal(r.corrections,0);
  assert.equal(r.roots[0].jacobian,-7);
  assert.ok(Math.abs(r.roots[0].u-.35)<1e-14&&Math.abs(r.roots[0].v-.31)<1e-14);
  assert.equal(query(9,9).roots.length,0);
});
test('counterexample: corner signs and total degree cannot certify all branches',()=>{
  const {query}=mapField(cubic,{step:4,bucket:1,depth:5});
  // Both endpoints have positive orientation. A single cell hides
  // the two interior turns. Returning fewer than three seeds signals
  // why this proposal stage cannot replace an independent certificate.
  const {roots}=query(0,0);
  assert.ok(roots.length<3);
  assert.equal([1,-1,1].reduce((a,b)=>a+b),1);
});
