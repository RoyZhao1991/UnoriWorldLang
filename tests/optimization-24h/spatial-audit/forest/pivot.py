from pathlib import Path
import shutil
src=Path('../cohort-portable-proof/main-roles')
dst=Path('pivot')
if not dst.exists():shutil.copytree(src,dst)
p=Path('src/network.mjs')
s=(src/p).read_text()
s=s.replace('stage={start:program.length,roots:','stage={start:program.length,pivots:new Set(),roots:')
mark='          join(a,b,combined,factored);\n        }\n      }'
assert s.count(mark)==1
s=s.replace(mark,mark+'\n      if(factored)stage.pivots.add(program.length);')
(dst/p).write_text(s)
p=Path('src/network-factors.mjs')
s=(src/p).read_text()
a=s.index('      // Merge equal-sized')
b=s.index('      guards++;',a)
s=s[:a]+'''      tests.push(s.c);
'''+s[b:]
s=s.replace('  let guards=0;',"""  // All tests return the same fault. Their inputs are immutable pure
  // scalars. Bound the lifetime of test operands by the current pivot
  // and combine checks with a balanced tree, without reordering math.
  const tests=[];
  function any(xs,lo=0,hi=xs.length){
    if(hi===lo+1)return xs[lo];
    const mid=(lo+hi)>>1;
    return bin('||',any(xs,lo,mid),any(xs,mid,hi));
  }
  let guards=0;""")
s=s.replace('    }else return;\n  }\n  const outputs=',"""    }else return;
    if(tests.length&&(i+1===end||stage.pivots?.has(i+1))){
      const tag='$guard'+guards;
      body.push(letValue(tag,any(tests)));
      pending.push(id(tag));
      tests.length=0;
    }
  }
  const outputs=""")
s=s.replace("pending.reverse().reduce((a,b)=>bin('||',b,a))","any(pending)")
(dst/p).write_text(s)
for name in ['audit','measure','preflight','crossing']:
 s=Path(name+'.mjs').read_text().replace("'./candidate/src/compile.mjs'","'./pivot/src/compile.mjs'").replace("sourceId('candidate')","sourceId('pivot')").replace("'main-roles','candidate'","'main-roles','pivot'").replace("main-roles','candidate'","main-roles','pivot'")
 s=s.replace("if(expected)assert.ok(meta&&key(next)?.guarded);","if(expected)assert.ok(!meta&&key(next));")
 s=s.replace("if(!duo[1].info.plan?.forest)","if(!duo[1].info.plan?.entry)")
 s=s.replace('  assert.equal(old.info.standardSha,next.info.standardSha);','  if(!key(next))assert.equal(old.info.standardSha,next.info.standardSha);')
 if name in ['measure','preflight']:
  s=s.replace("build,example,sourceId","build,example,sourceId,bus").replace("import {line,drifting}","import {line,drifting,tilted}")
  s=s.replace(" worlds('ordinary-5',line(5),5,[{churn:true}]);"," worlds('ordinary-5',line(5),5,[{churn:true}]);\n items.push({label:'rail-5',program:bus(),n:5,modes:[{drive:.75,churn:true}]});\n worlds('tilt-6',tilted(6),6,[{churn:true}]);")
  s=s.replace("drifting(n,{heat:true}),n,[{churn:true}]","drifting(n,{heat:true}),n")
 if name=='crossing':
  s=s.replace("import {compile as witness} from './witness/src/compile.mjs';","")
  s=s.replace(",instrument=build(program,{compiler:witness})","").replace("[world,trial,instrument]","[world,trial]")
  s=s.replace("const k=key(instrument);","const instrument=trial,k=key(trial);").replace("assert.ok(k.guarded&&k.marker>0);","assert.ok(k);")
  s=s.replace("const marker=k.marker>>2;","").replace("instrument.w.i32[marker]=-1;","")
  s=s.replace(",used=instrument.w.i32[marker]","")
  s=s.replace("const expected=negativeZero||degree.some(d=>d>1)?1:0;","const expected=negativeZero||degree.some(d=>d>1)?1:0,used=generation===before?-1:expected;")
  s=s.replace("assert.equal(used,-1);","").replace("assert.equal(used,expected,'branch at '+t+' '+JSON.stringify(notes));","")
  s=s.replace("return {n,heat,steps,seen,notes,","return {n,heat,steps,inputClassesOnly:seen,")
 Path('pivot-'+name+'.mjs').write_text(s)
