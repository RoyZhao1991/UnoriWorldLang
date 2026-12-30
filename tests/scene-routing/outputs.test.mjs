// Check entry-local notices, diagnostics and proof namespaces independently
// of the scene loader. These are real Wasm files with embedded child bytes.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {compile,checkOnly} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {sceneNotices,requireVerification} from '../../src/scene-link.mjs';
import {validate,siteReport} from '../../verify/index.mjs';
const file=name=>fileURLToPath(new URL(name,import.meta.url));
const root=file('root.wl'),guest=file('entries/capacity.wl'),cli=file('../../wl.mjs');
const read=p=>readFileSync(p,'utf8');
const note='Example asset\n\nTwo paragraphs <author> & project';
const host=new Set(['root']);
assert.equal(sceneNotices(['child'],['duplicate','child',note],'terms',host),'child\n\nduplicate\n\n'+note+'\n\nterms');
assert.deepEqual([...host],['root','child','duplicate',note,'terms']);
const standalone=read(root).replace(',scenes:{select:"route",files:["entries/capacity.wl"]}','');
const variant=read(guest).replace('input drive:', 'input divisor:i32=3\ninput drive:').replace('let a=f32(k)','let notRead=42\n    let a=f32(k/divisor)');
const readFile=p=>p===guest?variant:read(p);
const warning=d=>d.json().filter(x=>x.code==='W0300');
const childWarning=warning(checkOnly(guest,{readFile}));
assert.equal(childWarning.length,1);
assert.match(childWarning[0].file,/capacity\.wl$/);
const member=(bytes,name)=>new Uint8Array(WebAssembly.Module.customSections(new WebAssembly.Module(bytes),name)[0]);
const section=(bytes,name)=>new TextDecoder().decode(member(bytes,'world.'+name));
function body(wasm){
  // Drop non-executable custom sections, including names and linked modules.
  const code=[wasm.subarray(0,8)];
  for(let pos=8;pos<wasm.length;){
    const start=pos,section=wasm[pos++];
    let size=0,bits=0,c;
    do{c=wasm[pos++];size+=(c&127)*2**bits;bits+=7;}while(c&128);
    pos+=size;
    if(section!==0)code.push(wasm.subarray(start,pos));
  }
  return Buffer.concat(code);
}
function trace(bytes,meta){
  const x=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  x.init();
  const [begin,end]=meta.stateRange,states=[];
  for(const key of [null,'Space','Digit1','Digit0','KeyR']){
    if(key&&meta.keys[key]!==undefined)x.key(meta.keys[key],1);
    x.tick();x.view(0,320,180);
    states.push(new Uint8Array(x.memory.buffer).slice(begin,end));
  }
  return states;
}
const report=[];
for(const portable of [false,true]){
  const options={portable,release:true,readFile,verify:validate,assetNotices:[note,note]};
  const c=compile(root,options),child=compile(guest,options);
  const single=compile(root,{...options,readFile:p=>p===root?standalone:read(p)});
  assert.ok(c.proof.ok);
  assert.deepEqual(warning(c.diags),childWarning);
  assert.deepEqual(warning(checkOnly(root,{readFile})),childWarning);
  assert.ok(c.report.source.some(p=>p.endsWith('capacity.wl')));
  assert.equal(c.notices.split(note).length,2);
  if(portable){
    const html=webPage(c);
    const text=html.match(/<template id="world-notices"><pre>([\s\S]*?)<\/pre>/)[1];
    assert.equal(text.replaceAll('&lt;','<').replaceAll('&amp;','&'),c.notices);
  }else assert.equal(section(c.wasm,'notices'),c.notices);
  const rows=JSON.parse(section(c.wasm,'meta')).scenes.rows;
  assert.equal(rows.length,2);assert.ok(rows.every(row=>!Object.hasOwn(row,'file')));
  const inner=member(c.wasm,'world.scene.1');
  assert.deepEqual(inner,new Uint8Array(child.wasm));
  assert.deepEqual(body(c.wasm),body(single.wasm));
  assert.deepEqual(trace(c.wasm,c.meta),trace(single.wasm,single.meta));
  assert.deepEqual(trace(inner,child.meta),trace(child.wasm,child.meta));
  assert.notEqual(c.obligations.length,child.obligations.length);
  assert.deepEqual(siteReport(c),siteReport(single));
  assert.deepEqual(siteReport(c.proof.entries[0]),siteReport(child));
  assert.equal(c.proof.stats.functions,single.proof.stats.functions+child.proof.stats.functions);
  let calls=0;
  // Inject a deterministic verifier refusal with a child-only check site.
  // The real validation and fallback compiler still run on both programs.
  const blocked=compile(root,{...options,verify(a,b){
    const verdict=validate(a,b);
    if(++calls!==2)return verdict;
    const site=a.sites.length;
    return {...verdict,ok:false,errors:[{message:'refused probe',site,witness:'probe'}],refusedSites:[]};
  }});
  assert.equal(calls,2);assert.equal(blocked.proof.ok,false);
  const [failure]=blocked.proof.errors;
  assert.equal(failure.scene,1);assert.equal(failure.localSite,child.obligations.length);
  assert.equal(failure.witness,'probe');assert.match(failure.message,/capacity\.wl/);
  assert.deepEqual(siteReport(blocked),siteReport(single));
  assert.deepEqual(member(blocked.wasm,'world.scene.1'),new Uint8Array(compile(guest,{...options,opt:false}).wasm));
  assert.throws(()=>requireVerification(blocked.proof,portable?'web page':'module'),/capacity\.wl[\s\S]*witness: probe/);
  report.push({portable,sites:[single.obligations.length,child.obligations.length],refusal:failure.localSite,body:body(c.wasm).length});
}
// -O0 produces no optimized proof. The actual CLI must leave prior files
// untouched even on that path, before signing or publishing either target.
const dir=mkdtempSync(join(tmpdir(),'scene-outputs-'));
try{
  for(const [command,ext] of [['web','html'],['build','wasm']]){
    const output=join(dir,'existing.'+ext);
    writeFileSync(output,'keep');
    const result=spawnSync(process.execPath,[cli,command,root,'--release','--verify','-O0','-o',output],{encoding:'utf8'});
    assert.equal(result.status,1);assert.match(result.stderr,/Verification failed/);assert.equal(read(output),'keep');
    const ok=spawnSync(process.execPath,[cli,command,root,'--release','--verify','-o',output],{encoding:'utf8'});
    assert.equal(ok.status,0,ok.stderr);
    if(command==='web')assert.ok(read(output).includes('id="program"'));
    else assert.ok(WebAssembly.validate(readFileSync(output)));
  }
  const status=spawnSync(process.execPath,[cli,'verify',root,'--json'],{encoding:'utf8'});
  assert.equal(status.status,0,status.stderr);
  const summary=JSON.parse(status.stdout);
  assert.ok(summary.ok);assert.equal(summary.entries.length,1);
  assert.equal(summary.entries[0].file,'entries/capacity.wl');
  assert.equal(summary.keptCount,summary.kept.length+summary.entries[0].kept.length);
}finally{rmSync(dir,{recursive:true,force:true});}
console.log(JSON.stringify(report));
