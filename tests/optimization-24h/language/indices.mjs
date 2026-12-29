// Append a fourth material in a model driven by both a physics engine
// and a presentation host. Keep the cost of adopting rows explicit.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {metals,sample} from './rows.mjs';
import {base,archive} from './source.mjs';

export const model='examples/mechanism/main.wl';
export function versions(n){
  assert.ok(n===3||n===4);
  const {columns,rows}=metals(n);
  const controls='finish:{min:0,max:'+(n-1)+',choices:['+Array.from({length:n},(_,i)=>i).join(',')+']},';
  assert.ok(rows.includes(controls)&&rows.includes('input finish:i32=0'));
  const projected=rows.replace(controls,'').replace('input finish:i32=0','input finish=0 with {choices:metals.indices}');
  return {columns,rows,projected};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const data=sample(model,3,versions(3),versions(4));
  const report={base,encoding:'o200k_base',modelTokenUsage:null,method:'Authored variants and paired one-option extension, same rendering, controls and physics.',...data};
  assert.equal(data.extension.projected.hunks,1);
  assert.equal(data.extension.projected.deleted,0);
  const out=join(archive,'indices.json');
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  else if(!process.argv.includes('--preview'))assert.deepEqual(report,JSON.parse(readFileSync(out)));
  for(const [name,v] of Object.entries(data.initial)){
    const x=data.extension[name];
    console.log(name,[v.full,v.added,v.deleted,v.hunks],[x.full,x.added,x.deleted,x.hunks]);
  }
  console.log(data.replay.map(r=>r.steps));
}
