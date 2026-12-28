// Compare byte-identical offline releases. Two fresh runtimes reverse the
// module load order. All six two-of-four schedules balance GC phase bias.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {loader,entries} from './emission-worker.mjs';
const ROOT=fileURLToPath(new URL('..',import.meta.url));
const [baseline,revision,target=join(ROOT,'evidence/sunpath/emission.json')]=process.argv.slice(2);
const sequence='0011'+'1100'+'0110'+'1001'+'0101'+'1010';
if(baseline==='--child'){
  const order=Number(target),builds=[];
  for(const k of [order,1-order])builds[k]=await loader(k?ROOT:resolve(revision));
  const rows={};
  for(const path of order?[...entries].reverse():entries){
    const image=builds[order](path);
    const samples=[];
    for(let r=-1;r<4;r++)for(const id of sequence){
      const k=Number(id)^order,{digest,bytes,elapsed,phases}=builds[k](path);
      assert.equal(digest,image.digest);assert.equal(bytes,image.bytes);
      if(r>=0)samples.push({k,elapsed,phases});
    }
    rows[path]={digest:image.digest,bytes:image.bytes,samples};
  }
  console.log(JSON.stringify(rows));
}else{
  const combined=baseline==='--combined';
  if(baseline&&!combined)assert.match(revision,/^[0-9a-f]{40}$/);
  const read=path=>JSON.parse(readFileSync(path));
  function aggregate(){
    const files=['emission','emission-b','emission-c'].map(id=>read(join(ROOT,'evidence/sunpath',id+'.json')));
    for(const file of files){
      assert.equal(file.node,files[0].node);
      assert.equal(file.revision,files[0].revision);
      assert.equal(file.rounds.length,2);
    }
    return {rounds:files.flatMap(file=>file.rounds)};
  }
  const data=combined?aggregate():baseline?{node:process.version,revision,rounds:[0,1].map(i=>JSON.parse(execFileSync(process.execPath,
    [process.argv[1],'--child',baseline,String(i)],{encoding:'utf8'})))}:read(target);
  assert.equal(data.rounds.length,combined?6:2);
  const build=await loader(ROOT);
  const q=(a,p=.5)=>a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];
  for(const path of entries){
    const {digest,bytes}=build(path);
    for(const [i,r] of data.rounds.entries()){
      const s=r[path];
      assert.equal(digest,s.digest);assert.equal(bytes,s.bytes);
      assert.equal(s.samples.map(x=>x.k^(i%2)).join(''),sequence.repeat(4));
    }
    for(const k of [0,1]){
      const rounds=data.rounds.map(r=>r[path].samples.filter(x=>x.k===k));
      const samples=rounds.flat(),times=samples.map(x=>x.elapsed);
      assert.ok(times.length===48*data.rounds.length&&times.every(t=>t>0&&Number.isFinite(t)));
      const phases=Object.fromEntries(Object.keys(samples[0].phases).map(p=>[p,q(samples.map(x=>x.phases[p]))]));
      const tails=combined?{max:q(times,1),over100:times.filter(x=>x>100).length}:null;
      console.log(JSON.stringify({path,k,bytes,phases,...tails,rounds:rounds.map(a=>q(a.map(x=>x.elapsed))),p50:q(times),p95:q(times,.95),p99:q(times,.99)}));
    }
  }
  if(baseline&&!combined)writeFileSync(target,JSON.stringify(data)+'\n',{flag:'wx'});
}
