import {compare,summarize} from '../../../orbit-visibility/pixel-diff.mjs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {variant} from './candidate.mjs';
import {subgroupVariant} from './subgroup.mjs';
import {compile} from '../../../../src/compile.mjs';
import {validate} from '../../../../verify/index.mjs';
import {webPage} from '../../../../src/web.mjs';
import {ROOT} from '../../../util.mjs';
import {digest} from '../../../scatter-beam.mjs';
import {bind,build,sequence,session} from '../../../industry-orbit/build.mjs';
import {checkSetup} from '../../../industry-orbit/verify.mjs';
import {capture} from '../../../orbit-peer/build.mjs';

const f=join(ROOT,'examples/equation-orbit/main.wl');
const c=compile(f,{portable:true,verify:validate}),stock=webPage(c);
assert.ok(c.proof.ok);
const [mode,directory,stage]=process.argv.slice(2);
const {plan,html,wgsl}=stage==='subgroup'?subgroupVariant(c):variant(c,false,stage);
assert.ok(['record','audit','witness'].includes(mode)&&directory);
if(mode==='record')mkdirSync(directory,{recursive:true});
const archived=path=>JSON.parse(existsSync(path)?readFileSync(path):gunzipSync(readFileSync(path+'.gz')));
for(const w of [1920,3840]){
  const file=join(directory,'check-'+w+'.json');
  const {pages,info}=build(w,true),clean=build(w,false);
  assert.equal(clean.pages.world,stock);
  const head=stock.indexOf('<head>')+6;
  const added=pages.world.slice(head,head+pages.world.length-stock.length);
  assert.equal(stock.slice(0,head)+added+stock.slice(head),pages.world);
  const proposed=html.replace('<head>',()=>'<head>'+added);
  const config={w,plan,info,stock:digest(stock),variant:digest(html),wgsl:digest(wgsl),proposed:digest(proposed),sequence};
  if(mode==='record'){
    const report={config,start:new Date().toISOString(),records:[]};
    await session(w,{world:proposed,stock:pages.world},async open=>{
      for(const name of ['stock','world']){
        await open(name,async(p,start)=>{
          const setup=await bind('world',p,w,start);
          checkSetup('world',setup);
          const bytes=await p.ev('orbitBytes()');
          const samples=await p.ev('orbitSamples');
          assert.equal(samples,4);
          const frames=[];
          for(const key of sequence)frames.push(await capture(p,w,key));
          const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
          assert.deepEqual(errors,[]);
          report.records.push({name,setup,bytes,samples,frames,errors});
        });
        console.log(w,name,new Date().toISOString());
      }
    });
    writeFileSync(file,JSON.stringify(report)+'\n',{flag:'wx'});
  }
  const result=archived(file);
  assert.deepEqual(result.config,config);
  const [a,b]=result.records;
  assert.equal(a.samples,4);
  assert.equal(b.samples,4);
  if(stage==='subgroup')assert.ok(b.setup.features.enabled.includes('subgroups'));
  assert.deepEqual(a.errors,[]);
  assert.deepEqual(b.errors,[]);
  assert.equal(b.bytes.liveBytes-a.bytes.liveBytes,plan.size*(plan.stride??16));
  assert.deepEqual(a.setup.device,b.setup.device);
  const old=JSON.parse(readFileSync(join(ROOT,'evidence/industry-current/three/quality-'+w+'.json'))).world;
  assert.equal(a.frames.length,sequence.length);
  assert.deepEqual(a.frames,old.frames);
  assert.equal(b.frames.length,sequence.length);
  let hdr=0,display=0;
  for(const [i,r] of b.frames.entries()){
    const v=a.frames[i];
    assert.deepEqual(v.state,r.state);
    assert.equal(v.coverage,r.coverage);
    hdr+=+(v.hdr!==r.hdr);
    display+=+(v.rgba!==r.rgba);
  }
  console.log({w,frames:sequence.length,hdr,display});
  const original=stage===undefined||stage==='full';
  if(mode!=='record'&&original){
    assert.equal(hdr,sequence.length);
    assert.equal(display,sequence.length);
  }
  const changed=b.frames.findIndex((f,i)=>f.hdr!==a.frames[i].hdr||f.rgba!==a.frames[i].rgba);
  const proof=join(directory,'witness-'+w+'.json');
  if(mode==='witness'&&changed>=0&&!existsSync(proof)){
    await session(w,{stock:pages.world,world:proposed},open=>open('world',async(left,t)=>{
      await bind('world',left,w,t);
      await open('stock',async(right,r)=>{
        await bind('world',right,w,r);
        for(const p of [left,right])await p.ev('globalThis.bus=new BroadcastChannel("proof");orbitPasses();true');
        for(let i=0;i<=changed;i++){
          assert.deepEqual(await capture(left,w,sequence[i]),b.frames[i]);
          assert.deepEqual(await capture(right,w,sequence[i]),a.frames[i]);
        }
        const passes=await left.ev('orbitPasses()');
        assert.deepEqual(passes,await right.ev('orbitPasses()'));
        await right.ev('globalThis.incoming=new Promise(res=>bus.onmessage=e=>res(e.data));true');
        await left.ev('bus.postMessage(orbitPixels);true');
        const pixels=await right.ev('incoming.then(other=>('+compare+')(other,orbitPixels))',30000);
        writeFileSync(proof,JSON.stringify({passes,pixels,stats:summarize(w,pixels)})+'\n',{flag:'wx'});
      });
    }));
  }
  if(mode!=='record'&&(hdr||display)){
    const {passes,pixels,stats}=archived(proof);
    assert.deepEqual(stats,summarize(w,pixels));
    assert.deepEqual(passes,Array.from({length:changed+1},()=>old.passes).flat());
    assert.ok(pixels.length>0);
    if(stage==='subgroup'){
      // Negative control. Changing the arithmetic stage alone failed to
      // recover even a single frame relative to the full compute table.
      const path=join(ROOT,'evidence/optimization-24h/peers/uniforms');
      const record=archived(join(path,'check-'+w+'.json'));
      assert.equal(record.config.stock,config.stock);
      assert.deepEqual(a.frames,record.records[0].frames);
      assert.deepEqual(b.frames,record.records[1].frames);
      assert.deepEqual(pixels,archived(join(path,'witness-'+w+'.json')).pixels);
      assert.equal(hdr,sequence.length);
      assert.equal(display,sequence.length);
    }
    console.log(stats);
  }
  if((hdr||display)&&mode==='record')process.exitCode=1;
}
