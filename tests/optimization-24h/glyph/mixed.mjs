// Integration proof. Do not conflate these GPU readbacks with latency.
import {root,hash,save,page,launch,environment,observe} from './tools.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const load=file=>import(pathToFileURL(join(root,file)));
const {compile}=await load('base/src/compile.mjs');
const work=join(root,'base/examples/form-order');
const labels=process.argv.includes('--covered')?'形序温热流度':'形序光热流合';
const src=readFileSync(new URL('./mixed.wl',import.meta.url),'utf8'),file=join(work,'mixed.wl');
const text=src.replace('"光"','"'+labels[2]+'"').replace('"合"','"'+labels[5]+'"');
const charset=readFileSync(join(work,'fonts/repertoire.txt'),'utf8');
const missing=[...labels].filter(c=>!charset.includes(c));
assert.deepEqual(missing,process.argv.includes('--covered')?[]:['光','合']);
writeFileSync(file,text);
const settings={portable:true,assetNotices:[readFileSync(join(work,'fonts/OFL.txt'),'utf8')]};
const mixed=compile(file,settings),single=compile(join(work,'main.wl'),settings);
const actions=['stay','second','KeyD','settle','KeyD','KeyD','KeyA','save','first','KeyD',
  'settle','KeyD','settle','KeyA','settle','restore','first','KeyA','KeyA','settle','KeyA','second','settle'];
const report={source:hash(text),fonts:['B','C'].map(n=>hash(readFileSync(join(work,'fonts/UnoriSans02-'+n+'.woff2')))),
  meta:[],actions,labels,missing,runs:[]};
const urls={};
for(const [scene,c] of [['mixed',mixed],['single',single]]){
  assert.deepEqual(c.diags.json(),[],JSON.stringify(c.diags.json()).slice(0,800));
  for(const id of ['base','control','next']){
    const {webPage}=await load(id+'/src/web.mjs'),html=webPage(c);
    const plan=html.match(/const inkFaceIndices=([^;]*);/)?.[1];
    const routes=plan&&JSON.parse(plan);
    const kernel=html.match(/const inkProgram="([^"]+)";/)?.[1];
    if(id!=='base'&&scene==='mixed'){
      assert.deepEqual(routes,[[0,1],null]);
      assert.ok(kernel&&WebAssembly.validate(Buffer.from(kernel,'base64')));
    }else{
      assert.equal(routes,undefined);
      assert.equal(kernel,undefined);
    }
    assert.equal(html.includes('function checkedMap('),id==='next');
    report.meta.push({scene,id,wasm:hash(c.wasm),html:hash(html),routes,
      kernel:kernel?hash(Buffer.from(kernel,'base64')):null});
    if(scene==='mixed'){
      const dest=join(root,id+'-mixed.html');
      writeFileSync(dest,html);
      urls[id]=pathToFileURL(dest).href+'?manual=1&quality=native';
    }
  }
}
assert.equal(report.meta[1].kernel,report.meta[2].kernel);
if(process.argv.includes('--build')){
  console.log(JSON.stringify(report));
  process.exit(0);
}

