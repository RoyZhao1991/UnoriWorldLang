// Preserve both measured harness digests, including their original import
// layout. All generated code, data copies and patches stay in temporary files.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {oracle} from './oracle.mjs';

const tests=dirname(fileURLToPath(import.meta.url)),root=resolve(tests,'../../..');
const evidence=join(root,'evidence/optimization-24h/glyph-cold');
const revision='a1acc67700dbc13288af9664b61d81b6320a1174';
const hash=data=>createHash('sha256').update(data).digest('hex');
const studies=[
  {stem:'runs',script:'contest.mjs',groups:30,
    sha:'421904732d31f8770eb4a9760bcb61cb1d69c8a429c0d8dd6f5c7f06fe235cff'},
  {stem:'guarded',script:'contest-guard.mjs',groups:20,
    sha:'b71596a0abd9c7a1d2869758d0110606f4942032fb40e9607e0c386a1bd19cb6'}
];
const [action='audit',dest]=process.argv.slice(2);
assert.ok(['audit','verify','measure'].includes(action),'use audit, verify, or measure NEW_DIR');
if(action==='measure'){
  assert.ok(dest,'measurement needs a new directory');
  mkdirSync(resolve(dest));
}
const tmp=mkdtempSync(join(tmpdir(),'wl-ink-cold-'));
const study=join(tmp,'scratch','trial','cold'),build=join(tmp,'worldlang-dev');
const child=(script,args,env=process.env)=>execFileSync(process.execPath,[join(study,script),...args],{encoding:'utf8',env});
function prepare(){
  for(const dir of [study,join(tmp,'scratch','glyph'),join(build,'runtime'),join(build,'src')])
    mkdirSync(dir,{recursive:true});
  for(const path of ['runtime/ink-profile.js','src/ink-wasm.mjs','src/wasm.mjs']){
    const data=execFileSync('git',['show',revision+':'+path],{cwd:root});
    writeFileSync(join(build,path),data);
  }
  copyFileSync(join(evidence,'sample.json.gz'),join(tmp,'scratch/glyph/sample.json.gz'));
  copyFileSync(join(build,'runtime/ink-profile.js'),join(study,'ink-profile.js'));
  for(const [step,target] of [['narrow','profile'],['signs','signs'],['guard','guard']]){
    execFileSync('git',['apply',join(tests,step+'.patch')],{cwd:study});
    copyFileSync(join(study,'ink-profile.js'),join(study,target+'.mjs'));
  }
  const original=readFileSync(join(tests,'measured.txt'),'utf8');
  const guarded=original.replace('NS:both',"NS:read('./guard.mjs').toString()")
    .replace("read('./contest.mjs')","read('./contest-guard.mjs')");
  writeFileSync(join(study,'contest.mjs'),original);
  writeFileSync(join(study,'contest-guard.mjs'),guarded);
  // Recover the isolated sign change directly from the measured constructor.
  writeFileSync(join(study,'solo.mjs'),original.slice(0,original.indexOf('const names='))+
    "writeFileSync(new URL('./sign-only.mjs',import.meta.url),variants.S);");
  child('solo.mjs',[]);
  copyFileSync(join(tests,'verify.txt'),join(study,'verify.mjs'));
}
function verify(studyScript){
  const expected=JSON.parse(child(studyScript,['proof']));
  return expected;
}
function measured(s){
  const file=join(study,s.stem+'.jsonl');
  const env={...process.env,BLOCKS:String(s.groups)};
  delete env.LIMIT_MS;delete env.UNTIL;
  process.stdout.write(child(s.script,['measure',file],env));
  const bytes=readFileSync(file);
  writeFileSync(join(resolve(dest),s.stem+'.jsonl.gz'),gzipSync(bytes,{level:9}),{flag:'wx'});
  return bytes;
}
function audit(s){
  const rows=action==='measure'?measured(s):gunzipSync(readFileSync(join(evidence,s.stem+'.jsonl.gz')));
  if(action!=='measure')assert.equal(hash(rows),s.sha);
  const [header,...blocks]=rows.toString().trim().split('\n').map(x=>JSON.parse(x));
  assert.equal(header.rounds,s.groups);
  assert.equal(blocks.length,s.groups);
  assert.equal(header.script,hash(readFileSync(join(study,s.script))));
  const sources=verify(s.script);
  assert.equal(hash(readFileSync(join(study,'sign-only.mjs'))),sources.programs.S);
  for(const [key,val] of Object.entries(sources))assert.deepEqual(header[key],val);
  const ids=['A','N','S','NS','AA'],positions=ids.map(()=>[0,0,0,0,0]),precede=ids.map(()=>[0,0,0,0,0]);
  for(const [i,block] of blocks.entries()){
    const {order,sequence,samples}=block;
    assert.equal(block.i,i);
    assert.equal(sequence.length,36);
    assert.deepEqual(Object.keys(samples),order);
    assert.deepEqual([...order].sort(),[...ids].sort());
    for(const [j,key] of order.entries()){
      const k=ids.indexOf(key);positions[k][j]++;
      if(j)precede[ids.indexOf(order[j-1])][k]++;
      for(const metric of ['wall','cpu']){
        const times=samples[key][metric];
        assert.equal(times.length,36);
        assert.ok(times.every(x=>Number.isFinite(x)&&x>=0));
      }
    }
  }
  for(const [i,row] of positions.entries()){
    assert.ok(row.every(n=>n===s.groups/5));
    assert.ok(precede[i].every((n,j)=>n===(i===j?0:s.groups/5)));
  }
  const temp=join(study,'audit.jsonl');
  writeFileSync(temp,rows);
  const stats=JSON.parse(child(s.script,['audit',temp]));
  assert.equal(stats.rounds,s.groups);
  // Recompute rank statistics from the recorded order. The measured harness
  // indexes fixed slices. Here each input occurrence is counted independently.
  const scopes={cold:(j)=>j===0,first:(j,n,k)=>n<6&&k===1,warm:(j,n,k)=>n<6&&k>=3,
    real:(j,n)=>n<6,dense:(j,n)=>n>=6};
  for(const [index,c] of header.info.entries())scopes[c.id]=(j,n)=>n===index;
  const ascending=values=>[...values].sort((x,y)=>x-y);
  const median=a=>{const v=ascending(a);return .5*(v[(v.length-1)>>1]+v[v.length>>1]);};
  const round=x=>Math.round(x*1000)/1000;
  for(const [scope,keep] of Object.entries(scopes))for(const metric of ['cpu','wall']){
    const group=stats.table[scope+'-'+metric],times={};
    for(const key of ids){
      const series=times[key]=blocks.map(({sequence,samples})=>{
        const seen=Array(10).fill(0);
        return samples[key][metric].filter((_,j)=>keep(j,sequence[j],++seen[sequence[j]]));
      });
      const v=ascending(series.flat()),g=group[key];
      assert.equal(g.n,v.length);assert.equal(g.p50,round(median(v)));
      for(const p of [95,99])assert.equal(g['p'+p],round(v[Math.ceil(v.length*p/100)-1]));
      assert.equal(g.max,round(v.at(-1)));
    }
    for(const key of ids)for(const name of ['total','peaks']){
      const reduce=name==='total'?a=>a.reduce((s,x)=>s+x,0):a=>Math.max(...a);
      const paired=times[key].map((sample,i)=>{
        const a=reduce(times.A[i]);
        return reduce(sample)-(['A','AA'].includes(key)?a:(a+reduce(times.AA[i]))/2);
      });
      assert.equal(group[key][name+'Diff'],round(median(paired)));
      assert.equal(group[key][name+'Wins'],paired.filter(x=>x<0).length);
    }
  }
  console.log(JSON.stringify({study:s.stem,blocks:s.groups,sha256:hash(rows),node:header.node}));
  for(const label of ['first-cpu','warm-cpu','real-cpu','real-wall','dense-cpu','vertical-cpu','late-cpu']){
    console.log(label,'n, P50, P95, P99, median paired total difference, wins');
    for(const key of ids){
      const {n,p50,p95,p99,totalDiff,totalWins}=stats.table[label][key];
      console.log(key,n,p50,p95,p99,totalDiff,totalWins);
    }
  }
}
try{
  prepare();
  if(action!=='measure'){
    const expected=JSON.parse(readFileSync(join(evidence,'compared.json'),'utf8'));
    for(const target of ['profile','signs','guard'])
      assert.deepEqual(JSON.parse(child('verify.mjs',['./'+target+'.mjs'])),expected);
    const {inkEnvelopeKernel}=await import(pathToFileURL(join(build,'src/ink-wasm.mjs')));
    const kernel=Buffer.from(inkEnvelopeKernel()).toString('base64');
    const changes=['profile','sign-only','signs','guard'].map(id=>readFileSync(join(study,id+'.mjs'),'utf8'));
    const baseline=readFileSync(join(build,'runtime/ink-profile.js'),'utf8');
    const checked=oracle([baseline,...changes],kernel);
    console.log('Differential per variant',expected.cases,expected.compared,'independent',checked);
  }
  if(action!=='verify')for(const s of studies)audit(s);
}finally{
  rmSync(tmp,{recursive:true,force:true});
}
