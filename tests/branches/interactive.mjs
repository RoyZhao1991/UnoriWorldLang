import assert from 'node:assert/strict';
import {join} from 'node:path';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {launch} from '../browser.mjs';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';

const path=join(ROOT,'examples/fold-inverse/main.wl');
const c=compile(path,{portable:true,verify:validate});
assert.ok(c.proof.ok);
const page=webPage(c);
const folder=process.argv[2];
if(folder)writeFileSync(join(folder,'fold.html'),page);
const rows=[];
const browser=await launch({width:1280,height:720,developer:false});
const tmp=mkdtempSync(join(tmpdir(),'fold-example-'));
try{
  const file=join(tmp,'demo.html');
  writeFileSync(file,page);
  const p=await browser.page(pathToFileURL(file).href+'?manual=1&size=1280x720');
  await p.ready(45000);
  async function check(id){
    const r=await p.ev('(async()=>{await wl.step(1); await wl.frame(0);return wl.io.read();})()');
    if(folder)await p.shot(join(folder,id+'.png'));
    rows.push(r);return r;
  }
  const before=await check('before');
  assert.equal(before.status,0);
  await p.mouse('mousePressed',640,360,{button:'left',buttons:1,clickCount:1});
  const mid=await check('middle');
  assert.ok(Math.abs(mid.offset[1]+mid.origin-.5)<.005);
  await p.mouse('mouseMoved',640,110,{button:'left',buttons:1});
  assert.equal((await check('top')).status,1);
  await p.mouse('mouseMoved',640,582,{button:'left',buttons:1});
  assert.equal((await check('bottom')).status,1);
  await p.mouse('mouseReleased',640,582,{button:'left',buttons:0,clickCount:1});
  await p.key('KeyR',true);await p.key('KeyR',false);
  assert.deepEqual(await check('reset'),before);
  assert.deepEqual(p.errors(),[]);
  await p.close();
}finally{
  await browser.close();rmSync(tmp,{recursive:true,force:true});
}
console.log(JSON.stringify({page:digest(page),rows}));
