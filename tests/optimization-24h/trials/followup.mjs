// Supplementary checks, never counted as another first draft. Reuse the trial
// toolchain for 05 and 06. Only 04 uses a type option in the new compiler.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {mem,src} from '../../util.mjs';
import {compile,checkOnly} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {evidence,logs,source} from './records.mjs';
import {frozen} from './frozen.mjs';
import {sha,digest,drafts,verifyExtra} from './replay.mjs';
import {schedule,reference,verifyState,sizes} from './oracle.mjs';
import {record} from './capture.mjs';
import {common,extra} from './visual-checks.mjs';

const [mode,path]=process.argv.slice(2),capture=mode==='--capture';
assert.ok(!mode||capture&&path||mode==='--audit');
const folder=path??join(evidence,'post');
if(capture)mkdirSync(folder,{recursive:true});
const data=logs(),all=drafts(data);
const historical=(id,side)=>JSON.parse(gunzipSync(readFileSync(join(evidence,'webgpu',id+'-'+side+'-first.json.gz'))));
const load=n=>readFileSync(new URL('../language/'+n+'/main.wl',import.meta.url),'utf8');
const changes={'04':load('window'),'05':load('parallel')};
const code=all.find(t=>t.id==='05'&&t.side==='world').files['main.wl'];
assert.equal(changes['05'],code.replace('x*(1.0+b+k*power)-(1.0+b+k)*u','x*(1.0+k*power)+b*x-(1.0+k+b)*u'));
assert.notEqual(changes['05'],code);
const live={check:s=>checkOnly(mem,src(s)).json(),
  build:s=>compile(mem,{...src(s),portable:true,stableShaderNames:true}),webPage};
const inputs=['','ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Space','','Space','KeyR','KeyM','Digit0',''];
const keys=sizes.flatMap(()=>inputs),resize=sizes.flatMap(size=>inputs.map(()=>size));
keys[0]='Space';
const configs={
  '04':{extraFields:['ratios.samples.entries','ratios.samples.next','ratios.samples.used','ratios.elapsed']},
  '05':{},'06':{keys,resize}
};
const report={};
function compare(a,b,fields){
  for(const n of fields)assert.deepEqual(a[n],b[n],n);
}
await frozen(async engine=>{
  let reflow;
  const base=capture?engine.build(source(data.find(t=>t.side==='world').rows[0])['main.wl']):null;
  const resizeDrafts=all.filter(t=>t.id==='06').sort((a,b)=>Number(a.side==='world')-Number(b.side==='world'));
  const revised=['04','05'].map(id=>({id,side:'world',files:{'main.wl':changes[id]},stage:'revision',
    submitted:false,sourceSHA256:sha(changes[id])}));
  for(const draft of [...revised,...resizeDrafts]){
    const {id,side,stage,sourceSHA256}=draft,config=configs[id],sequence=config.keys??schedule(id);
    const key=[id,side,stage].join('-'),file=join(folder,key+'.json.gz');
    if(capture){
      console.log(new Date().toISOString(),key);
      const r=await record(draft,id==='04'?live:engine,base,undefined,config);
      writeFileSync(file,gzipSync(JSON.stringify(r)),{flag:'wx'});
    }
    const bytes=readFileSync(file),r=JSON.parse(gunzipSync(bytes));
    assert.deepEqual([r.id,r.side,r.stage,r.sourceSHA256],[id,side,stage,sourceSHA256]);
    assert.equal(r.frames.length,sequence.length);
    assert.deepEqual(r.errors,[]);
    assert.ok(r.device.adapter.vendor&&!r.device.adapter.isFallbackAdapter);
    const ref=reference(id);
    if(id==='06'&&side==='three')reflow=r;
    const a=id==='06'?reflow:historical(id,id==='04'?'world':'three');
    assert.deepEqual(a.device,r.device);
    const paired=['state','hdr','rgba','coverage','peak','canvasFormat','hdrFormat'];
    if(id==='04')paired.push('extra','runs','panels','chart');
    for(const [i,v] of r.frames.entries()){
      const k=sequence[i],expected=ref(k);
      verifyState(v.state,expected);
      verifyExtra(id,v.state,v.extra,expected,side);
      common(id,v,id==='06'?Math.floor(i/inputs.length):i,k);
      extra(id,v,side,expected);
      compare(v,a.frames[i],paired);
      if(id==='06'&&i&&i%inputs.length===0){
        assert.equal(v.state[4],0);
        assert.deepEqual(v.state,r.frames[i-1].state);
      }
    }
    report[key]={sha256:sha(bytes),sourceSHA256,inputs:digest(sequence),
      compiler:id==='04'?'current':'frozen',frames:r.frames.length,
      against:id==='06'&&side==='three'?null:a.side,paired:r===a?[]:paired};
    console.log(key,r.frames.length,'passed');
  }
});
const summary=join(folder,'report.json');
if(capture)writeFileSync(summary,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(report,JSON.parse(readFileSync(summary)));
