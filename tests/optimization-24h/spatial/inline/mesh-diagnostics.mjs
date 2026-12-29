import assert from 'node:assert/strict';
import {compile as original} from '../../../../src/compile.mjs';
import {compile as fast} from '../../../../../authored/src/compile.mjs';
import {compile as integrated} from '../../../../../reuse-authored/src/compile.mjs';
import {mem,src,VIEW} from '../../../util.mjs';
const observations=[];
for(const id of [3,-1,2147483647]){
  const text=`mesh Under {
  let a=vert_full(vec3(0.0),vec3(0.0,0.0,1.0),vec2(0.0))
  let b=vert_full(vec3(1.0,0.0,0.0),vec3(0.0,0.0,1.0),vec2(1.0,0.0))
  let c=vert_full(vec3(0.0,1.0,0.0),vec3(0.0,0.0,1.0),vec2(0.0,1.0))
  tri(a,b,c)
  tri(a,b,${id})
}
material K { surface(f) { return Surface { albedo: vec3(1.0), normal: f.normal } } }
world { place Under with K at translate(vec3(0.0)) }
`+VIEW;
  const errors=[original,fast,integrated].map(compiler=>{
    try{compiler(mem,src(text));}
    catch(e){assert.match(e.message,/E0253/);return e.message;}
    assert.fail('invalid index accepted');
  });
  assert.equal(errors[0],errors[1]);assert.equal(errors[0],errors[2]);
  observations.push({id,error:errors[0].replaceAll(mem,'main.wl')});
}
console.log(JSON.stringify(observations));
