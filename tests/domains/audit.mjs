// Offline by default. --capture reruns the second edit in a native browser.
// --tokens also checks the per-file diffs and both scripted state trials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {ROOT,overlay} from '../util.mjs';
import {live,domainsRoot,program,check,sequence,reference} from '../orbit-edit/common.mjs';
import {pages} from '../orbit-edit/package.mjs';
import {webPage} from '../../src/web.mjs';

const dir=join(ROOT,'evidence/domains'),read=p=>JSON.parse(readFileSync(join(dir,p+'.json')));
const sha=s=>createHash('sha256').update(s).digest('hex');
const gate=read('gate'),prev=read('../orbit-edit/revised/gate'),cost=read('cost');
assert.deepEqual(gate.keys,sequence);
assert.deepEqual(gate.world.frames,prev.world.frames);
assert.deepEqual(gate.three,prev.three);
assert.equal(sha(webPage(program(domainsRoot))),gate.world.page);
assert.equal(gate.world.frames.length,27);
assert.deepEqual(read('cpu'),read('../orbit-edit/revised/cpu'));
assert.equal(read('cpu').exact,20672);
assert.deepEqual(cost.three,read('../orbit-edit/revised-cost').three);
assert.deepEqual([cost.world.added.tokens,cost.world.final.tokens],[501,2231]);
const offline=read('offline');
for(const name of ['world','three']){
  const p=offline[name];
  assert.equal(p.page,gate[name].page);
  assert.deepEqual(p.paused.slice(1),[.625,1,0,1]);
  assert.deepEqual(p.reset,[p.paused[0],.5,0,0,-1]);
  assert.ok(p.liveAfter&&!p.device.isFallbackAdapter);
  assert.match(p.screenshot,/^[0-9a-f]{64}$/);
}
const first=read('reedit'),second=read('reedit-three');
assert.equal(first.domains.final.sha256,second.worldFinalSha256);
assert.equal(first.updated.steps,second.comparison.steps);
const script=(file,...args)=>execFileSync(process.execPath,['tests/'+file+'.mjs',...args],
  {cwd:ROOT,encoding:'utf8',env:{...process.env,WL_EDIT_EVIDENCE:temp}});
const temp=mkdtempSync(join(tmpdir(),'wl-domains-'));
try{
  if(process.argv.includes('--tokens')){
    script('orbit-edit/common','--domains');
    script('orbit-edit/cost','--domains');
    for(const name of ['cost','cpu'])assert.deepEqual(JSON.parse(readFileSync(join(temp,name+'.json'))),read(name));
    for(const name of ['reedit','reedit-three'])
      assert.deepEqual(JSON.parse(script('domains/'+name)),read(name));
  }
}finally{rmSync(temp,{recursive:true,force:true});}

function apply(file,edits=[]){
  const lines=readFileSync(file,'utf8').split('\n');
  for(const {oldLine,newLine} of edits){
    const i=lines.indexOf(oldLine);
    assert.ok(i>=0&&lines.lastIndexOf(oldLine)===i);
    lines[i]=newLine;
  }
  return lines.join('\n');
}
const wl=join(domainsRoot,'world/main.wl'),source=apply(wl,first.domains.edits);
assert.equal(sha(source),first.domains.final.sha256);
const world=()=>program(domainsRoot,overlay({[wl]:source}));
const capture=process.argv.includes('--capture');
const peer=capture||process.argv.includes('--peer');
let html;
if(peer){
  html=pages(live,{world,source:n=>apply(join(live,'three',n),second.edits[n])});
  assert.equal(sha(pages(live,{world:()=>program(domainsRoot)}).three),gate.three.page);
}
const keys=[...sequence.map(k=>k==='ArrowUp'?'KeyW':k==='ArrowDown'?'KeyS':k),
  ...Array(13).fill('KeyW'),'KeyM','Space',...Array(28).fill('KeyS'),'Space','KeyL','Digit0'];
function steps(){
  let k=.625;
  return key=>{
    if(key==='KeyW')k=Math.min(.875,Math.fround(k+Math.fround(.025)));
    if(key==='KeyS')k=Math.max(.25,Math.fround(k-Math.fround(.025)));
    if(key==='Digit0')k=.625;
    return k;
  };
}
const archive=join(dir,'reedit-gate.json.gz');
const updated=capture?await (await import('../orbit-edit/gate.mjs')).measure(html,{keys,hint:'WS',stiffness:steps}):
  JSON.parse(gunzipSync(readFileSync(archive)));
assert.deepEqual(updated.keys,keys);
assert.equal(updated.world.page,sha(webPage(world())));
if(peer)assert.equal(updated.three.page,sha(html.three));
const ref=reference(steps());
for(const k of ['world','three'])assert.equal(updated[k].frames.length,keys.length);
for(const [i,key] of keys.entries()){
  const a=updated.world.frames[i],b=updated.three.frames[i];
  check(a.state,ref(key));assert.deepEqual(a.state,b.state);
  for(const field of ['hdr','rgba','hdrFormat','canvasFormat','peak','coverage'])assert.equal(a[field],b[field]);
  for(const f of [a,b]){
    assert.match(f.hdr,/^[0-9a-f]{64}$/);assert.match(f.rgba,/^[0-9a-f]{64}$/);
    assert.equal(f.coverage,1280*720);assert.ok(f.peak>1);assert.equal(f.samples,4);
    assert.deepEqual(f.errors,[]);assert.match(f.text,/WS/);assert.doesNotMatch(f.text,/↑↓/);
    assert.ok(f.boxes.length>0);
    for(const [x,y,w,h] of f.boxes)assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=1280&&y+h<=720);
  }
}
if(capture)writeFileSync(archive,gzipSync(JSON.stringify(updated)));
console.log({original:sequence.length,updated:keys.length,exact:read('cpu').exact,peer,tokens:process.argv.includes('--tokens')});
