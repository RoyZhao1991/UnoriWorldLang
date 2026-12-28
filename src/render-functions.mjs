// Small, explicit WGSL interface shared by surface and medium lighting.
// Only the sampler and symbol names vary across these import sites.
import {readFileSync} from 'node:fs';
import {wgslFunctions} from './wgsl-functions.mjs';

export const renderTemplate=readFileSync(new URL('../runtime/render.wgsl',import.meta.url),'utf8');
const link=wgslFunctions(renderTemplate);
const signatures={
  phase_k:[['f32'],'f32'],
  phase_gain:[['f32','f32'],'f32'],
  integrated:[['vec3f','f32','f32'],'vec4f'],
  horizon_visibility:[['vec3f','vec3f','f32'],'f32'],
  probe_uv:[['vec3f'],'vec2f'],
  filtered_width:[['f32','f32'],'f32']
};
export function render(name,options){
  if(!Object.hasOwn(signatures,name))throw Error('Unknown render function '+name);
  const [inputs,result]=signatures[name];
  return link(name,inputs,result,options);
}
