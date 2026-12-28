// Execute from the project root. No mode starts a browser unless it is
// explicitly named --verify, --time or --run.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,engines,orders,points,warm,count,checks,verifyHit,digest} from './pick-engines-model.mjs';
import {sizes,screenRay,babylonGraph,threeGraph} from './pick-engines-peers.mjs';
import {capture,peerSha,versions} from './pick-engines-browser.mjs';

const groups=[[1024,1,1],[16,1,1],[1,1,1],[1,1,1]];
const read=path=>JSON.parse(readFileSync(path,'utf8'));
export function artifacts(){
  const result=build();
  result.builds.peers=peerSha;
  result.builds.driver=digest(readFileSync(new URL('./pick-engines-browser.mjs',import.meta.url)));
  result.builds.model=digest(readFileSync(new URL('./pick-engines-model.mjs',import.meta.url)));
  return result;
}

export function checkPage(row,testing,prior,policy='clock'){
  assert.ok(['initial','merge','clock'].includes(policy));
  let previous=screenRay([0,0]);
  assert.ok(row.startup>0&&Number.isFinite(row.startup));
  assert.equal(row.device.isFallbackAdapter,false);
  assert.ok(row.device.agent&&row.device.vendor&&row.device.architecture);
  if(prior)assert.deepEqual(row.device,prior.device);
  verifyHit(row.first,[0,0],row.overlap);
  if(prior)assert.deepEqual(row.first,prior.first);
  assert.equal(row.samples.length,testing?checks(row.overlap).length:points.length);
  if(!testing)assert.deepEqual(row.counters,row.name==='world'?{jobs:points.length*4,bytes:points.length*16}:null);
  const inputs=testing?checks(row.overlap):points;
  const hitKey=row.name+' '+row.round;
  for(const [j,s] of row.samples.entries()){
    verifyHit(s.hit,inputs[j],row.overlap);
    if(prior)assert.deepEqual(s.hit,prior.samples[j].hit,hitKey+' query '+j);
    if(testing){
      assert.deepEqual(s.groups,groups,hitKey+' dispatch '+j);
      assert.deepEqual(s.copies,[16],hitKey+' copy '+j);
      assert.deepEqual(s.maps,[[1,16]],hitKey+' map '+j);
      assert.deepEqual(s.ray,screenRay(inputs[j]),hitKey+' ray '+j);
      if(policy!=='initial'){
        const shape={world:[1],babylon:[2],three:[1,1]};
        assert.deepEqual(s.submits,shape[row.name]);
      }
      if(row.name==='world'){
        const changed=s.ray.flatMap((v,i)=>Object.is(v,previous[i])?[]:[i]);
        const writes=changed.length?[4*(changed.at(-1)-changed[0]+1)]:[];
        if(policy!=='clock')writes.push(16);
        assert.deepEqual(s.writes,writes);
        previous=s.ray;
      }else assert.deepEqual(s.writes,[16]);
    }else if(j>=warm){
      assert.ok(Number.isFinite(s.elapsed)&&s.elapsed>0&&Number.isFinite(s.submit)&&s.submit>=0&&s.submit<=s.elapsed);
    }else assert.ok(!('elapsed' in s)&&!('submit' in s));
  }
}
export function auditVerify(data,builds,policy){
  assert.deepEqual(data.builds,builds);
  assert.deepEqual(data.versions,versions);
  assert.equal(data.rows.length,6);
  const refs={};
  for(const [i,row] of data.rows.entries()){
    const overlap=i>=3,order=overlap?[...engines].reverse():engines;
    assert.deepEqual([row.name,row.round,row.overlap],[order[i%3],+overlap,overlap]);
    assert.equal(row.centers,builds[overlap?'overlap':'grid'].centers);
    assert.deepEqual(row.device,data.rows[0].device);
    checkPage(row,true,refs[overlap],policy);refs[overlap]??=row;
  }
  const first=checks(false).length-points.length;
  return {...refs.false,samples:refs.false.samples.slice(first)};
}
const percentile=(a,p)=>a[Math.ceil(a.length*p)-1];
function stats(values){
  const a=values.toSorted((a,b)=>a-b);
  return {n:a.length,p50:percentile(a,.5),p95:percentile(a,.95),p99:percentile(a,.99),max:a.at(-1)};
}
export function audit(data,verification,builds,policy){
  const ref=auditVerify(verification,builds,policy);
  const traces=new Set();
  assert.deepEqual(data.builds,builds);
  assert.deepEqual(data.versions,versions);
  assert.equal(data.rows.length,18);
  for(const [i,row] of data.rows.entries()){
    const round=Math.floor(i/3);
    assert.deepEqual([row.name,row.round,row.overlap],[orders[round][i%3],round,false]);
    checkPage(row,false,ref,policy);
    const trace=JSON.stringify(row.samples.slice(warm).map(s=>[s.submit,s.elapsed]));
    assert.ok(!traces.has(trace),'copied timing trace');
    traces.add(trace);
  }
  const results={};
  for(const name of engines){
    const pages=data.rows.filter(r=>r.name===name);
    const samples=pages.flatMap(r=>r.samples.slice(warm));
    assert.equal(samples.length,count*orders.length);
    const totals=samples.map(s=>s.elapsed);
    const total=totals.reduce((a,b)=>a+b,0);
    results[name]={
      startup:stats(pages.map(r=>r.startup)),
      roundP50:pages.map(r=>stats(r.samples.slice(warm).map(s=>s.elapsed)).p50),
      submit:stats(samples.map(s=>s.submit)),complete:stats(totals),
      serialQueriesPerBusySecond:samples.length*1000/total,
    };
  }
  const lead={};
  for(const k of ['p50','p95','p99']){
    const [a,b,c]=engines.map(name=>results[name].complete[k]);
    lead[k]=Math.min(b,c)/a;
  }
  return {scope:'09.01 compute only. Milliseconds from cursor input to 16-byte CPU hit. No rendering or batched throughput.',device:ref.device,
    triangles:sizes.centers,groups,readBytes:16,warmups:warm,perRound:count,rounds:orders.length,
    validationQueries:verification.rows.reduce((n,r)=>n+r.samples.length,0),
    hitsPerRound:ref.samples.slice(warm).filter(s=>s.hit[0]>=0).length,results,speedupVsFastestPeer:lead};
}

