// Check all example entry points without requiring the slower geometry baker.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../../util.mjs';
import {Diags} from '../../../src/diag.mjs';
import {check} from '../../../src/check.mjs';
import {defaultRead} from '../../../src/compile.mjs';
import {dependencies} from '../../../src/dependency-graph.mjs';
const root=join(ROOT,'examples');
const files=readdirSync(root,{recursive:true}).filter(n=>n.endsWith('/main.wl')).sort();
const rows=[];
for(const file of files){
  try{
    const d=new Diags(),prog=check(join(root,file),defaultRead,d);
    const g=dependencies(prog,d);
    let edges=0,used=0,reachable=0;
    const digest=createHash('sha256');
    for(const [src,targets] of g.adjacent)for(const [dest,why] of targets){
      const a=g.nodes.get(src),b=g.nodes.get(dest);
      assert.ok(a.name&&b.name&&why.kind);
      digest.update(JSON.stringify([a.name,b.name,why.fn,why.kind,why.line]));
      edges++;
    }
    const states=prog.states.filter(s=>!s.rt);
    for(const s of states){
      const path=g.through(s.mod.name+'.'+s.name);
      const steps=path.steps.length;
      assert.ok(steps<g.nodes.size);
      if(steps)used++;
      reachable+=steps;
    }
    rows.push({file,states:states.length,functions:g.summaries.size,nodes:g.nodes.size,edges,used,reachable,sha256:digest.digest('hex')});
  }catch(e){
    console.error(file,e.stack.slice(0,400));process.exitCode=1;
  }
}
const out=join(ROOT,'evidence/optimization-24h/compiler/graph.json');
if(!process.exitCode){
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(rows,null,2)+'\n');
  else assert.deepEqual(rows,JSON.parse(readFileSync(out)));
}
console.log({programs:files.length,completed:rows.length,...Object.fromEntries(['states','functions','nodes','edges','used','reachable'].map(k=>[k,rows.reduce((n,r)=>n+r[k],0)]))});
