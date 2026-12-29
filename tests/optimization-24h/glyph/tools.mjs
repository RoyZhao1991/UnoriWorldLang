import assert from 'node:assert/strict';
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

export const hash=data=>createHash('sha256').update(data).digest('hex');
export const root=resolve(process.env.WL_GLYPH_DIR??'.');
const load=path=>import(pathToFileURL(join(root,path)));
// Optional measured controls replace only the baseline Web page
// generator. Both pages still execute the exact same application Wasm.
export const webProvider=id=>load((id==='base'&&process.env.WL_GLYPH_CONTROL==='1'?'control':id)+'/src/web.mjs');
export const {observe,resources}=await load('base/tests/orbit-peer/observe.mjs');
export const {launch}=await load('base/src/chrome.mjs');
export function save(file,report){
  write(file,gzipSync(JSON.stringify(report),{level:9}),{flag:'wx'});
}
export async function build(trace){
  const dir=join(root,'base/examples/form-order');
  const {compile}=await load('base/src/compile.mjs');
  const before=performance.now();
  const c=compile(join(dir,'main.wl'),{portable:true,assetNotices:[read(join(dir,'fonts/OFL.txt'),'utf8')]});
  const compileMs=performance.now()-before;
  assert.deepEqual(c.diags.json(),[]);
  const files={},pages={};
  for(const id of ['base','next']){
    const {webPage}=await webProvider(id);
    const page=webPage(c),html=trace?trace(page,id):page;
    files[id]={sha256:hash(html),bytes:Buffer.byteLength(html)};
    const file=join(root,id+(trace?'-trace':'')+'.html');
    write(file,html);
    pages[id]=pathToFileURL(file).href+'?manual=1&quality=native';
  }
  return {pages,meta:{utc:new Date().toISOString(),source:hash(read(join(dir,'main.wl'))),wasm:hash(c.wasm),
    fonts:['B','C'].map(face=>hash(read(join(dir,'fonts/UnoriSans02-'+face+'.woff2')))),compileMs,files}};
}
export async function page(b,url,source){
  const p=await b.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  if(source)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source});
  await p.cdp('Page.navigate',{url});
  await p.ready(45000);
  return p;
}
export async function environment(p,width){
  const info=await p.ev(`(()=>{
    const {renderer:r,prog,load,navigationMs,firstFrameMs}=wl;
    const {width,height}=document.querySelector('canvas');
    return {width,height,adapter:r.info,agent:navigator.userAgent,load,navigationMs,firstFrameMs,
      memory:{targetBytes:r.targetBytes,fieldBytes:r.fieldBytes,wasm:prog.mem.buffer.byteLength,geometry:r.geometry},
      f:[...document.fonts].map(f=>[f.family,f.weight,f.status]),
      issue:wl.io.diagnose(),trap:wl.trap,lost:wl.lost,errors:r.errors};
  })()`);
  assert.deepEqual([info.width,info.height],[width,width*9/16]);
  assert.ok(!info.trap&&!info.lost&&!info.adapter.fallback);
  assert.deepEqual(info.issue,[]);
  assert.deepEqual(info.errors,[]);
  assert.ok(info.f.some(f=>f[0].includes('Unori')&&f[2]==='loaded'),JSON.stringify(info.f));
  return info;
}
