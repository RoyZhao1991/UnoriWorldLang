// Compare builds using the historical math and optics contracts. The
// original archive remains immutable. Use --origin <checkout> to run its
// own compiler. The default runs today's compiler against the prior one.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {read,digest,toolchain} from './architecture-build.mjs';

const [mode='--current',directory]=process.argv.slice(2);
assert.ok(['--current','--record-packaging'].includes(mode)?!directory:['--origin','--prior'].includes(mode)&&directory);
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
// The reference interface is keyed by a module-local Symbol. Load the
// reference adapter and compiler from the same checkout.
const open=mode==='--prior'?
  (await import(pathToFileURL(resolve(directory,'tests/architecture-build.mjs')))).toolchain:toolchain;
const {build}=await open(directory,{historical:mode!=='--origin'});
const packaging=mode==='--current'?read('packaging'):null;
if(packaging)assert.equal(packaging.priorHash,prior.priorHash);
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
else console.log({mode,programs:54,pages:108,records:hash(rebuilt)});
