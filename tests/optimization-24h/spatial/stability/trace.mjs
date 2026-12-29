// Trace lines are emitted by V8. Keep transitions and counts, avoiding
// addresses and timestamps that vary between processes. In particular,
// optimizing a function concurrently is not evidence that compilation
// blocked on that exact function.
import assert from 'node:assert/strict';
export function unpack(text,trace){
  let result,active,prior;
  const index=[];
  for(const line of text.split('\n')){
    if(line.startsWith('WL out ')){
      result=JSON.parse(line.slice(7));continue;
    }
    if(!trace)continue;
    if(line.startsWith('WL begin ')){
      const n=Number(line.slice(9));
      assert.equal(index.length,n);
      active={jit:0,installed:0,marked:0,bailouts:[],changes:0,phases:[]};
      prior={jit:0,installed:0,deopts:0};index.push(active);continue;
    }
    if(line.startsWith('WL end ')){active=null;continue;}
    if(!active)continue;
    if(line.startsWith('WL phase ')){
      active.phases.push({phase:line.slice(9),jit:active.jit-prior.jit,
        installed:active.installed-prior.installed,deopts:active.bailouts.length-prior.deopts});
      prior={jit:active.jit,installed:active.installed,deopts:active.bailouts.length};
      continue;
    }
    if(line.startsWith('[completed compiling '))active.jit++;
    if(line.startsWith('[completed optimizing '))active.installed++;
    if(line.startsWith('[marking ')&&line.includes('for optimization'))active.marked++;
    if(line.startsWith('[marking dependent code'))active.changes++;
    if(line.startsWith('[bailout ')){
      const reason=line.match(/reason: ([^)]*)/)?.[1]??'?';
      const name=line.match(/<JSFunction ([^ (]+)/)?.[1]??'?';
      active.bailouts.push([name,reason]);
    }
  }
  assert.ok(result,'missing worker output');
  if(trace){
    assert.equal(index.length,result.records.length);
    for(const row of result.records){
      const detail=index[row.id];
      assert.deepEqual(detail.phases.map(x=>x.phase),row.phases.map(x=>x.name??x));
      row.trace=detail;
    }
  }
  return result;
}
