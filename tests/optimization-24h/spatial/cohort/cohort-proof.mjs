// Five-node network with a shunt at every node. Test the full, independent
// matrix, ordered diagnostics and every byte of each private prior cache.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {src} from './main-roles/tests/util.mjs';
import {sha,same,build} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
const read=name=>readFileSync(new URL('./cohort-source/'+name+'.wl',import.meta.url),'utf8');
const law=read('medium'),base=read('main');
const labels=process.env.ROLES?['main-roles-env','main-roles-group','main-roles-meter']:['environment','cohort','cohort-witness'];
const compilers=await Promise.all(labels.map(async name=>
  (await import(pathToFileURL(resolve(name,'src/compile.mjs')))).compile));
function group(text,law,opt){
  const worlds=compilers.map(compiler=>build({text},{...src(text,{'medium.wl':law}),compiler,opt}));
  for(const w of worlds.slice(1)){
    same([worlds[0],w]);
    for(const key of ['relationWords','stateBytes','memory','keyWords'])assert.equal(w.info[key],worlds[0].info[key]);
    assert.deepEqual(w.c.report.networks,worlds[0].c.report.networks);
  }
  return worlds;
}
const matrix=(n,fn)=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>fn(i,j)));
function solve(data){
  const n=5,h=data.film;
  const ratio=Object.is(data.polarity,-0)?.5:1;
  const g=data.strength.reduce((s,x)=>s+Number(x),0)*ratio;
  const m=[1,data.weight,data.gap?0:1,1,1];
  const k=matrix(n,(i,j)=>i===j?0:g*m[i]*m[j]);
  const M=matrix(n,(i,j)=>i===j?h+k[i].reduce((s,x)=>s+x,0):-k[i][j]);
  const A=M.map((row,i)=>row.concat(i?0:data.drive));
  for(let i=0;i<n;i++){
    let p=i;
    for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;
    [A[i],A[p]]=[A[p],A[i]];
    const div=A[i][i];
    assert.ok(div>0);
    for(let j=i;j<=n;j++)A[i][j]/=div;
    for(let j=0;j<n;j++)if(j!==i){
      const a=A[j][i];
      for(let t=i;t<=n;t++)A[j][t]-=a*A[i][t];
    }
  }
  return {k,M,v:A.map(r=>r[n])};
}
const cert=w=>w.c.report.relationCache.find(r=>r.cohort)?.cohort;
const load=(w,key)=>w.w.i32[cert(w)[key]>>2];
const version=w=>w.c.report.relationCache.map(r=>w.w.i32[r.base>>2]);
function exercise(opt,twin=false){
  let text=process.env.AUTO?base.replace("  body a,b,c,d,e\n",""):base;
  if(twin)text=text.replace('output current:', 'output mirror:f32=0.0\noutput current:').replace(
    '    let q=supply','    let x=supply(pa,pb,pc,pd,pe,bath,drive*0.5)\n    mirror=x.a\n    let q=supply');
  const worlds=group(text,law,opt);
  assert.ok(!cert(worlds[0])&&cert(worlds[1])&&cert(worlds[2]));
  const [a,b,w]=worlds;
  assert.equal(cert(b).sites,10);
  let steps=0,success=0,failures=0;
  const max={value:0,flux:0,residual:0,upper:0};
  const stream=createHash('sha256');
  let data={strength:[.25,.125,.125],film:1,weight:1,polarity:0,gap:false,blocked:false,drive:1};
  const details=[];
  function step(patch={},opts={}){
    const {name,trap=false,hot,valid}=opts;
    const hits=load(w,'meter'),counters=version(w);
    data={...data,...patch};
    let result;
    const codes=[];
    for(const p of worlds){
      if(trap){
        let message;
        try{p.step(patch);}catch(e){message=e.message;}
        assert.match(message??'',/division by zero/);
        codes.push(p.w.i32[0]);
      }else result=p.step(patch);
    }
    const warmed=load(w,'meter')-hits;
    if(hot!==undefined)assert.equal(warmed,hot,name);
    if(valid!==undefined)assert.equal(load(w,'base'),valid,name);
    assert.equal(load(b,'base'),load(w,'base'));
    for(const p of worlds.slice(1)){
      same([a,p]);
      assert.deepEqual(p.counters(),a.counters());
      assert.deepEqual(version(p),version(a));
      for(const record of a.c.report.relationCache){
        const start=record.base>>2;
        assert.deepEqual(p.w.i32.subarray(start,start+record.words),a.w.i32.subarray(start,start+record.words));
      }
    }
    if(trap){assert.equal(new Set(codes).size,1);failures++;}
    else if(!data.blocked){
      assert.equal(result.status,0,name);
      const {k,M,v}=solve(data);
      const x=[...result.potentials,result.last];
      const delta=x.map((u,i)=>Math.abs(u-v[i]));
      const residual=M.map((r,i)=>Math.abs(r.reduce((t,z,j)=>t+z*x[j],0)-(i?0:data.drive)));
      const upper=Math.max(...residual)/data.film;
      max.upper=Math.max(max.upper,upper);
      max.value=Math.max(max.value,...delta);
      max.residual=Math.max(max.residual,...residual);
      max.flux=Math.max(max.flux,Math.abs(result.current-k[0][4]*(v[0]-v[4])));
      assert.ok(Math.max(...delta)<=upper+1e-12);
      assert.equal(result.gain,k[0][4]);
      if(twin)assert.ok(Math.abs(result.mirror-.5*v[0])<5e-6);
      success++;
    }
    stream.update(a.state);steps++;
    if(name)details.push({name,warmed,valid:load(w,'base'),before:counters,after:version(w),codes});
  }
  const hot=twin?2:1,miss=twin?1:0;
  step({blocked:true,divisor:0},{name:'not reached',hot:0,valid:0});
  step({blocked:false,divisor:1},{name:'cold',hot:miss,valid:1});
  step({drive:-2,noise:3},{name:'source only',hot,valid:1});
  step({film:1.25},{name:'boundary only',hot,valid:1});
  step({weight:2},{name:'material',hot:miss,valid:1});
  step({gap:true},{name:'disconnect',hot:miss,valid:1});
  step({gap:false},{name:'rejoin',hot:miss,valid:1});
  const snapshot=Buffer.from(a.state),saved={...data};
  for(const trouble of [0,2,3]){
    step({polarity:-0,trouble},{name:'trap'+trouble,trap:true,hot:0,valid:0});
    step({},{name:'retry'+trouble,trap:true,hot:0,valid:0});
    step({sentinel:false},{name:'deactivate'+trouble,hot:miss,valid:1});
    step({sentinel:true,trouble:-1,polarity:0},{name:'undo'+trouble,hot:miss,valid:1});
  }
  step({divisor:0},{name:'argument check',trap:true,hot:0,valid:1});
  step({divisor:2},{name:'unused lane',hot,valid:1});
  step({weight:.5,polarity:-0},{name:'prior to restore',hot:miss});
  for(const p of worlds)p.state.set(snapshot);data=saved;
  step({},{name:'restore',hot:miss,valid:1});
  const first=a.c.report.relationCache[0],epoch=first.sharedKeys[0].base>>2;
  for(const p of worlds)p.w.i32[epoch]=-1;
  step({},{name:'epoch tag mismatch',hot:miss,valid:1});
  for(const p of worlds)p.w.i32[epoch]=-1;
  step({polarity:-0,weight:1.5,drive:2},{name:'epoch change',valid:1});
  for(const p of worlds)p.w.i32[first.base>>2]=-1;
  step({weight:2,polarity:0},{name:'counter wraps',valid:1});
  step({},{name:'revalidate',valid:1});
  for(const p of worlds)p.w.i32[first.base>>2]=0;
  step({},{name:'first record invalidated',valid:1});
  const n=process.argv.includes('--smoke')?8:4096;
  for(let i=0;i<n;i++){
    step({strength:[.25,(1+(Math.floor(i/17)%5))*.125,.125],polarity:Math.floor(i/7)%2?-0:0,
      film:1+(Math.floor(i/19)%4)*.25,weight:.5+(Math.floor(i/23)%5)*.25,gap:Math.floor(i/31)%2===1,
      drive:(i%2?1:-1)*(1+i%5*.125),noise:i,divisor:1+i%3});
  }
  assert.ok(max.value<1e-5&&max.flux<1e-5&&max.upper<1e-5);
  return {opt,twin,steps,success,failures,max,details,hits:load(w,'meter'),cohort:cert(b),
    stateSha:stream.digest('hex'),source:sha(text),bytes:worlds.map(x=>x.info.standardBytes)};
}
const asym=group(base,read('asymmetric'),true);
for(const w of asym)assert.equal(cert(w),undefined);
assert.equal(asym[0].info.standardSha,asym[1].info.standardSha);
const results=[];
for(const opt of [true,false])for(const twin of [false,true])results.push(exercise(opt,twin));
for(let i=0;i<2;i++)assert.equal(results[i].stateSha,results[i+2].stateSha);
console.log(JSON.stringify({utc:new Date(),node:process.version,law:sha(law),results}));
