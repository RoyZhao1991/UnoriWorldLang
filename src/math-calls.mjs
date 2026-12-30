// Each family has one type variable. Display and checking share the
// same argument roles and result. Concrete bit conversions use a fixed
// signature and never participate in overload resolution.
import {T} from './types.mjs';
const vectors=Object.freeze([T.vec2,T.vec3,T.vec4]);
const floats=Object.freeze([T.f32,...vectors]),numbers=Object.freeze([T.i32,...floats]);
const table=new Map();
export const LIBM=new Set();
function generic(names,domain,params,result=null,libm=false){
  Object.freeze(params);
  const driver=params.indexOf('T');
  if(driver<0)throw Error('missing type parameter');
  for(const name of names.split(' ')){
    if(libm)LIBM.add(name);
    table.set(name,Object.freeze({params,driver,domain,result}));
  }
}
generic('abs',numbers,['T']);
generic('floor ceil round trunc sqrt fract',floats,['T']);
generic('sign',numbers,['T']);
generic('saturate',floats,['T']);
generic('sin cos tan asin acos atan exp exp2 log log2',floats,['T'],null,true);
generic('min max',numbers,['T','T']);
generic('step',floats,['T','T']);
generic('pow atan2',floats,['T','T'],null,true);
generic('clamp',numbers,['T','T','T']);
generic('mix',floats,['T','T','T|f32']);
generic('smoothstep',floats,[T.f32,T.f32,'T']);
generic('dot',vectors,['T','T'],T.f32);
generic('length',vectors,['T'],T.f32);
generic('distance',vectors,['T','T'],T.f32);
generic('normalize',vectors,['T']);
generic('cross',Object.freeze([T.vec3]),['T','T']);
generic('reflect',vectors,['T','T']);
export const genericNames=Object.freeze([...table.keys()]);
table.set('bits',Object.freeze({params:Object.freeze([T.f32]),result:T.i32}));
table.set('from_bits',Object.freeze({params:Object.freeze([T.i32]),result:T.f32}));
export const mathNames=Object.freeze([...table.keys()]);
export const mathCall=name=>table.get(name);
export function mathSignature(name){
  const def=table.get(name);
  if(!def)return;
  const one=def.domain?.length===1?def.domain[0].name:null;
  const type=arg=>arg?.name??(one??arg);
  const args=def.params.map(type);
  const suffix=def.domain&&!one?' where T='+def.domain.map(t=>t.name).join('|'):'';
  return name+'('+args.join(', ')+')->'+type(def.result??'T')+suffix;
}
