// Keep both captured driver files byte-for-byte intact for their digests.
// After installing the optimization use the compiler switch for the two
// paths. Before installation the original in-memory patch remains available.
// All other page construction, peer scripts and browser code are untouched.
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
const builder=new URL('./dynamic-tint-build.mjs',import.meta.url);
const installed=readFileSync(new URL('../src/compile.mjs',import.meta.url),'utf8').includes('tintColumns = true');
const entry=fileURLToPath(new URL('./fixtures/dynamic-tint.wl',import.meta.url));
let src=readFileSync(builder,'utf8')
  .replace("new URL('tests/fixtures/dynamic-tint.wl',root).pathname",()=>JSON.stringify(entry));
if(installed){
  const start=src.indexOf('  const modules=candidate();');
  const end=src.indexOf('export async function build()');
  if(start<0||end<start)throw Error('Dynamic tint builder changed');
  src=src.slice(0,start)+`
  return {world:(entry,options)=>current.compile(entry,{...options,tintColumns:false}),columns:current.compile};
}
`+src.slice(end);
}
const hook=registerHooks({load(url,ctx,next){
  return url===builder.href?{format:'module',source:src,shortCircuit:true}:next(url,ctx);
}});
let api;
try{api=await import(builder.href);}finally{hook.deregister();}
export const {compilers,build,read,keys,order,paired,count,source,peerPage,patch}=api;
export {installed};
