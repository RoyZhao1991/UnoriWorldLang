// Build a portable alpha kit from the frozen compiler without altering any example.
import {build} from 'esbuild';
import {readFileSync as read,writeFileSync as write,mkdirSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {observe} from './observe.mjs';
import {dynamic} from './peers/dynamic.mjs';
import {threeLight} from './peers/three-light.mjs';
import {babylonLight} from './peers/babylon-light.mjs';
const keys=['','ArrowRight','KeyT','KeyL','KeyR','','','ArrowLeft','KeyL','KeyT','','','','','',''];
const cwd=dirname(fileURLToPath(import.meta.url)),root=resolve(cwd,'../..');
const base='a7e98f4bfd03fe55bb4ff70d1fb162c2ff0784d1',version='0.12.0-alpha.2';
const out=resolve(process.argv[2]||join(cwd,'build/WorldLang-'+version));
const hash=x=>createHash('sha256').update(x).digest('hex');
const text=f=>read(join(cwd,f),'utf8');
const files={},assets={},records={},comparison={keys,mode:'moving',peers:{}};
const scenes=[
 ['orbit','弦环','equation-orbit/main'],['letters','形态与秩序','form-order/main'],
 ['shore','岸电接点','shore-power/main'],['bands','频段均衡实验','signal-gain/rows'],
 ['kinetic','潮弦','kinetic/main'],['prism','三棱光','ribbon/main']
];
const put=(key,b)=>{const dest=join(out,key);mkdirSync(dirname(dest),{recursive:true});write(dest,b);files[key]={bytes:Buffer.byteLength(b),sha256:hash(b)}};
const pack=(id,s)=>assets[id]=gzipSync(Buffer.from(s),{level:9}).toString('base64');
for(const [id,title,name] of scenes){
 const path=join(root,'examples',name+'.wl'),fonts=join(dirname(path),'fonts');
 const assetNotices=existsSync(join(fonts,'OFL.txt'))?[read(join(fonts,'OFL.txt'),'utf8')]:[];
 function make(release){
   const original=read(path,'utf8'),moving=id==='orbit'&&!release;
   const input=moving?dynamic(original):original;
   const c=compile(path,{portable:true,opt:true,release,assetNotices,verify:validate,
     readFile:p=>resolve(p)===path?input:read(p,'utf8')});
   assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok&&WebAssembly.validate(c.wasm));
   if(release)records[id]={title,source:'examples/'+name+'.wl',input:hash(original),wasm:hash(c.wasm),wgsl:hash(c.wgsl),verified:true};
   if(moving){
     assert.ok(!c.meta.universe.adaptive);
     comparison.world={input:hash(input),wasm:hash(c.wasm),wgsl:hash(c.wgsl)};
   }
   return webPage(c);
 }
 put('demos/'+id+'.html',make(true));
 if(id==='letters'||id==='orbit'){
   const html=make(false),q='new URLSearchParams(location.search)';
   assert.equal(html.split(q).length,2);
   const manual=html.replace(q,'new URLSearchParams(window.__testQuery)');
   if(id==='orbit')comparison.world.page=hash(manual);
   pack(id,manual);
 }
 console.log('Verified',name);
}
const versions={three:'0.180.0',babylon:'8.30.0'};
// Bundle the two controllers and materials separately. The only common
// inputs are the scene specification, the key sequence and test harness.
const peers=[
 ['three','three',`import {three} from './peers/three.mjs';
   import {threeMotion} from './peers/three-motion.mjs';
   globalThis.makePeer=async(w,h)=>threeMotion(await three(w,h,${JSON.stringify(threeLight(false))}),true);`],
 ['babylon','@babylonjs/core',`import {babylon} from './peers/babylon.mjs';
   import {babylonMotion,drive} from './peers/babylon-motion.mjs';
   globalThis.makePeer=async(w,h)=>babylonMotion(await babylon(w,h,${JSON.stringify(babylonLight(false))}),drive,true);`]
];
for(const [id,pkg,contents] of peers){
 const info=JSON.parse(text('node_modules/'+pkg+'/package.json'));
 assert.equal(info.version,versions[id]);
 const result=await build({absWorkingDir:cwd,stdin:{resolveDir:cwd,contents},
   bundle:true,format:'iife',target:'chrome120',minify:true,legalComments:'eof',write:false,metafile:true});
 assert.equal(result.warnings.length,0);assert.equal(Object.values(result.metafile.outputs)[0].imports.length,0);
 for(const path of Object.keys(result.metafile.inputs)){
   assert.ok(path==='<stdin>'||path.startsWith('node_modules/'+pkg+'/')||path.startsWith('peers/'+id),path);
 }
 const bundle=result.outputFiles[0].text;
 comparison.peers[id]={bundle:hash(bundle),light:hash(text('peers/'+id+'-light.mjs'))};
 pack(id,bundle);console.log(id,info.version,result.outputFiles[0].contents.length);
}
pack('observe','('+observe+')();');
pack('runner','const inputKeys='+JSON.stringify(keys)+';\n'+text('runner.js'));
put('index.html',text('index.html').replace('/*DATA*/',()=>JSON.stringify({base,version,versions,comparison,assets})).replace('/*APP*/',()=>text('app.js')));
for(const f of ['LICENSE','NOTICE','TRADEMARKS.md','LICENSE-EXCEPTION'])put('licenses/'+f,read(join(root,f)));
for(const [name,dir] of [['Three','three/LICENSE'],['Babylon','@babylonjs/core/license.md'],['Babylon-NOTICE','@babylonjs/core/NOTICE.md']])put('licenses/'+name+'.txt',text('node_modules/'+dir));
for(const f of ['OFL.txt','OFL-manrope.txt','OFL-notosanssc.txt','OFL-plangothic.txt','NOTICE.txt'])put('licenses/Unori-Sans/'+f,text('../../examples/form-order/fonts/'+f));
for(const f of ['README.md','serve.mjs'])put(f,text(f));
put('manifest.json',JSON.stringify({base,version,versions,comparison,records,files},null,2)+'\n');
console.log('Built',out);
