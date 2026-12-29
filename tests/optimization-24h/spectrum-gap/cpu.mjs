import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {instantiate} from './ref/wl.mjs';
import {compile} from './ref/src/compile.mjs';
import {WordSpan} from './ref/runtime/vector.js';
import {webPage as baseline} from './ref/src/web.mjs';
import {webPage} from './test/src/web.mjs';
import {validate} from './ref/verify/index.mjs';
import {ROOT} from './ref/tests/util.mjs';
import {sequence} from './ref/tests/industry-orbit/build.mjs';
import {opaqueCinema} from './ref/runtime/cinema.js';
const modes=['examples/equation-orbit','examples/orbital','tests/mesh-relief','tests/orbit-edit/revised/world'];
for(const mode of modes)for(const moving of [false,true]){
 const path=join(ROOT,mode,'main.wl');
 const text=readFileSync(path,'utf8');
 const source=moving?text.replace(/camera\{eye:vec3\(0.0,0.0,/, 'camera{eye:vec3(sin(phase)*0.1,0.0,'):text;
 if(moving&&source===text) continue;
 const c=compile(path,{portable:true,verify:validate,readFile:p=>p===path?source:readFileSync(p,'utf8')});
 assert.deepEqual(c.diags.json(),[]);
 const before=baseline(c),after=webPage(c);
 assert.notEqual(before,after);assert.ok(after.includes('screen.frameData=F'));
 const module=after.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 execFileSync(process.execPath,['--input-type=module','--check'],{input:module});
 const {layout:L}=c.meta;
 const p=instantiate(c);p.init();
 const span=new WordSpan(),at=L.frame.addr>>2,n=L.frame.words;
 let dirty=0,partial=0,read=0,full=0,changes=0,visits=0;
 let prior;
 for(const [i,key]of ['',...sequence].entries()){
   if(key&&Object.hasOwn(c.meta.keys,key)){p.key(key,1);p.key(key,0);}
   if(i)p.tick();
   p.view(0,1920,1080);p.drain();
   const F=p.f32.subarray(at,at+n);
   F[19]=c.meta.clock||F[47]>0?i/60:0;
   const cur=p.i32.slice(at,at+n);
   if(prior){
     let first=0,last=n;
     while(first<n&&prior[first]===cur[first]) first++;
     if(first===n)read+=n;
     else{
       while(last>first&&prior[last-1]===cur[last-1]) last--;
       read+=first+1+(last>first?Math.min(n-last+1,n-first):0);
       changes+=cur.filter((x,j)=>prior[j]!==x).length;
     }
   }
   const changed=span.update(p.i32,at,n);
   if(i){dirty+=+changed;partial+=span.length*4;full+=4*n;visits++;}
   prior=cur;
 }
 console.log(JSON.stringify({mode,moving,visits,n,clock:!!c.meta.clock,opaque:opaqueCinema(c.meta),empty:!!c.meta.emptyDepth,dirty,changes,compared:read,rawChangedBytes:partial,originalFullBytes:full,stagedBytes:dirty*n*4,jsDelta:after.length-before.length}));
}
