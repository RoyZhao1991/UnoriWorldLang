import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {ROOT,build} from '../../util.mjs';
import {instantiate} from '../../../wl.mjs';

const program=`use c from "std/contact"
input operands:vec4=vec4(0.0)
output result:i32=0
on tick(_dt){result=c.inspectPredicate(operands)}`;
// Expose the internal predicate only in this test's in-memory law module.
const path=resolve(ROOT,'lib/contact.wl');
const law=readFileSync(path,'utf8')+`
pub fn inspectPredicate(v:vec4)->i32{
  let a=Box{center:vec3(v.x,0.0,0.0),half:vec3(1.0)}
  let b=Box{center:vec3(v.y,0.0,0.0),half:vec3(1.0)}
  return plane(a,b,frame(a),0,v.z,v.w)
}
`;
const scaled=x=>BigInt(x*2**53);
const sign=x=>x===0n?0:x>0n?1:-1;

test('cardinal support signs include exact cancellation, one ULP and unresolved expansions',()=>{
  const p=Math.fround(.010),r=Math.fround(.007);
  const samples=[
    [0,1,.5,.5],[-p,r,p,r],[-p,r+2**-31,p,r],[-p,r-2**-31,p,r],
    [0,0,.5,-.5],[2**-30,2**50,.5,2**50]
  ];
  for(const opt of [true,false]){
    const c=build(program,{opt},{[path]:law});
    assert.deepEqual(c.diags.json(),[]);
    const w=instantiate(c);w.init();
    function run(v){
      w.f32.set(v,c.meta.state['main.operands'].addr>>2);
      w.tick();
      return w.i32[c.meta.state['main.result'].addr>>2];
    }
    for(const v of samples){
      const [x,y,h,k]=v.map(scaled);
      assert.equal(run(v),sign(y-x-h-k));
    }
    // This expansion has a nonzero exact sum but no sufficiently
    // dominant component for the existing sign certificate.
    assert.equal(run([-1-2**-23,2**24,1-2**-24,2**24]),2);
  }
});
