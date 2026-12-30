import {readFileSync as read} from 'node:fs';
import {compile,defaultRead} from '../src/compile.mjs';
import {root,mapInputs} from './scene-routing/maps.mjs';

export const face=id=>read(new URL('../examples/form-order/fonts/UnoriSans02-'+id+'.woff2',import.meta.url));
export const title='形与序 042';
export const simple='program "Glyph" {font:"B.woff2"}\non view(_a){text(vec2(90.0,130.0),100.0,vec4(1.0),LEFT,"'+title+'")}';
export function options(source=simple,readAsset=()=>face('B')){
  return {portable:true,readFile:file=>file===root?source:defaultRead(file),readAsset};
}
export {root};
export function linked({first='B',second='C',readAsset,release=false}={}){
  const patch=(s,child)=>{
    const ref=child?second:first;
    return s.replace('tick_rate:60hz','tick_rate:60hz'+(ref?',font:"'+(child?'../':'')+ref+'.woff2"':''))
      .replace(/温度变化|容量增长/,title).replace('27.0,vec4','68.0,vec4');
  };
  return compile(root,{...mapInputs({patch,rootMap:false,childMap:false,release}),
    readAsset:readAsset??(file=>face(file.endsWith('C.woff2')?'C':'B'))});
}
