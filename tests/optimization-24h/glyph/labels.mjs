import {root,launch,page,hash,save} from './tools.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {compile}=await import(pathToFileURL(join(root,'base/src/compile.mjs')));
const body=readFileSync(new URL('./labels.wl',import.meta.url),'utf8');
const dir=join(root,'base/examples/form-order');
const file=join(dir,'labels.wl');
writeFileSync(file,body);
const c=compile(file,{portable:true,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
assert.deepEqual(c.diags.json(),[]);
const summary={utc:new Date().toISOString(),source:hash(body),wasm:hash(c.wasm),runs:[]};
const labels=['形','序','−12.50 °C','玻璃','HEAT 03','形态与秩序'];
const actions=[[null,1],['KeyD',1],[null,20],['KeyA',1],[null,20],['KeyD',1],['KeyA',4],['KeyD',2],[null,20],
  ['KeyD',1],[null,20],['KeyA',1],[null,20],['KeyD',1],['KeyD',20],['KeyD',20],['KeyD',20],['KeyA',20],['KeyD',20],['KeyA',1],[null,20]];
async function capture(key,n){
  if(key){
    const id=wl.prog.meta.keys[key];
    if(id==null)throw Error('missing key');
    wl.push('key',id,1);wl.push('key',id,0);
  }
  wl.step(n);wl.frame(0);
  const ink=wl.io.imprint('trace'),state=wl.io.state();
  if(wl.trap||ink.status!==1||wl.io.diagnose().length||
    document.querySelector('[data-id=reading] [data-run=caption]').textContent!==ink.text)
    throw Error('label '+JSON.stringify({ink,issues:wl.io.diagnose(),trap:wl.trap}));
  const {addresses,count,field}=wl.prog.meta.imprints[0];
  const sha=async (name,n)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new Uint8Array(wl.prog.mem.buffer,addresses[name],16*n))),b=>b.toString(16).padStart(2,'0')).join('');
  const [points,profile,grid]=await Promise.all([sha('points',count),sha('profile',count),sha('field',field*field)]);
  return {hits:ink.prefetched,row:{text:ink.text,ordinal:state.outputs.option,points,profile,grid,
    clusters:ink.clusters,box:ink.box,progress:ink.progress,transitions:ink.transitions,state:wl.hash()}};
}
const b=await launch({width:1920,height:1080,developer:false});
try{
  for(const mode of ['base','next','blocked']){
    const id=mode==='blocked'?'next':mode;
    const {webPage}=await import(pathToFileURL(join(root,id,'src/web.mjs')));
    const html=webPage(c),dest=join(root,id+'-labels.html');
    writeFileSync(dest,html);
    const p=await page(b,pathToFileURL(dest).href+'?manual=1&quality=native',mode==='blocked'?'window.Worker=undefined;':'');
    try{
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      const rows=[],hits=[];
      let index=0;
      for(const [key,n] of actions){
        if(key)index=(index+(key==='KeyD'?1:-1)+labels.length)%labels.length;
        if(key)await b.wait(100);
        const result=await p.ev('('+capture+')('+JSON.stringify(key)+','+n+')');
        assert.equal(result.row.text,labels[index]);
        assert.equal(result.row.ordinal,index);
        rows.push(result.row);hits.push(result.hits);
      }
      assert.deepEqual(p.errors(),[]);
      assert.equal(hits.at(-1)>0,mode==='next');
      if(mode!=='base')assert.deepEqual(rows,summary.runs[0].rows);
      summary.runs.push({mode,html:hash(html),rows,hits});
      console.log(mode,rows.length,hits.at(-1));
    }finally{await p.close();}
  }
}finally{await b.close();}
save(process.argv[2],summary);
