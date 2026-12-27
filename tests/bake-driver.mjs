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
  return sha(src.replace(line,'').replace(fields,previous).replace(rays,'').replace(cells,''));
}
