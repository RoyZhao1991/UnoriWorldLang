import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {balanceGraph,compileBackground} from '../toolkits/host/component.mjs';

test('M5 isolated local compilation, late result, invalid ABI, asset, contract, rollback and repeated switches',async t=>{
 const dir=mkdtempSync(resolve(tmpdir(),'wl-swap-')),path=resolve(dir,'live.html');
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const html=webPage(compile(resolve(ROOT,'examples/live/main.wl'),{release:true,portable:true}));
 assert.ok(!html.includes('function createChart'));writeFileSync(path,html);
 const b=await launch({developer:false});t.after(()=>b.close());
 const p=await b.page(pathToFileURL(path).href);await p.ready();
 const state=()=>p.ev('wl.io.state()'),status=()=>p.ev('wl.io.extension()');
 const token=async overrides=>{
   const {branch,generation,revision}=await state();
   return {id:crypto.randomUUID(),source:'user',branch,generation,revision,expires:Date.now()+15000,...overrides};
 };
 const send=async(action,key,args)=>p.ev('wl.io.command('+JSON.stringify(await token({action,key,...args}))+')');
 const extend=m=>p.ev('wl.io.extend('+JSON.stringify(m)+')');
 await send('jump','finance');await send('save','origin');await send('set',null,{changes:{rise:'20'},units:{rise:'%'}});
 const tree=balanceGraph([{label:'收入',path:'totals.revenue'},{label:'成本',path:'totals.cost',parent:0},{label:'利润',path:'totals.profit',parent:0}]);
 const {source,...params}=tree;
 const before=await state();
 const result=await compileBackground(source);
 assert.ok(result.certificates>0);
 const good={...params,module:result.module};
 const after=await state();
 assert.ok(after.step>before.step,'main scene kept running during host compilation');
 const swap=async changes=>extend(await token({...good,...changes}));
 await assert.rejects(compileBackground(source+'?'));
 const abort=new AbortController(),proc=compileBackground(source,{signal:abort.signal});abort.abort();await assert.rejects(proc,/Cancelled/);
 assert.equal((await swap({source:'ai'})).status,'rejected');
 await send('grant','extend');
 const late=await token(good);
 await p.ev('window.pre=document.querySelector("[data-id=profit]");true');
 const installed=await swap({source:'ai'});assert.equal(installed.status,'applied',JSON.stringify(installed));
 t.diagnostic(JSON.stringify([installed,await status(),p.errors().slice(-1)]));
 assert.equal((await status()).output.count,3);
 assert.equal(await p.ev('document.querySelector(".extension").textContent.includes("300 万元")'),true);
 assert.equal((await extend(late)).status,'rejected');
 for(const bad of [{module:'AAAA'},{bindings:{...good.bindings,a1:{path:'totals.profit',type:'i32'}}},
   {tests:{count:8}},{resources:['missing.png']},{bindings:{...good.bindings,a1:{path:'totals.unknown',type:'f32'}}}]){
   const reply=await swap(bad);assert.equal(reply.status,'rejected',JSON.stringify(reply));assert.equal((await status()).workers,1);
   assert.equal((await status()).active,tree.name);
 }
 const job=await token(good),cancel=await token({action:'cancel',key:job.id});
 const cancelled=await p.ev('(async()=>{const promise=wl.io.extend('+JSON.stringify(job)+');wl.io.command('+JSON.stringify(cancel)+');return await promise})()');
 assert.equal(cancelled.status,'rejected');assert.equal((await status()).workers,1);
 const counts=[];
 for(let i=0;i<10;i++){
   const swapResult=await swap({name:'model-'+i});assert.equal(swapResult.status,'applied');
   counts.push((await status()).workers);
 }
 assert.deepEqual([...new Set(counts)],[2]);
 await send('set',null,{changes:{rise:'10'},units:{rise:'%'}});
 await p.ev('new Promise(r=>setTimeout(r,180))');
 assert.equal(await p.ev('document.querySelector(".extension").textContent.includes("400 万元")'),true);
 await send('rollback');assert.equal((await status()).active,'model-8');
 await send('rollback');assert.equal((await status()).workers,0);
 assert.equal(await p.ev('window.pre===document.querySelector("[data-id=profit]")'),true);
 assert.equal((await state()).values.zoom,before.values.zoom);
 await send('restore','origin');assert.equal((await state()).totals.profit,'500');
 assert.equal((await status()).workers,0);
 t.diagnostic(JSON.stringify({compileTicks:after.step-before.step,certificates:result.certificates,counts,restored:await status()}));
 assert.deepEqual(p.errors(),[]);
});