async function cpuCheck(modules){
  // Lower the TSL graph to WGSL without initializing a driver. This checks
  // graph construction only, not shader validation on a particular adapter.
  const T=await import(pathToFileURL(join(modules,'three/build/three.webgpu.js')));
  const renderer=new T.WebGPURenderer({canvas:{width:320,height:320,style:{}}});
  renderer.hasFeature=()=>false;
  for(const control of [false,true]){
    const {init,jobs}=threeGraph(T,control);
    const babylon=babylonGraph(control);
    assert.deepEqual(babylon.map(j=>j.groups),[16384,1024,16,1,1]);
    for(const [i,job] of [init,...jobs].entries()){
      const b=renderer.backend.createNodeBuilder(job,renderer);
      b.build();
      assert.equal(job.count,sizes[babylon[i].out]);
      for(const code of [b.computeShader,babylon[i].code]){
        assert.match(code,/@workgroup_size\(\s*64/);
        assert.match(code,i===0?/pickSeed/:i===1?/pickTriangle/:/pickNearest/);
        assert.doesNotMatch(code,/undefined/);
      }
    }
  }
}

async function main(){
  const [mode='--check',directory,external='../speed-ref/node_modules']=process.argv.slice(2);
  assert.ok(['--check','--verify','--time','--audit','--run'].includes(mode));
  const {pages,builds}=artifacts();
  if(mode!=='--audit'){
    const modules=resolve(mode==='--check'?directory??external:external);
    for(const [key,pkg] of [['three','three'],['babylon','@babylonjs/core']])assert.equal(read(join(modules,pkg,'package.json')).version,versions[key]);
    if(mode==='--check'){
      await cpuCheck(modules);
      console.log(JSON.stringify({versions,builds,queries:points.length,scope:'CPU only, no hardware execution'}));
      return;
    }
    assert.ok(directory,'Specify a fresh output directory for hardware results');
    mkdirSync(directory,{recursive:true});
    async function collect(testing){
      const file=join(directory,testing?'verify.json':'time.json');
      assert.ok(!existsSync(file),'Refusing to overwrite '+file);
      const rows=[],probe=testing?null:auditVerify(read(join(directory,'verify.json')),builds);
      const data={builds,versions,rows};
      await capture(pages,modules,testing,row=>{
        checkPage(row,testing,testing?rows.find(r=>r.overlap===row.overlap):probe);
        rows.push(row);
      });
      if(testing)auditVerify(data,builds);
      writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
    }
    if(mode!=='--time')await collect(true);
    if(mode==='--verify'){console.log('All three engines passed the grid and overlap controls');return;}
    await collect(false);
  }
  const report=audit(read(join(directory,'time.json')),read(join(directory,'verify.json')),builds);
  console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
