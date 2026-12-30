// Compare builds using the historical math and optics contracts. The
// original archive remains immutable. Use --origin <checkout> to run its
// own compiler. The default checks the live compiler and its latest verified packaging.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {read,digest,envelopes,currentEnvelope,loadEnvelope,replayEnvelope} from './architecture-packaging.mjs';

const [mode='--current',directory]=process.argv.slice(2);
assert.ok(process.argv.length<=4);
assert.ok(['--current','--record-packaging','--verify-packaging'].includes(mode)?
  directory===undefined:['--origin','--prior','--frozen'].includes(mode)&&directory);
const {base,records}=read('compiled'),prior=read('prior');
const hash=x=>digest(JSON.stringify(x));
assert.equal(base,prior.base);
assert.equal(Object.keys(records).length,54);
assert.equal(hash(records),prior.originHash);
assert.equal(Object.keys(prior.delta).length,8);
const targets=structuredClone(records);
if(mode!=='--origin'){
  for(const [file,pair] of Object.entries(prior.delta)){
    for(const [variant,changes] of Object.entries(pair)){
      const original=targets[file][variant];
      for(const [field,value] of Object.entries(changes)){
        assert.ok(['wasm','page','bytes'].includes(field));
        assert.notEqual(original[field],value);
        original[field]=value;
      }
    }
  }
  assert.equal(hash(targets),prior.priorHash);
}
if(mode==='--verify-packaging'){
  for(const key of Object.keys(envelopes)){
    const pack=loadEnvelope(key,targets);
    console.log({mode,key,manifestOnly:true,records:pack.records,pages:108});
  }
}else if(mode==='--frozen'){
  await replayEnvelope(directory,targets,verify);
}else{
  // The adapter and compiler must share the module-local interface Symbol.
  const open=mode==='--prior'?
    (await import(pathToFileURL(resolve(directory,'tests/architecture-build.mjs')))).toolchain:
    (await import('./architecture-build.mjs')).toolchain;
  if(mode==='--current'){
    // alpha.2 also changed generated Wasm and WGSL. Compare against the
    // independent development checkout while keeping both historical
    // envelopes and every original source identity under verification.
    loadEnvelope(currentEnvelope,targets);
    const data=readFileSync(new URL('./fixtures/architecture-a7e98f4.json',import.meta.url));
    assert.equal(digest(data),'02350cd405a2ac48c7cb29b812b409681c3f8d15429b065a97093b55ed4dc830');
    const snapshot=JSON.parse(data);
    assert.deepEqual(Object.keys(snapshot),Object.keys(targets));
    for(const [file,pair] of Object.entries(snapshot)){
      assert.deepEqual(Object.keys(pair),['debug','release']);
      for(const variant of ['debug','release'])
        assert.equal(pair[variant].source,targets[file][variant].source,file);
      targets[file]=pair;
    }
  }
  const {build}=await open(directory,{historical:mode!=='--origin'});
  verify(build);
}

function verify(build,packaging){
  const rebuilt={},pages={};
  for(const [file,pair] of Object.entries(targets)){
    rebuilt[file]={};
    for(const variant of ['debug','release']){
      const {info}=build(file,variant==='release');
      // A new presentation runtime may change the offline page envelope.
      // Never accept any other difference through this recording path.
      if(mode==='--record-packaging'||packaging){
        const {page,bytes}=info;
        const expected=packaging?packaging.pages[file][variant]:{page,bytes};
        assert.deepEqual(Object.keys(expected).sort(),['bytes','page']);
        Object.assign(pair[variant],expected);
        (pages[file]??={})[variant]={page,bytes};
      }
      assert.deepEqual(info,pair[variant],file+' '+variant);
      rebuilt[file][variant]=info;
    }
  }
  assert.equal(hash(rebuilt),hash(targets));
  if(packaging)assert.equal(hash(rebuilt),packaging.records);
  if(mode==='--record-packaging')
    console.log(JSON.stringify({priorHash:prior.priorHash,records:hash(rebuilt),pages},null,2));
  else console.log({mode,...(mode==='--frozen'?{revision:envelopes[directory].revision}:{}),
    programs:54,pages:108,records:hash(rebuilt)});
}
