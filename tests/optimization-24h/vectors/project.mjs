// Study scope: direct vector arguments on newly added drawing lines.
// Neither the parser nor the checker knows anything about this corpus.
import {parse} from '../../../src/parser.mjs';
import {Diags} from '../../../src/diag.mjs';
import assert from 'node:assert/strict';

const lines=s=>s.split(/(?<=\n)/);
export function project(before,base,changes){
  const original=new Set(lines(base).map(line=>line.trim()));
  const body=lines(before),positions=new Map();
  let start=0;
  for(const [i,line] of body.entries()){
    if(!original.has(line.trim())&&changes.some(r=>i+1>=r.line&&i+1<r.line+r.add))
      positions.set(start+line.length-line.trimStart().length,i);
    start+=line.length;
  }
  const edits=[],changed=new Set();
  const diags=new Diags(),tree=parse(before,0,diags);
  assert.equal(diags.errors.length,0);
  const drawings=new Set(['text','rect','line','circle','curve','radial']);
  function visit(n){
    if(!n||typeof n!=='object')return;
    if(n.k==='call'&&n.f.k==='name'&&drawings.has(n.f.name)&&positions.has(n.sp[1])){
      const i=positions.get(n.sp[1]);
      if(before.slice(n.sp[1],n.sp[2])===body[i].trim())for(const v of n.args){
        if(v.k!=='call'||v.f.k!=='name'||!/^vec[234]$/.test(v.f.name)||v.args.length!==Number(v.f.name[3]))continue;
        edits.push(v.f.sp);
        changed.add(i);
        for(const arg of v.args){
          const a=arg.k==='un'&&arg.op==='-'?arg.a:arg;
          if(a.k!=='float'||a.v>16777216||a!==arg&&a.v===0)continue;
          const [,begin,end]=a.sp;
          if(/^\d+\.0$/.test(before.slice(begin,end)))edits.push([0,end-2,end]);
        }
      }
    }
    for(const item of Object.values(n))visit(item);
  }
  visit(tree);
  let after=before,last=before.length;
  for(const [,from,to] of edits.sort((a,b)=>b[1]-a[1])){
    assert.ok(to<=last);
    after=after.slice(0,from)+after.slice(to);
    last=from;
  }
  const result=lines(after);
  assert.equal(body.length,result.length);
  for(const [i,line]of result.entries()){
    if(changed.has(i))assert.ok(line!==body[i]&&!original.has(line.trim()));
    else assert.equal(line,body[i]);
  }
  return {after,changed:changed.size};
}
