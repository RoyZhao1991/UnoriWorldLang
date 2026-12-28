import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stage,archive} from './stage.mjs';
import {png} from '../../src/image.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const data=JSON.parse(readFileSync(join(archive,'frames.json')));
const {width,height}=data.header;
async function held(){
  if(wl.step||wl.pixels||!document.querySelector('#trap').hidden||navigator.onLine)
    throw Error('expected offline release');
  const c=wl.world.cinema,count=c.stats.frames;
  let capture;
  if(c.save().patch.taa!==0)throw Error('temporal filter');
  c.set({taa:.5});
  try{capture=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image}=(await capture).temporal;
  if(c.stats.frames!==count||image.byteLength!==w*h*8)throw Error('extra draw');
  const hdr=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',image)),
    n=>n.toString(16).padStart(2,'0')).join('');
  return {hdr,w,h,adapter:wl.world.metrics().adapter,faces:c.stats.rayTriangles,
    resources:performance.getEntriesByType('resource').filter(r=>!r.name.startsWith('data:')&&!r.name.startsWith('blob:')).length};
}
await stage(async(edition,patch)=>{
  assert.equal(patch,data.header.patch);
  const names=['trial','ribbon'],info={},programs={};
  for(const id of names){
    const b=programs[id]=edition(id,true);
    info[id]=b.info;
    assert.equal(b.info.source,data.header.info[id].source);
  }
  const file=join(dir,'release.json'),header={info,patch,check:digest(held.toString())};
  if(mode==='--run'){
    const browser=await launch({width,height,developer:false}),results={};
    try{
      for(const id of names){
        const path=resolve(dir,id+'.html');
        assert.equal(digest(readFileSync(path)),info[id].page);
        const p=await browser.page('about:blank');
        try{
          await p.cdp('Network.enable');
          await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
          const url=pathToFileURL(path).href+'?manual=1&quality=native&size='+width+'x'+height;
          assert.ok(!(await p.cdp('Page.navigate',{url})).errorText);
          await p.ready(60000);
          const r=await p.ev('('+held+')()',60000);
          const shot=png(await p.shot());
          assert.deepEqual([shot.width,shot.height],[width,height]);
          results[id]={...r,rgba:digest(shot.rgba)};
          assert.deepEqual(p.errors(),[]);
        }finally{await p.close();}
      }
    }finally{await browser.close();}
    writeFileSync(file,JSON.stringify({header,results})+'\n',{flag:'wx'});
  }
  const saved=JSON.parse(readFileSync(file));
  assert.deepEqual(saved.header,header);
  for(const id of names){
    const r=saved.results[id],orig=data.rows[id][0];
    assert.deepEqual([r.w,r.h,r.resources],[width,height,0]);
    assert.deepEqual(r.adapter,orig.adapter);
    for(const k of ['faces','hdr','rgba'])assert.equal(r[k],orig[k],id+' '+k);
    console.log(id,info[id].page,r.hdr,r.rgba);
  }
});
