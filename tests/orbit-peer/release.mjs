import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {entry,source} from './build.mjs';
import {digest} from '../scatter-beam.mjs';
import {launch,stats} from '../browser.mjs';
import {png} from '../../src/image.mjs';
import {folder} from './quality.mjs';

const [mode='audit',dir=folder]=process.argv.slice(2);
const file=resolve(dir,'orbital.html'),data=join(dir,'release.json');
const c=compile(entry,{release:true,portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.release&&c.meta.emptyDepth&&c.proof.ok);
const html=webPage(c);
const header={source:digest(source),page:digest(html),bytes:Buffer.byteLength(html)};
assert.ok(['build','run','audit'].includes(mode));
if(mode==='build'){
  writeFileSync(file,html,{flag:'wx'});
  console.log(header);
}else{
  const width=1920,height=1080;
  const keys=['Space','ArrowRight','KeyT','KeyL','KeyR','Space'];
  if(mode==='run'){
    assert.equal(readFileSync(file,'utf8'),html);
    const b=await launch({width,height,developer:false});
    try{
      const p=await b.page('about:blank');
      try{
        await p.cdp('Network.enable');
        await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
        const nav=await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?quality=native&size=1920x1080'});
        assert.ok(!nav.errorText);
        await p.ready(45000);
        const frames=[];
        for(const key of keys){
          await p.key(key,true);await p.key(key,false);
          await p.ev('new Promise(ok=>{let n=6;function step(){if(--n)requestAnimationFrame(step);else ok(true)}requestAnimationFrame(step)})');
          const {calls,adapter,passes,fail}=await p.ev('({calls:performance.getEntriesByType("resource").filter(r=>!r.name.startsWith("data:")&&!r.name.startsWith("blob:")).length,adapter:wl.world.metrics().adapter,passes:wl.world.cinema.stats.passes,fail:!!wl.trap||!!wl.lost||navigator.onLine})');
          const img=png(await p.shot());
          assert.deepEqual([img.width,img.height],[width,height]);
          frames.push({key,calls,adapter,passes,fail,display:stats(img.rgba),hash:digest(img.rgba)});
        }
        assert.deepEqual(p.errors(),[]);
        writeFileSync(data,JSON.stringify({header,width,height,frames})+'\n',{flag:'wx'});
      }finally{await p.close();}
    }finally{await b.close();}
  }
  const result=JSON.parse(readFileSync(data));
  assert.deepEqual(result.header,header);
  assert.deepEqual([result.width,result.height],[width,height]);
  assert.deepEqual(result.frames.map(f=>f.key),keys);
  for(const f of result.frames){
    assert.ok(f.calls===0&&f.passes===1&&!f.adapter.fallback&&!f.fail);
    assert.ok(f.display.std>10&&f.display.colours>50);
    assert.match(f.hash,/^[a-f0-9]{64}$/);
  }
  assert.equal(result.frames[3].hash,result.frames[4].hash);
  assert.equal(new Set(result.frames.map(f=>f.hash)).size,5);
  console.log({header,frames:keys.length});
}
