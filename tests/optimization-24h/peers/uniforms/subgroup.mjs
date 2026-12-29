// Isolated full-screen backend. The existing analyzer proves a common
// uniform and a finite pure loop. Keep both the producer and its consumer in
// the fragment stage, before control splits for individual primary rays.
// The reference program and compiler are left intact for differential tests.
import {analyze,withShader} from '../../../orbit-optimization/lift.mjs';
import {webPage} from '../../../../src/web.mjs';
import assert from 'node:assert/strict';

function one(s,abi,replacement){
  const i=s.indexOf(abi);
  assert.ok(i>=0&&s.lastIndexOf(abi)===i,'Unknown or ambiguous fullscreen ABI '+abi);
  return s.slice(0,i)+replacement+s.slice(i+abi.length);
}
export function requestsSubgroups(html){
  // Request explicitly in this benchmark. Unsupported adapters cannot
  // silently run a conventional shader in the subgroup cohort.
  const features="['timestamp-query','rg11b10ufloat-renderable']";
  assert.ok(html.includes(features));
  return html.replaceAll(features,"['timestamp-query','rg11b10ufloat-renderable','subgroups']");
}
export function lower(wgsl,plan){
  const {size,symbol,index,argument,local,slot}=plan;
  assert.ok(Number.isInteger(size)&&size>1&&size<=32);
  const mask=((1n<<BigInt(size))-1n).toString()+'u';
  const call='let '+local+': vec4f = ';
  const original=symbol+'('+index+', '+argument+')';
  let code=one(wgsl,call+original+';',call+'wl_sg_table['+index+'];');
  const lanes=Array.from({length:size},(_,i)=>
    '  wl_sg_table['+i+'] = subgroupShuffle(item, select(lane, '+i+'u, full));');
  // Every invocation participates at entry, before any application branch.
  // Only read a full table when every requested ID is present. Avoid using
  // an inactive lane's value on partial subgroups (including raster edges).
  const init=[
    'var<private> wl_sg_table: array<vec4f,'+size+'>;',
    'fn wl_sg_build(lane: u32) {',
    '  let members = subgroupBallot(true).x;',
    '  let full = (members & '+mask+') == '+mask+';',
    '  let item = '+symbol+'(i32(min(lane,'+(size-1)+'u)), U['+slot+']);',
    ...lanes,
    '  if (!full) {',
    '    for(var k=0i;k<'+size+'i;k++){ wl_sg_table[k] = '+symbol+'(k,U['+slot+']); }',
    '  }',
    '}'
  ].join('\n');
  for(const name of ['sky_fs','env_fs']){
    const start='@fragment fn '+name+'(i: Full';
    const end=') -> @location(0) vec4f {';
    if(name==='env_fs'&&!code.includes(start))continue;
    code=one(code,start+end,start+', @builtin(subgroup_invocation_id) lane: u32'+end+' wl_sg_build(lane);');
  }
  return 'enable subgroups;\n'+code+'\n'+init+'\n';
}
export function subgroupVariant(c){
  const m=c.meta;
  const proof=analyze(c,33);
  if(!proof||m.cells?.length||m.fields?.length||m.rigs||m.labels||m.textures?.length||
     m.texturePages?.length||m.samplers?.length||m.compute||m.reflection)return;
  const plan={...proof,stage:'subgroup',stride:0};
  const wgsl=lower(c.wgsl,plan);
  return {html:requestsSubgroups(webPage(withShader(c,wgsl))),plan,wgsl};
}
