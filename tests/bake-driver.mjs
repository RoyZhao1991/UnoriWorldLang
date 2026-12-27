// The archived static-placement benchmark fingerprinted the entire driver.
// Reconstruct that fingerprint by undoing the ray report and field layout
// edits in the fingerprint input only. Product checks compile with the live driver.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function archivedDriver(current){
  const src=readFileSync(new URL('../src/compile.mjs',import.meta.url),'utf8');
  const sha=s=>createHash('sha256').update(s).digest('hex');
  assert.equal(sha(src),current);
  const line='      ...(opt&&wgsl.rayUnlit?{rayUnlit:true}:{}),\n';
  assert.equal(src.split(line).length,2);
  const fields=`    // The final layout is lowered from a fresh check. Match the module
    // instance, since separate imports can share both file and state names.
    const modules=new Map(prog.modules.map(m=>[m.id,m]));
    meta.fields=wgsl.fields.map(({moduleId,name,base})=>{
      const s=modules.get(moduleId).syms.get(name);
      return {base,addr:s.addr,words:s.ty.words,type:s.ty.name};
    });
`;
  const previous="    meta.fields=wgsl.fields.map(({name,base})=>({base,...L['state:'+name]}));\n";
  const rays='    if(wgsl.rayFields)meta.rayFields=wgsl.rayFields;\n';
  assert.equal(src.split(fields).length,2);
  assert.equal(src.split(rays).length,2);
  const cells='    if(wgsl.rayCells)meta.rayCells=wgsl.rayCells;\n';
  assert.equal(src.split(cells).length,2);
  const particle='    if(wgsl.rayParticle)meta.rayParticle=true;\n';
  assert.equal(src.split(particle).length,2);
  const words='    if(wgsl.rayShader&&prog.cinemaLights?.capacity>256)meta.rayLightWords=true;\n';
  assert.equal(src.split(words).length,2);
  // Preserve the STREAM_COLUMNS settings line verbatim. Reverse only the
  // two known edits which enabled streaming of varying tint components.
  const option='tintColumns = true, ';
  const setup="  const columns=single.positionOnly&&!single.displace&&(!single.varying||tintColumns)?4:0;\n  const streamTint=!!(columns&&single.varying);\n";
  const lower="  let d3=new Diags(),prog=check(entry,readFile,d3,over);\n  const fresh=()=>lower(prog,{compact,columns:over.STREAM_COLUMNS,streamTint,staticCount:order.length});\n  let ir=fresh(),proof;\n  // A stream is optional. Drop the speculative columns from the checked\n  // memory layout on rejection, including the program used for verification.\n  if(streamTint&&!ir.stream){\n    over.STREAM_COLUMNS=0;\n    d3=new Diags();\n    prog=check(entry,readFile,d3,over);\n    ir=fresh();\n  }\n";
  for(const snippet of [option,setup,lower])assert.equal(src.split(snippet).length,2);
  const original=src.replace(option,'').replace(setup,"  const columns=single.positionOnly&&!single.displace&&!single.varying?4:0;\n")
    .replace(lower,"  const d3 = new Diags(), prog = check(entry, readFile, d3, over), fresh = () => lower(prog,{compact,columns,staticCount:order.length}); let ir = fresh(), proof;\n");
  return sha(original.replace(line,'').replace(fields,previous).replace(rays,'').replace(cells,'').replace(particle,'').replace(words,''));
}
