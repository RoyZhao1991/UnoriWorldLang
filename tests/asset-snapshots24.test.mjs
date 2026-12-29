import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync,mkdtempSync,utimesSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {serve} from '../wl.mjs';
import {compile,createCheckSession} from '../src/compile.mjs';
import {mem,ROOT,src,VIEW} from './util.mjs';
import {pngFixture} from './png-fixture.mjs';

const story=`presentation {
  fonts:[{family:"Unori Sans 02",weight:500,src:"title.woff2"}]
  font:"Unori Sans 02"
  chapters:[{id:"a",title:"字形",nodes:[
    {id:"icon",kind:"image",src:"./mark.svg"},
    {id:"small",kind:"image",src:"sub/../mark.svg"}
  ]}]
}`;
const vector=opacity=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect opacity="'+opacity+'"/></svg>');
const fonts=['B','C'].map(n=>readFileSync(join(ROOT,'examples/form-order/fonts/UnoriSans02-'+n+'.woff2')));
function payload(value){
  return Buffer.from(value.slice(value.indexOf(',')+1),'base64');
}
function checkData(c,font,image){
  const p=c.meta.presentation;
  assert.deepEqual(payload(p.fonts[0].src),font);
  for(const item of p.chapters[0].nodes)assert.deepEqual(payload(item.src),image);
}
const get=async(server,path='program.wasm')=>{
  const response=await fetch(server.url+path);
  const contents=Buffer.from(await response.arrayBuffer());
  assert.equal(response.status,200,'HTTP '+response.status);
  if(path==='program.wasm')assert.deepEqual(contents,Buffer.from(server.last.wasm));
  return server.last;
};

test('the preview sees font changes and same-size, same-mtime vector edits in a nested presentation',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'wl-asset-'));
  t.after(()=>rmSync(folder,{recursive:true}));
  const file=join(folder,'main.wl'),font=join(folder,'title.woff2'),image=join(folder,'mark.svg');
  const stamp=new Date(86400000);
  const update=i=>{writeFileSync(image,vector(i));utimesSync(image,stamp,stamp);};
  writeFileSync(file,story);
  writeFileSync(font,fonts[0]);
  update(1);
  const server=await serve(file,{portable:true});
  t.after(()=>server.stop());
  const c=await get(server,'');
  assert.equal(await get(server),c);
  checkData(c,fonts[0],vector(1));
  update(0);
  const changed=await get(server,'');
  assert.notEqual(changed,c);
  checkData(changed,fonts[0],vector(0));
  assert.equal(await get(server),changed);
  writeFileSync(font,fonts[1]);
  const different=await get(server);
  assert.notEqual(different,changed);
  checkData(different,fonts[1],vector(0));
  checkData(c,fonts[0],vector(1));
  // Once references are removed, missing files cannot poison the new graph.
  rmSync(image);rmSync(font);
  writeFileSync(file,VIEW);
  assert.equal((await get(server)).meta.presentation,undefined);
});

test('compilation snapshots each resolved embedded resource once, checks read fresh contents on each request',()=>{
  const scans=new Map();
  let icon=vector(1);
  const readAsset=path=>{
    scans.set(path,(scans.get(path)??0)+1);
    return path.endsWith('.svg')?new Uint8Array(icon):fonts[0];
  };
  const opts={...src(story),readAsset};
  checkData(compile(mem,opts),fonts[0],icon);
  assert.deepEqual([...scans.values()],[1,1]);
  const check=createCheckSession(mem,opts);
  assert.equal(check().errors.length,0);
  icon=Buffer.from('<svg><script>1</script></svg>');
  const rejected=check();
  assert.equal(rejected.incremental.lexed.length,0);
  assert.ok(rejected.errors.some(e=>e.code==='E0270'&&e.msg.includes('SVG must be self contained')));
  icon=vector(0);
  assert.equal(check().errors.length,0);
  assert.deepEqual([...scans.values()],[4,4]);
});

test('a custom binary loader reusing an underlying array cannot silently mutate the last successful build',async t=>{
  const storage=Buffer.alloc(1000);
  const icon=storage.subarray(5,5+vector(1).length);
  icon.set(vector(1));
  let reads=0;
  const server=await serve(mem,{...src(story),readAsset:p=>{
    reads++;return p.endsWith('.svg')?icon:fonts[1];
  }});
  t.after(()=>server.stop());
  const original=await get(server);
  assert.equal(reads,2);
  checkData(original,fonts[1],vector(1));
  icon.set(vector(0));
  const fresh=await get(server);
  assert.equal(reads,4);
  assert.notEqual(fresh,original);
  checkData(original,fonts[1],vector(1));
  checkData(fresh,fonts[1],vector(0));
  assert.equal(await get(server),fresh);
  assert.equal(reads,6);
});

test('changing a sampled texture invalidates the preview even with a stable reader',async t=>{
  const make=v=>pngFixture(1,1,3,8,[0,v,143,255]);
  let image=make(122);
  const server=await serve(mem,{...src('texture Chart from "chart.png" nearest'+VIEW),readImage:()=>image});
  t.after(()=>server.stop());
  const a=await get(server);
  assert.equal(await get(server),a);
  image=make(120);
  const b=await get(server);
  assert.notEqual(b,a);
  assert.notEqual(Buffer.compare(Buffer.from(a.wasm),Buffer.from(b.wasm)),0);
  assert.equal(await get(server),b);
});
