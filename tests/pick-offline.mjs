// Exercise the actual release program. No inspector, shader edits,
// measurement hooks or fabricated CPU output. Keep hashes only.
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {digest} from './pick-engines-model.mjs';

const [mode,file=join(ROOT,'evidence/pick/offline.json')]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode));
const entry=join(ROOT,'acceptance/09/09.01.wl');
const c=compile(entry,{release:true,portable:true,verify:validate});
assert.equal(c.proof.ok,true);
const html=webPage(c);
const expected=JSON.parse(readFileSync(join(ROOT,'evidence/portable70.json'))).results.find(x=>x.id==='09.01');
assert.equal(digest(html),expected.sha256);
const cases=[[0,0],[128,128],[-128,-128],[768,0],[0,0]];
const widths=[1920,3840];
const controls=width=>cases.map(([dx,dy])=>{
  const height=width*9/16;
  return {x:width/2+dx*height/1024,y:height/2-dy*height/1024,
    text:dx>511?'':String((dy+512)*1024+dx+512)};
});
async function collect(path,width){
  const height=width*9/16,rows=[];
  const b=await launch({width,height,developer:false});
  try{
    console.error('opening',width,height);
    const p=await b.page(pathToFileURL(path).href);
    await p.ready(45000);
    for(const {x,y,text} of controls(width)){
      await p.mouse('mousePressed',x,y,{button:'left',buttons:1});
      await p.mouse('mouseReleased',x,y,{button:'left'});
      const check=await p.ev(`(async()=>{
        for(let i=0;i<120;i++){
          await new Promise(ok=>requestAnimationFrame(ok));
          const label=document.getElementById('hud').textContent.trim();
          if(i>2&&label===${JSON.stringify(text)})break;
        }
        const canvas=document.querySelector('#gpu');
        return [canvas.width,canvas.height,document.getElementById('hud').textContent.trim(),document.getElementById('trap').hidden,!!wl.prog];
      })()`,45000);
      assert.deepEqual(check,[width,height,text,true,false]);
      console.error('readback',width,x,y,check[2]);
      // Bound each CDP message without resampling the image. 09.01 is
      // static at fixed cursor input. Check the label at each boundary.
      const sha=createHash('sha256');
      const lines=Math.max(1,Math.floor(524288/width));
      for(let y0=0;y0<height;y0+=lines){
        const h=Math.min(height-y0,lines);
        const clip={x:0,y:y0,width,height:h,scale:1};
        const {data}=await p.cdp('Page.captureScreenshot',{format:'png',clip},45000);
        const shot=png(Buffer.from(data,'base64'));
        assert.deepEqual([shot.width,shot.height],[width,h]);
        assert.deepEqual(await p.ev("[document.getElementById('hud').textContent.trim(),document.getElementById('trap').hidden]"),[text,true]);
        sha.update(shot.rgba);
      }
      rows.push({x,y,text:check[2],rgba:sha.digest('hex')});
    }
    assert.deepEqual(p.errors(),[]);
    return {width,height,rows};
  }finally{await b.close();}
}
const header={source:digest(readFileSync(entry)),page:digest(html),probe:digest(collect.toString())};
if(mode==='--run'){
  const tmp=mkdtempSync(join(tmpdir(),'wl-pick-delivery-'));
  try{
    const path=join(tmp,'09.01.html'),runs=[];
    writeFileSync(path,html);
    for(const width of widths)runs.push(await collect(path,width));
    writeFileSync(file,JSON.stringify({header,runs})+'\n',{flag:'wx'});
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
const saved=JSON.parse(readFileSync(file));
assert.deepEqual(saved.header,header);
assert.deepEqual(saved.runs.map(r=>r.width),widths);
for(const {width,height,rows} of saved.runs){
  assert.equal(height,width*9/16);
  assert.deepEqual(rows.map(({rgba,...rest})=>rest),controls(width));
  for(const r of rows)assert.match(r.rgba,/^[a-f0-9]{64}$/);
  assert.equal(new Set(rows.map(r=>r.rgba)).size,4);
  assert.deepEqual(rows[0],rows.at(-1));
}
console.log(JSON.stringify({page:header.page,widths,clicks:widths.length*cases.length}));
