// Instrument only the harness. Inspect exact output bytes and verify that
// sparse rows use the private Wasm while unsupported inputs keep the JS path.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const root=process.env.WL_GLYPH_DIR;
const load=path=>import(pathToFileURL(join(root,path)));
const {inkProfile:reference}=await load('base/runtime/ink-profile.js');
const {inkEnvelopeKernel,envelopeBytes}=await load('next/src/ink-wasm.mjs');
const bin=inkEnvelopeKernel(),module=new WebAssembly.Module(bin);
assert.deepEqual(WebAssembly.Module.imports(module),[]);
assert.deepEqual(WebAssembly.Module.exports(module).map(e=>e.name),['memory','x','y']);
const code=Buffer.from(bin).toString('base64');
const js=readFileSync(join(root,'next/runtime/ink-profile.js'),'utf8').replace(/^export /gm,'');
const create=Function('inkProgram','WebAssembly',js+';return inkProfile;');
let x=0,y=0,modules=0;
const counted={Module:WebAssembly.Module,Instance:class{
  constructor(mod){
    const raw=new WebAssembly.Instance(mod).exports;
    assert.equal(raw.memory.buffer.byteLength,envelopeBytes);
    this.exports={memory:raw.memory,x(...a){x++;return raw.x(...a);},y(...a){y++;return raw.y(...a);}};
    modules++;
  }
}};
const native=create(code,counted),blocked=create(code,{Module:class{constructor(){throw Error('denied');}}});
let checks=0,seed=1964,samples=0,values=0;
const rand=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
function test(w,h,opacity,expect){
  const before=[x,y];
  const mask=new Uint8ClampedArray(w*h*4),bounds=new Uint16Array(2*h);
  let area=0;
  for(let j=0;j<h;j++){
    let lo=w,hi=0;
    for(let i=0;i<w;i++){
      const a=opacity(i,j);mask[(j*w+i)*4+3]=a;
      if(a){lo=Math.min(lo,i);hi=i+1;area+=a;}
    }
    bounds[j*2]=lo;bounds[j*2+1]=hi;
  }
  const count=1+Math.floor(rand()*1024),side=7+Math.floor(rand()*195);
  const p=Float32Array.from({length:count*4},()=>1.25*rand()-.125);
  p[0]=0;p[1]=1;
  const a=new Float32Array(side*side),b=reference(mask,w,h,p,a);
  for(const [fn,hints] of [[native,[]],[native,[bounds,area]],[blocked,[bounds,area]]]){
    const c=new Float32Array(side*side);
    const d=fn(mask,w,h,p,c,...hints);
    for(const [left,right] of [[a,c],[b,d]]){
      assert.equal(Buffer.compare(Buffer.from(left.buffer),Buffer.from(right.buffer)),0,'case '+checks);
      values+=right.length;
    }
    samples+=w*h;checks++;
  }
  if(expect!==undefined)assert.deepEqual([x>before[0],y>before[1]],expect);
}
test(256,160,()=>127,[false,false]);
test(256,160,()=>128,[true,true]);
test(256,160,(i,j)=>(i+j)%2?255:0,[false,false]);
test(256,160,(i,j)=>j%2?255:0,[true,false]);
test(256,160,(i,j)=>i%2?255:0,[false,true]);
test(256,160,(i,j)=>j===159||i===255?128:1,[true,true]);
test(32,64,(i,j)=>i+j<12?255:0,[false,false]);
test(1,16384,(_,j)=>j%13===0?255:0);
test(16384,1,(i,_)=>i%13===0?255:0);
// Direct callers can exceed the runtime's 16,384-pixel raster limit.
// The JS fallback squares in binary64. Beyond sqrt(INT32_MAX), do not
// route these rows into the i32 square used by the bounded fast path.
if(process.argv.includes('--bounds')){
  test(1,50000,(_i,j)=>j===0?255:0,[false,false]);
  test(50000,1,(i,_j)=>i===0?255:0,[false,false]);
  test(1,16385,(_i,j)=>j===0?255:0,[false,false]);
  test(16385,1,(i,_j)=>i===0?255:0,[false,false]);
}
test(1024,1240,(i,j)=>i<j?255:0,[false,false]);
for(let k=0;k<40;k++){
  const w=150+Math.floor(rand()*123),h=163+Math.floor(rand()*100);
  const dx=10+Math.floor(rand()*35),dy=10+Math.floor(rand()*48);
  test(w,h,(i,j)=>{
    const middle=(i+j%3)%dx,edge=(j+(i%4<2?0:1))%dy;
    const a=rand()<.35?127:Math.floor(rand()*128);
    if(middle===0||edge===0)return a;
    return middle<dx/2&&edge<dy*.85?255-a:0;
  });
}
assert.equal(modules,1);
console.log({bytes:bin.length,sha256:createHash('sha256').update(bin).digest('hex'),envelopeBytes,checks,samples,values,modules,x,y});
