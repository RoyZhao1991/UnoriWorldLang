import {T} from './types.mjs';

// Both calls end with one format (possibly conditional). Keep fixed argument
// types and ordering identical in arity diagnostics and author discovery.
function form(name,parameters){
  const fields=Object.entries(parameters);
  const render=typed=>name+'('+[...fields.map(([label,t])=>typed?label+':'+t.name:label),'"..."'].join(', ')+')';
  return Object.freeze({args:Object.freeze(Object.values(parameters)),arity:fields.length+1,
    usage:render(false),signature:render(true)});
}
export const textCall=form('text',{position:T.vec2,size:T.f32,colour:T.vec4,align:T.f32});
export const printCall=form('print',{});
