import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkEnvelope,digest,envelopes,loadEnvelope,read} from './architecture-packaging.mjs';

const {records}=read('compiled'),prior=read('prior');
const key='ed83cb1';
const priorRecords=structuredClone(records);
for(const [file,variants] of Object.entries(prior.delta))
  for(const [kind,delta] of Object.entries(variants))Object.assign(priorRecords[file][kind],delta);

test('immutable offline envelopes independently check the same 54 program pairs',()=>{
  const expected=digest(JSON.stringify(priorRecords));
  const recordHashes=new Set();
  for(const tag of Object.keys(envelopes)){
    const envelope=loadEnvelope(tag,priorRecords);
    assert.equal(envelope.priorHash,expected);
    assert.equal(Object.keys(envelope.pages).length,54);
    assert.equal(Object.values(envelope.pages).flatMap(Object.values).length,108);
    recordHashes.add(envelope.records);
  }
  assert.ok(recordHashes.size>=2);
  assert.equal(digest(JSON.stringify(priorRecords)),expected);
  assert.throws(()=>loadEnvelope('future',priorRecords),/unknown frozen/);
});

test('reject even whitespace drift and a live content change',()=>{
  const {path,sha}=envelopes[key];
  const data=readFileSync(new URL('../'+path,import.meta.url));
  assert.throws(()=>checkEnvelope(Buffer.concat([data,Buffer.from('\n')]),sha,priorRecords),/immutable packaging/);
  const altered=structuredClone(priorRecords);
  Object.values(altered)[0].debug.wasm='0'.repeat(64);
  assert.throws(()=>checkEnvelope(data,sha,altered),{name:'AssertionError'});
});

test('even a newly hashed envelope must be complete and contain only byte counts and page hashes',()=>{
  for(const mutate of [
    (pack,file)=>{delete pack.pages[file];},
    (pack,file)=>{delete pack.pages[file].release;},
    (pack,file)=>{pack.pages[file].debug.wasm='0'.repeat(64);},
    (pack,file)=>{pack.pages[file].debug.bytes++;},
    (pack,file)=>{pack.pages[file].debug.bytes=-1;},
    (pack,file)=>{pack.pages[file].debug.page='INVALID';},
    pack=>{pack.records='0'.repeat(64);},
    pack=>{pack.priorHash='0'.repeat(64);}
  ]){
    const pack=loadEnvelope(key,priorRecords);
    mutate(pack,Object.keys(pack.pages)[0]);
    const data=Buffer.from(JSON.stringify(pack));
    assert.throws(()=>checkEnvelope(data,digest(data),priorRecords),{name:'AssertionError'});
  }
});
