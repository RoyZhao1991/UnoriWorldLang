// CPU only. Run from repository root:
// node tests/ai-telemetry-bench.mjs > evidence/ai-telemetry.json
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpus,release} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,rng} from './util.mjs';

const names=['attempt1','stdlib'];
const width=960,height=540,warmup=4096,samples=8192,period=512,seed=0x81acfe;
const script=fileURLToPath(import.meta.url);
const source=name=>'trials/telemetry/'+name+'.wl';

// Compile exactly once per program, each in a fresh Node process. The
// parent reuses those binaries. Exclude process startup and serialization.
if(process.argv[2]==='--compile'){
  const name=process.argv[3];
  assert.ok(names.includes(name));
  const file=join(ROOT,source(name)),start=performance.now();
  const c=compile(file,{portable:true,opt:true});
  const compileMs=performance.now()-start;
  process.stdout.write(JSON.stringify({meta:c.meta,wasm:Buffer.from(c.wasm).toString('base64'),
    compileMs,layoutBytes:c.report.memoryBytes,codeBytes:c.report.codeBytes}));
}else{
  console.log(JSON.stringify(measure()));
}

function prepare(name,inputs){
  const c=JSON.parse(execFileSync(process.execPath,[script,'--compile',name],{encoding:'utf8'}));
  c.wasm=Buffer.from(c.wasm,'base64');
  const p=instantiate(c);p.init();
  const io=ports(p),I=p.i32,L=p.meta.layout;
  const apply=inputs.map(v=>io.prepare(v,'user'));
  const output=p.meta.ports.filter(x=>x.mode==='output').map(x=>p.meta.state[x.key]);
  const count=p.meta.state[p.meta.ports.find(x=>x.name==='count').key].addr>>2;
  const cmdN=L.cmd_n.addr>>2;
  const times=new Uint32Array(samples);
  let checksum=2166136261;
  function collect(addr,words){
    const end=(addr>>2)+words;
    for(let j=addr>>2;j<end;j++)checksum=Math.imul(checksum^I[j],16777619);
  }
  function record(frame,index){
    apply[frame]();
    const start=process.hrtime.bigint();
    p.X.tick();
    p.X.view(0,width,height);
    const elapsed=process.hrtime.bigint()-start;
    if(index>=0){
      times[index]=Number(elapsed);
      assert.equal(I[count],32);
      assert.equal(I[L.n_dyn.addr>>2],32);
      assert.equal(I[L.stats.addr>>2],32);
      for(const {addr,words} of output)collect(addr,words);
      collect(L.insts.addr,32*16);
      collect(L.cam.addr,12);
      collect(L.stats.addr,3);
      collect(L.visible.addr,32);
      collect(L.cmd_n.addr,1);
      collect(L.cmd.addr,I[cmdN]);
    }
    // Consume the finite HUD stream without running the host's text parser.
    I[cmdN]=0;
  }
  function report(){
    const sorted=times.slice().sort();
    const q=f=>sorted[Math.ceil(samples*f)-1];
    return {source:source(name),compileMs:+c.compileMs.toFixed(3),
      wasmBytes:c.wasm.byteLength,codeBytes:c.codeBytes,layoutBytes:c.layoutBytes,
      wasmLinearMemoryBytes:p.X.memory.buffer.byteLength,checksum:(checksum>>>0).toString(16).padStart(8,'0'),
      medianNs:q(.5),p95Ns:q(.95),p99Ns:q(.99),rawNs:Array.from(times)};
  }
  return {record,report};
}

function measure(){
  const random=rng(seed);
  const grid=Array.from({length:32},(_,i)=>[(i%8)*.5-1.75,Math.floor(i/8)-1.5,0]);
  const inputs=Array.from({length:period},(_,i)=>({
    sample:grid[i%32],accept:true,clear:false,
    target:[0,0,0].map(()=>Math.floor(random()*513-256)/128)
  }));
  const scenes=names.map(name=>prepare(name,inputs));
  for(const scene of scenes)for(let k=0;k<32;k++)scene.record(k,-1);
  // Flip which program leads every frame and every replay of the input
  // period. Every distinct input is measured equally in both orders.
  for(let k=0;k<warmup+samples;k++){
    const first=(k+Math.floor(k/period))%2;
    scenes[first].record(k%period,k-warmup);
    scenes[1-first].record(k%period,k-warmup);
  }
  const [attempt1,stdlib]=scenes.map(s=>s.report());
  assert.equal(attempt1.checksum,stdlib.checksum,'different outputs or draw records');
  return {measuredUTC:new Date().toISOString(),cpu:cpus()[0].model,node:process.version,
    platform:process.platform,arch:process.arch,os:release(),width,height,warmup,samples,period,seed,
    workload:'32 accepted grid samples always present. Cyclic replacement, new seeded target every tick. Same 512-input period, balanced lead order.',
    timed:'Individual calls to Wasm tick + view including boundary calls and timer noise. Nearest-rank quantiles. No batches.',
    excluded:'Input application, checksum, command consumption, GPU, host UI and display.',
    checksumScope:'FNV-1a over ordered 32-bit words of all output ports, instances, camera, main-view stats, visibility indices and HUD command stream on every measured tick.',
    compilation:'One portable optimized compile per fresh Node process, excluding process startup. File caches are not flushed. No statistical conclusion from compilation time.',
    memory:'layoutBytes is compiler-reported, wasmLinearMemoryBytes is actual allocated linear memory. Excludes JS heap, engine code and GPU.',
    attempt1,stdlib};
}