async function* run(actions,labels){
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  while(!window.wl?.ready)await raf();
  await document.fonts.ready;
  await Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished));
  const {renderer:r,prog}=wl;
  const sha=async(addr,n)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new Uint8Array(prog.mem.buffer,addr,16*n))),b=>b.toString(16).padStart(2,'0')).join('');
  const sample=async b=>{
    const {name,count,field,addresses:a}=b,slot=wl.io.imprint(name);
    if(slot.status!==1||slot.points!==12288||slot.field!==768)throw Error('unavailable '+name);
    const el=document.querySelector('[data-id=reading] [data-run='+b.run+']');
    const css=getComputedStyle(el),face=css.fontWeight;
    if(css.fontFamily!=='"Unori Sans 02"'||el.textContent!==slot.text)throw Error('wrong content '+name);
    const [points,profile,grid]=await Promise.all([sha(a.points,count),sha(a.profile,count),sha(a.field,field*field)]);
    return {name,text:slot.text,face,progress:slot.progress,box:slot.box,transitions:slot.transitions,points,profile,grid};
  };
  const rows=[],stats=[];
  let chapter='first',option=0,saved;
  for(const [i,action] of actions.entries()){
    await raf();
    if(action==='KeyD'||action==='KeyA'){
      const k=prog.meta.keys[action];
      wl.push('key',k,1);wl.push('key',k,0);
      option=(option+(action==='KeyA'?5:1))%6;
    }else if(action!=='stay'&&action!=='settle'){
      const {generation,branch,revision}=wl.io.state(),jump=action==='first'||action==='second';
      const req={generation,branch,revision,id:'step-'+i,source:'user',expires:Date.now()+30000,
        action:jump?'jump':action,key:jump?action:'saved'};
      const response=wl.io.command(req);
      if(response.status!=='applied')throw Error(response.reason);
      if(jump)chapter=action;
      if(action==='save')saved={chapter,option};
      if(action==='restore')({chapter,option}=saved);
    }
    r.redraw();
    if(wl.step(action==='settle'?30:1)||!wl.frame(0))throw Error('step '+i);
    const {outputs:o,chapter:actual}=wl.io.state();
    if(option!==o.option||chapter!==actual||o.degree!==24+o.option)throw Error('state '+i+' '+JSON.stringify(o));
    const [letters,numbers]=await Promise.all(prog.meta.imprints.map(sample));
    if(letters.text!==labels[option]||letters.face!==(chapter==='first'?'500':'550')||
      numbers.face!=='550'||numbers.text!==String(o.degree))throw Error('binding '+i);
    if(action==='settle'&&(letters.progress!==1||numbers.progress!==1))throw Error('progress '+i);
    const {width,height}=document.querySelector('canvas');
    const pixels=await readOrbit(r.device,width,height);
    if(!pixels.coverage||orbitSamples!==4||wl.lost||wl.trap||r.errors.length)throw Error('frame '+i);
    rows.push({i,action,chapter,option,degree:o.degree,state:wl.hash(),letters,numbers,
      draw:wl.stats(),width,height,samples:orbitSamples,...pixels});
    stats.push(prog.meta.imprints.map(b=>{const a=wl.io.imprint(b.name);return [a.prefetched,a.cacheHits];}));
    yield i;
  }
  return {rows,stats};
}
for(const width of [1920,3840]){
  for(const id of width===1920?['base','control','next','blocked']:['blocked','next','control','base']){
    const b=await launch({width,height:width*9/16,developer:false});
    try{
      const hook=(id==='blocked'?'window.Worker=undefined;':'')+'('+observe+')();'+
        'window.__proof=('+run+')('+JSON.stringify(actions)+','+JSON.stringify(labels)+');';
      const p=await page(b,urls[id==='blocked'?'next':id],hook);
      await p.cdp('DOM.enable');
      await p.cdp('CSS.enable');
      const doc=(await p.cdp('DOM.getDocument')).root.nodeId;
      const fonts=async run=>{
        const selector='[data-id=reading] [data-run='+run+']';
        const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:doc,selector});
        assert.ok(nodeId);
        return (await p.cdp('CSS.getPlatformFontsForNode',{nodeId})).fonts;
      };
      const types=[];
      for(const i of actions.keys()){
        const step=await p.ev('__proof.next()');
        assert.deepEqual(step,{value:i,done:false});
        types.push({i,letters:await fonts('caption'),numbers:await fonts('value')});
      }
      const finished=await p.ev('__proof.next()');
      assert.equal(finished.done,true);
      const data={...finished.value,types};
      const info=await environment(p,width);
      assert.deepEqual(p.errors(),[]);
      const ref=report.runs.find(r=>r.width===width);
      if(ref)assert.deepEqual(data.rows,ref.rows);
      report.runs.push({width,id,info,...data});
      console.log(width,id,data.rows.length,data.stats.at(-1));
    }finally{await b.close();}
  }
}
save(process.argv[2],report);
