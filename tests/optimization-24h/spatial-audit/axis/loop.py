from pathlib import Path
p=Path('measure.mjs').read_text()
p="import {series} from './loop.mjs';\nimport {exact} from './reference.mjs';\n"+p
p=p[:p.index('for(const [label,program,count]')] +p[p.index('if(!verify)console.log'):]
p=p.replace("direct(k)","direct(k,true,series)").replace('140000','4096').replace('80000','4096').replace("'direct/","'loop/").replace('single=16000,warm=16000','single=8000,warm=4096')
p=p.replace("assert.deepEqual(q[0],q[1]);","""assert.deepEqual(q[0],q[1]);
 const v=exact(unit.concat(box));
 const ints=new Int32Array([v[2]]),flt=new Float32Array(ints.buffer);
 flt[0]*=64;
 assert.deepEqual(q[0],[64*v[0],64*v[1],ints[0],64*v[3]]);""")
Path('loop-bench.mjs').write_text(p)
