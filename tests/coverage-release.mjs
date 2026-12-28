// Rebuild a portable, verified, release-mode WL program without adding
// a public rendering parameter. This target is under differential test.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {writeFileSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile,flatEye} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {png} from '../src/image.mjs';
import {launch,stats,diff} from './browser.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
const [mode,file]=process.argv.slice(2);
assert.ok(['--run','--audit','--build'].includes(mode));
const src=join(ROOT,'examples/courtyard/main.wl');
const c=compile(src,{verify:validate,portable:true,release:true,[flatEye]:true});
assert.equal(c.proof.ok,true);
const page=webPage(c),header={source:digest(readFileSync(src)),wasm:digest(c.wasm),page:digest(page),bytes:Buffer.byteLength(page)};
const width=1280,height=720;
async function run(){
  const dir=mkdtempSync(join(tmpdir(),'wl-rain-'));
  let browser;
  try{
    const path=join(dir,'rain.html');
    writeFileSync(path,page);
    browser=await launch({width,height,developer:false});
    const p=await browser.page(pathToFileURL(path).href+'?quality=native&size=1280x720');
    await p.ready(45000);
    const frame=async()=>{
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))',30000);
      assert.ok(await p.ev('!!wl.ready && !wl.prog && document.getElementById("trap").hidden'));
      const img=png(await p.shot());
      assert.deepEqual([img.width,img.height],[width,height]);
      return img.rgba;
    };
    const key=async k=>{await p.key(k,true);await p.key(k,false);};
    await key('Space');
    const base=await frame();
    await key('KeyL');
    const dark=await frame();
    await key('KeyL');
    const again=await frame();
    assert.deepEqual(p.errors(),[]);
    return {header,display:stats(base),frames:[base,dark,again].map(digest),delta:diff(base,dark).pctOver16};
  }finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
}
if(mode==='--run')writeFileSync(file,JSON.stringify(await run())+'\n',{flag:'wx'});
const d=JSON.parse(readFileSync(mode==='--run'?file:join(ROOT,'evidence/msaa/flat/release.json')));
assert.deepEqual(d.header,header);
assert.equal(d.frames.length,3);
for(const frame of d.frames)assert.match(frame,/^[0-9a-f]{64}$/);
assert.ok(d.display.std>10&&d.display.colours>20&&d.delta>2);
assert.notEqual(d.frames[0],d.frames[1]);assert.equal(d.frames[0],d.frames[2]);
if(mode==='--build')writeFileSync(file,page,{flag:'wx'});
console.log(JSON.stringify(d));
