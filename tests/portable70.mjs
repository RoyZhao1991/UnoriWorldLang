// Run independent, release-mode self-contained artifacts. This validates
// startup, shader compilation and playback only. No visual verdict is inferred.
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,stats} from './browser.mjs';
import {ROOT} from './util.mjs';
import {png} from '../src/image.mjs';

const width=640,height=360;
const rows=JSON.parse(readFileSync(join(ROOT,'acceptance/review.json'),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'wl-portables-'));
const results=[];
let b;
try{
  for(const {id} of rows){
    if(process.argv[2]&&!id.startsWith(process.argv[2]))continue;
    const result={id,ok:false};results.push(result);
    let page;
    try{
      if(!b||results.length%10===1){
        await b?.close();b=await launch({width,height,developer:false});
      }
      const c=compile(join(ROOT,'acceptance',id.slice(0,2),id+'.wl'),{portable:true,release:true});
      const file=join(dir,id+'.html'),html=webPage(c);
      writeFileSync(file,html);result.bytes=Buffer.byteLength(html);
      page=await b.page(pathToFileURL(file).href+'?size='+width+'x'+height);
      await page.ready(45000);
      await page.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))',30000);
      const check=()=>page.ev('!!wl.ready && !wl.prog && document.getElementById("trap").hidden');
      assert.ok(await check());
      const img=png(await page.shot());
      assert.deepEqual([img.width,img.height],[width,height]);
      result.display=stats(img.rgba);
      assert.ok(await check());assert.deepEqual(page.errors(),[]);
      result.ok=true;
    }catch(e){result.error=String(e.message??e).slice(0,600);}
    finally{await page?.close();}
    console.error(id,result.ok?'ready':result.error);
  }
}finally{await b?.close();rmSync(dir,{recursive:true,force:true});}
console.log(JSON.stringify({width,height,scope:'release page loads, plays three RAFs and captures one frame without a trap; computational entries may have a uniform background',results},null,2));
if(!results.length||results.some(x=>!x.ok))process.exitCode=1;
