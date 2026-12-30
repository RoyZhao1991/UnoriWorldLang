// Preparation only. Never launches a browser or binds a server.
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {inspect} from './browser-driver.js';
const output=resolve(process.argv[2]??'scene-routing-pages');
mkdirSync(output);mkdirSync(join(output,'entries'));
const source=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const digest=b=>createHash('sha256').update(b).digest('hex');
const manifest={};
function put(name,text){
  writeFileSync(join(output,name),text,{flag:'wx'});
  manifest[name]={bytes:Buffer.byteLength(text),digest:digest(text)};
}
const recorded=source('root.wl')
  .replace('adaptive:false,','adaptive:false,budgetMB:1024,')
  .replace('"entries/capacity.wl"','"entries/capacity.wl","entries/denied.wl"')
  .replace('output route:i32=-1','output route:i32=-1\non key "Digit2" down {route=2}');
const guest=source('entries/capacity.wl').replace('adaptive:false','adaptive:false,budgetMB:1024');
const stand=recorded.replace(',scenes:{select:"route",files:["entries/capacity.wl","entries/denied.wl"]}','');
assert.ok(!stand.includes('scenes:'));
put('root.wl',stand);put('linked.wl',recorded);
put('entries/capacity.wl',guest);put('entries/denied.wl',guest.replace('budgetMB:1024','budgetMB:1'));
for(const [role,file] of [['root','root.wl'],['guest','entries/capacity.wl'],['linked','linked.wl']]){
  const program=compile(join(output,file),{portable:true});
  const html=webPage(program,undefined,{inspectRadiance:true});
  const verify='<pre hidden id="report"></pre><script type="module">('+inspect.toString()+')('+JSON.stringify(role)+');</script>';
  put(role+'.html',html+verify);
  if(role==='linked'&&process.argv.includes('--stream')){
    const store=bytes=>{
      const url=digest(bytes)+'.wlp';
      if(!manifest[url])put(url,bytes);
      return url;
    };
    put('streamed.html',webPage(program,store,{inspectRadiance:true})+verify);
  }
}
put('manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(manifest));
