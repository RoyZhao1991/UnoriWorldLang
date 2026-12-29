// Rebuild just the code shipped by combined.sh ... prepare assignment.
// Measure actual mid-morph inputs against the unaccelerated portable sort.
// The CPU clock covers the main JS thread only, not compiler helper threads.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {read} from '../glyph/pack.mjs';

const [action,file,which]=process.argv.slice(2);
const hash=s=>createHash('sha256').update(s).digest('hex');
const modes=['held','target'];
function report(data){
  assert.equal(data.steps.length,14);
  for(const mode of modes)for(const metric of data.cpu?['wall','cpu']:['wall']){
    const rows=data.all.map(row=>metric==='wall'?row[mode]:row[mode+'Cpu']);
    for(const a of rows)assert.ok(a.length===70&&a.every(x=>x>=0&&Number.isFinite(x)));
    const stats=select=>{
      const a=rows.flatMap(select).sort((a,b)=>a-b);
      return [.5,.95,.99,1].map(p=>a[Math.ceil(a.length*p)-1].toFixed(2)).join('/');
    };
    const peak=rows.map(a=>Math.max(...a.slice(42)));
    const round=peak.indexOf(Math.max(...peak));
    console.log(mode,metric,rows.length,'first',stats(a=>a[0]),'batch',stats(a=>a.slice(0,14).reduce((p,x)=>p+x)),
      'hot',stats(a=>a.slice(42)),'worst hot round',round+1);
  }
}
if(action==='audit'){
  report(read(file));
}else if(action==='measure'){
  const rounds=Number(process.env.WL_ROUNDS??24);
  assert.ok(Number.isInteger(rounds)&&rounds>0);
  const all=[];
  let steps,calls;
  for(let i=0;i<rounds;i++){
    const times={};
    for(const m of i%2?modes.slice().reverse():modes){
      const raw=execFileSync(process.execPath,[process.argv[1],'child',file,m],{encoding:'utf8'});
      const r=JSON.parse(raw);
      steps??=r.steps;calls??=r.calls;
      assert.deepEqual(r.steps,steps);assert.equal(r.calls,calls);
      times[m]=r.wall;times[m+'Cpu']=r.cpu;
    }
    all.push(times);
  }
  const data={node:process.version,utc:new Date().toISOString(),steps,calls,cpu:true,all};
  report(data);
  writeFileSync(file,gzipSync(JSON.stringify(data),{level:9}),{flag:'wx'});
}else if(action==='child'){
  assert.ok(modes.includes(which));
  const dir=resolve(process.env.WL_GLYPH_DIR);
  const {calls}=read(process.env.WL_GLYPH_SIGNALS??join(dir,'signals.json.gz'));
  const unpack=(s,T=Float32Array)=>{const b=Buffer.from(s,'base64');return new T(b.buffer,b.byteOffset,b.byteLength/4);};
  const live=calls.filter(c=>c.active).map(c=>({
    in:[unpack(c.before),unpack(c.after),{beforeText:c.beforeText,afterText:c.afterText,aspect:c.aspect}],
    out:unpack(c.result,Uint32Array),step:c.step
  }));
  assert.equal(calls.length,29);assert.equal(live.length,14);
  const limit=Math.max(...live.map(r=>r.out.length));
  let path;
  if(which==='held'){
    path=join(resolve(process.env.WL_GLYPH_PORTABLE),'next/runtime/ink-match.js');
  }else{
    const {orderKernel}=await import(pathToFileURL(join(dir,'next/src/ink-order.mjs')));
    const {bytes}=orderKernel(limit);
    const source=name=>readFileSync(join(dir,'next/runtime/ink-'+name+'.js'),'utf8');
    const header='const inkOrderProgram="'+Buffer.from(bytes).toString('base64')+'",inkOrderLimit='+limit+';\n';
    path='data:text/javascript;base64,'+Buffer.from(header+source('assignment')+'\n'+source('match')).toString('base64');
  }
  const {matchInk}=await import(path);
  const wall=[],cpu=[];
  for(let r=0;r<5;r++)for(const c of live){
    const begin=process.threadCpuUsage(),t=performance.now(),map=matchInk(...c.in);
    wall.push(performance.now()-t);
    const {user,system}=process.threadCpuUsage(begin);
    cpu.push((user+system)/1000);
    assert.deepEqual(map,c.out);
  }
  console.log(JSON.stringify({steps:live.map(c=>c.step),calls:hash(JSON.stringify(calls)),wall,cpu}));
}else throw Error('use measure OUT or audit FILE');
