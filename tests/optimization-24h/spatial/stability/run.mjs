// Recreate source and both compilers from the original commit. No fixture
// inspects or modifies any live compiler or source .wl file.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir,cpus,release} from 'node:os';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpack} from './trace.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const here=fileURLToPath(new URL('./',import.meta.url));
const root=resolve(here,'../../../..');
const plan=JSON.parse(readFileSync(resolve(here,'manifest.json')));
const ref=JSON.parse(readFileSync(resolve(root,
  'evidence/optimization-24h/spatial/inline/v2-audit.json')))['final-audit'];
const patches=Object.entries(plan.patches).map(([name,digest])=>{
  const path=resolve(here,name);
  assert.equal(hash(readFileSync(path)),digest);
  return path;
});
const argv=process.argv.slice(2);
const has=k=>argv.includes('--'+k);
const trace=has('trace'),low=has('low'),verify=has('verify');
const force=has('force'),dual=has('dual');
const cycles=Number(process.env.CYCLES??(verify?1:4));
const rounds=Number(process.env.REPEATS??(verify?1:20));
assert.ok(Number.isSafeInteger(cycles)&&cycles>0&&Number.isSafeInteger(rounds)&&rounds>0);
if(!verify){assert.equal(cycles%4,0);assert.equal(rounds%4,0);}
const base=`output value:f32=0.0
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
const datasets=[
  {label:'no-helper',text:base+'\non tick(_dt){value+=0.03125}'},
  {label:'one-helper',text:base+'\nfn next_value(q:f32)->f32{return q+0.03125}\non tick(_dt){value=next_value(value)}'}
];
for(const d of datasets){
  const record=ref.cases.find(c=>c.label===d.label);
  assert.equal(hash(d.text),record.source);
  d.reference=record.results[0];
}
if(has('extra'))datasets.push({label:'nested',text:base+`
fn halfstep(y:f32)->f32{return y+0.015625}
fn positive(x:f32)->f32{return halfstep(halfstep(x))}
fn next_value(q:f32)->f32{
  if q>=4.0{return positive(q)}
  return halfstep(q+0.015625)
}
on tick(_dt){value=next_value(value)}`});
const sandbox=mkdtempSync(resolve(tmpdir(),'wl-jit-'));
const runner=resolve(here,'worker.mjs');
const flags=[...force?['--expose-gc']:[],...low?['--max-opt=1']:[],...trace?['--trace-opt','--trace-deopt']:[]];
const out={utc:new Date(),cpu:cpus()[0].model,node:process.version,v8:process.versions.v8,os:release(),verify,flags,dual,force,trace,low,
  cycles,rounds,base:plan.base,patches:plan.patches,labels:datasets.map(d=>[d.label,hash(d.text)]),inputs:plan.sources,workers:[]};
try{
  const hold=resolve(sandbox,'hold'),alternate=resolve(sandbox,'next');
  mkdirSync(hold);
  const tree=execFileSync('git',['archive',plan.base,'src','lib','runtime','verify','wl.mjs','tests/util.mjs','LICENSE','NOTICE'],{cwd:root,maxBuffer:40*1024**2});
  execFileSync('tar',['-xf','-','-C',hold],{input:tree});
  cpSync(hold,alternate,{recursive:true});
  execFileSync('git',['apply',...patches],{cwd:alternate});
  const products=[hold,alternate].map((dir,i)=>{
    if(trace){
      const path=resolve(dir,'src/compile.mjs'),source=readFileSync(path,'utf8');
      const target='ms[k] = +(performance.now() - t).toFixed(1);';
      assert.equal(source.split(target).length,2);
      writeFileSync(path,source.replace(target,target+' globalThis.observeStep(k);'));
    }
    return Object.entries(plan.sources).map(([p,stamp])=>{
      const src=readFileSync(resolve(dir,p));
      assert.equal(hash(src),stamp[i===0?'before':'after']);
      return [p,src];
    });
  });
  const expected={};
  let completed=0;
  for(let round=0;round<cycles;round++){
    const flip=round%4>=2;
    const reverse=(round%4===1||round%4===2)!==has('reverse');
    if(!verify&&process.env.DEADLINE&&Date.now()+Number(process.env.RESERVE??15)*1000>Number(process.env.DEADLINE)*1000)break;
    for(const version of dual?[null]:reverse?[1,0]:[0,1]){
      if(!dual)for(const [p,src] of products[version])writeFileSync(resolve(hold,p),src);
      const roots=dual?['hold','next']:['hold'];
      const payload={roots,version,datasets,round,reverse,flip,rounds,force,trace,verify};
      const child=spawnSync(process.execPath,[...flags,runner],{cwd:sandbox,input:JSON.stringify(payload),encoding:'utf8',maxBuffer:32*1024**2});
      assert.equal(child.status,0,child.stderr?.slice(-1000));
      const sample=unpack(child.stdout,trace);
      for(const {label} of datasets){
        expected[label]??=sample.expected[label];
        assert.deepEqual(sample.expected[label],expected[label]);
      }
      assert.equal(sample.records.length,(rounds+1)*roots.length*datasets.length);
      out.workers.push(sample);
    }
    completed++;
    console.error('completed',completed,'of',cycles);
  }
  out.complete=completed;
  out.end=new Date();
  if(trace&&completed){
    const transitions=out.workers.flatMap(w=>w.records);
    if(verify)assert.ok(transitions.some(r=>r.gcSteps>0));
    if(low)assert.ok(transitions.every(r=>!r.trace.jit&&!r.trace.installed));
    else assert.ok(transitions.some(r=>r.trace.marked>0&&r.trace.jit>0));
  }
  console.log(JSON.stringify(out));
}finally{rmSync(sandbox,{recursive:true,force:true});}
