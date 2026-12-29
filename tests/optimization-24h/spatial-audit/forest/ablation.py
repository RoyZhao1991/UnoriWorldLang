from pathlib import Path
import shutil
if not Path('dense').exists():shutil.copytree('candidate','dense')
proof=Path('candidate/src/forest.mjs').read_text()
assert proof.count("cmp('i32.lt_s',signs(")==1
Path('dense/src/forest.mjs').write_text("// Diagnostic for nonnegative unsigned inputs only. Never deploy.\n"+proof.replace("cmp('i32.lt_s',signs(","cmp('i32.ge_s',signs("))
for goal,name in [('measure','measure-ablation'),('preflight','preflight-ablation')]:
 s=Path(goal+'.mjs').read_text()
 s=s.replace("import {compile as compiler} from './candidate/src/compile.mjs';","import {compile as dense} from './dense/src/compile.mjs';\nimport {compile as compiler} from './candidate/src/compile.mjs';")
 s=s.replace("hashes=[sourceId(),","hashes=[sourceId('dense'),").replace("const projects=['../cohort-portable-proof/main-roles','candidate'];","const projects=['dense','candidate'];")
 s=s.replace("j?{compiler}:opts","j?{compiler}:{compiler:dense}")
 s=s.replace("assert.deepEqual(duo[0].info.scratchWords,duo[1].info.scratchWords);","""assert.deepEqual(duo[0].info.scratchWords,duo[1].info.scratchWords);
 assert.equal(duo[0].info.standardBytes,duo[1].info.standardBytes);""")
 s=s.replace("p.w.X.tick();assert.equal(p.status(),0);","""p.w.X.tick();assert.equal(p.status(),0);
        const factor=p.c.report.solutionCache.find(r=>r.stage==='factor');
        if(factor){
         assert.ok(factor.guarded);
         const words=new Uint32Array(p.w.X.memory.buffer,factor.base+4,factor.inputs);
         for(const u of words) assert.ok(u<0x80000000);
        }""")
 s=s.replace('for(const item of workloads())','for(const item of workloads().slice(2))')
 Path(name+'.mjs').write_text(s)
