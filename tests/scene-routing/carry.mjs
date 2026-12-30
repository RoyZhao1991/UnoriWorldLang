import {mapInputs,root} from './maps.mjs';
import {compile} from '../../src/compile.mjs';

// Independently authored entries. Even the storage representation differs.
const main=`
output enabled:bool=true
output turns:i32=2000000001
output coords:[vec3]=[idle:(2,7,8),spot:(1,-0.0,4)]
output note:f32=2.5
output hint:i32=-1
output recorded:f32=-1.0
on key "KeyP" down {hint=1}
on key "KeyT" down {turns+=9;enabled=!enabled;coords[1]=(4,-0.0,9);note=3.25}
`;
const leaf=`
output spot:vec3=vec3(0.0)
output idle:vec3=vec3(99.0)
output note:f32=9.0
output flags:[bool]=[enabled:true,extra:false]
output turns:i32=-10
output observed:i32=-1
output started:f32=0.0
on start {observed=turns;turns+=1;started=phase;note+=1.0}
on key "KeyT" down {turns+=7;spot=(8,9,10)}
on key "KeyC" down {restart()}
`;
export const names=['spot','turns','enabled','phase','note'];
export function carryOptions({release=false,images=false,alter=s=>s}={}){
  return mapInputs({release,rootMap:images,childMap:images,patch(s,child){
    return alter(child?s+leaf:s.replace('select:"route"','select:"route",preload:"hint",carry:'+JSON.stringify(names))
      .replace('phase+=dt*drive','phase+=dt*drive;if route==1 && recorded<0.0 {recorded=phase}')+main,child);
  }});
}
export function build(options={},extra={}){
  return compile(root,{...carryOptions(options),...extra});
}
