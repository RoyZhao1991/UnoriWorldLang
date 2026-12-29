import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {fingerprint} from '../glyph/integrated-source.mjs';
import {execFileSync} from 'node:child_process';

const root=resolve(process.env.WL_GLYPH_DIR);
const uri=p=>pathToFileURL(join(root,p));
const manifest=JSON.parse(readFileSync(join(root,'integrated.json')));
assert.equal(fingerprint(join(root,'base')),manifest.base);
assert.equal(fingerprint(join(root,'control')),manifest.next);
const patch=readFileSync(new URL('prime.patch',import.meta.url));
execFileSync('git',['apply','-R','--check','-'],{cwd:join(root,'next'),input:patch});
console.log('Trial tree',fingerprint(join(root,'next')));
const {inkLookahead}=await import(uri('next/runtime/ink-warm.js'));
const {webPage}=await import(uri('next/src/web.mjs'));
const {compile}=await import(uri('base/src/compile.mjs'));

{
  const abort=new AbortController();
  let idle,worker,posts=0,stops=0;
  const host={Blob,URL,Worker:class{
    constructor(){worker=this;}
    postMessage(){posts++;}
    terminate(){stops++;}
  },requestIdleCallback(f){idle=f;return 1;},cancelIdleCallback(){idle=null;}};
  const look=inkLookahead(abort.signal,host);
  const job=()=>look.run({mask:new Uint8ClampedArray(4)},()=>{},()=>{},()=>{},()=>{});
  const fail=()=>assert.fail('Should not dispatch a second job');
  look.prime(job,'208','207',true);
  assert.equal(posts,0);
  look.prime(job,'形',undefined,true);
  assert.equal(posts,1);
  look.prime(job);
  assert.equal(posts,1);
  look.schedule('2','1',fail);
  assert.equal(idle,undefined);
  worker.onmessage({data:{key:'first'}});
  assert.equal(look.take('other'),undefined);
  assert.equal(look.take('first').key,'first');
  look.schedule('2','1',job);
  look.prime(job);
  assert.equal(posts,1);
  idle({timeRemaining:()=>10});
  assert.equal(posts,2);
  abort.abort();
  assert.equal(stops,1);
  look.prime(job);
  assert.equal(posts,2);
  assert.equal(inkLookahead(abort.signal,host),undefined);
  const blocked=inkLookahead(undefined,host);
  blocked.prime(()=>{throw Error('no canvas');});
  blocked.prime(()=>{posts++;});assert.equal(posts,2);
}
const dir=join(root,'base/examples/form-order'),file=join(dir,'faces.wl');
const source=readFileSync(new URL('../glyph/scene.wl',import.meta.url),'utf8');
for(const release of [true,false])for(const active of [true,false]){
  const program=active?source:source.replace('weight:550}]}','weight:500}]}');
  assert.equal(program===source,active);
  const c=compile(file,{portable:true,release,readFile:p=>p===file?program:readFileSync(p,'utf8'),
    assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
  assert.deepEqual(c.diags.json(),[]);
  const html=webPage(c);
  assert.equal(html.includes('warm.prime('),active);
  assert.ok(!html.includes('inkprime:'));
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script);
  if(active){
    const peer=structuredClone(c.meta);
    peer.imprints.push({...peer.imprints[0],name:'extra',owner:'secondSource'});
    assert.ok(!webPage({...c,meta:peer}).includes('warm.prime('));
  }
}
console.log('Checked the one-producer condition, lexical scopes, lifecycle and disabled fallback');
