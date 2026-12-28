// Audit the two failed HDR conversions in isolated copies. Their original
// quality gates must still fail for the recorded, distinct reasons.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {ROOT} from './util.mjs';

const dir=join(ROOT,'evidence/solar-disk');
function run(root,file,suite,conversion){
  const args=[join(root,'tests/solar-disk.mjs'),'--audit',join(dir,file),suite,conversion];
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});
  assert.equal(r.signal,null);
  if(file===suite+'.json'||file==='implicit/quality.json'||file.startsWith('intrinsic/'))assert.equal(r.status,0,r.stderr);
  else{
    assert.equal(r.status,1,r.stderr);
    assert.match(r.stderr,conversion==='implicit'?/z.max<\.001/:/AssertionError .*0\.53\/single/);
  }
  return JSON.parse(r.stdout);
}

const old=run(ROOT,'implicit/holdout.json','holdout','implicit');
const held=run(ROOT,'holdout.json','holdout','explicit');
const primary=run(ROOT,'quality.json','quality','explicit');
run(ROOT,'implicit/quality.json','quality','implicit');
const changes={};
for(const id of ['quality','holdout']){
  const [before,after]=['implicit','.'].map(prefix=>JSON.parse(readFileSync(join(dir,prefix,id+'.json'))));
  let changed=0,frames=0;
  for(const [i,r] of before.rows.entries()){
    const now=after.rows[i];
    assert.deepEqual(r.step,now.step);
    for(const k of ['rgba','faces','bytes','wasm','ticks','adapter','state'])
      assert.deepEqual(r.paired[k],now.paired[k]);
    if(r.paired.hdr!==now.paired.hdr)frames++;
    const [a,b]=[r,now].map(row=>Buffer.from(row.pairedSamples,'base64'));
    for(let j=0;j<a.length;j+=9){
      assert.deepEqual(a.subarray(j+6,j+9),b.subarray(j+6,j+9));
      for(let k=j;k<j+6;k+=2){
        const x=a.readUInt16LE(k),y=b.readUInt16LE(k);
        if(x===y)continue;
        assert.ok(x>=0x3c00&&x<0x7bff&&y===x+1);
        changed++;
      }
    }
  }
  assert.ok(frames&&changed);
  changes[id]={frames,changed};
}
const tmp=mkdtempSync(join(tmpdir(),'wl-solar-'));
let all;
try{
  for(const p of ['src','lib','runtime','tests','verify','acceptance/07','wl.mjs','package.json','LICENSE',
      'LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','evidence/architecture'])
    cpSync(join(ROOT,p),join(tmp,p),{recursive:true});
  execFileSync('git',['apply','-'],{cwd:tmp,input:readFileSync(join(dir,'all-channels.patch'))});
  all=run(tmp,'all-channels.json','quality','explicit');
  // Keep the original conversion available for an independent audit of
  // the cost regression. The current lowering must agree on every sample.
  cpSync(join(ROOT,'runtime/cinema.js'),join(tmp,'runtime/cinema.js'));
  execFileSync('git',['apply','-'],{cwd:tmp,input:readFileSync(join(dir,'intrinsic.patch'))});
  const archive=join(dir,'intrinsic');
  for(const suite of ['quality','holdout']){
    run(tmp,'intrinsic/'+suite+'.json',suite,'explicit');
    const rows=p=>JSON.parse(readFileSync(join(p,suite+'.json'))).rows;
    assert.deepEqual(rows(archive),rows(dir));
  }
  const audit=(name,...args)=>execFileSync(process.execPath,[join(tmp,'tests',name+'.mjs'),'--audit',...args],
    {cwd:tmp,encoding:'utf8'}).trim();
  audit('solar-disk-release',join(archive,'release.json'));
  audit('solar-disk-cost',archive);
  const oldRounding=JSON.parse(audit('solar-disk-cost',archive,'--rounding','disk-320'));
  assert.ok(oldRounding.ratio<1);
  assert.ok(oldRounding.explicit.latency.p99>oldRounding.implicit.latency.p99);
  changes.intrinsicThroughputRatio=oldRounding.ratio;
}finally{rmSync(tmp,{recursive:true,force:true});}
const a=old['0/edge'],b=held['0/edge'],c=all['0.53/single'],d=primary['0.53/single'];
assert.ok(a.max>=.001&&b.max<.001&&b.mean<a.mean);
assert.equal(a.worst.angle,11);
assert.equal(a.worst.k,1);
assert.ok(c.codes>all['0.53/single/old'].codes);
assert.ok(d.codes<=primary['0.53/single/old'].codes);
console.log(JSON.stringify({changes,old:a,corrected:b,allChannels:c,originalSingle:all['0.53/single/old'],preserved:d}));
