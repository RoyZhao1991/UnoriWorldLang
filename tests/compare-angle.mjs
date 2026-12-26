// Compare two stock web builds of tests/fixtures/print.wl with a ray
// integral. The CPU reference never reads an engine texture or camera matrix.
import {launch} from './browser.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const W=640;
// In the camera basis a ray (u,v) meets the z=0 plane at
// (u, -v cos(a)) * d / (cos(a) + u sin(a)). Integrate radiance over
// each pixel before encoding sRGB. Exclude borders and the pattern split.
function reference(az,d,n){
 const index=[],values=[];
 const c=Math.cos(az),s=Math.sin(az);
 for(let y=0;y<W;y+=2)for(let x=0;x<W;x+=2){
  const f=(2*x+1)/W-1,t=(2*y+1)/W-1;
  if(c+s*f<=0)continue;
  if(Math.max(Math.abs(f),Math.abs(t*c))*d/(c+s*f)>.465||Math.abs(f)<.02)continue;
  let sum=0;

  for(let i=0;i<n;i++){
    const u=f+((2*i+1)/n-1)/W;
    const k=d/(c+s*u);
    for(let j=0;j<n;j++){
     const v=t+((2*j+1)/n-1)/W;
     const stripe=Math.floor(256*(.5+k*(u<0?u:v*c)));
     if((stripe&1)===0)sum++;
    }
  }
  const a=sum/(n*n);
  index.push((y*W+x)*4);
  values.push(Math.round(255*(a<.0031308?12.92*a:1.055*a**(1/2.4)-.055)));
 }
 return {index,values};
}
const [base,current,steps='12']=process.argv.slice(2);
const n=Number(steps);
assert.ok(base&&current&&Number.isInteger(n)&&n>=4&&n<=64);
const report={size:W,steps:n,columns:['scale','mae','psnr','pctOver16'],hashes:{},samples:[]};
const b=await launch({width:W,height:W,developer:false}), pages={};
try{
 for(const [name,path] of Object.entries({base,current})){
  report.hashes[name]=createHash('sha256').update(readFileSync(path)).digest('hex');
  const p=pages[name]=await b.page(pathToFileURL(path).href+'?manual=1&size='+W+'x'+W);
  await p.ready(40000);
  await p.settle();
 }
 for(const dist of [.25,.55,1.1])for(const deg of [0,-28,28,-54,54,-73,73]){
  const az=deg*Math.PI/180;
  const {index,values}=reference(az,dist,n);
  const row={dist,deg,samples:index.length};
  for(const [name,p]of Object.entries(pages)){
   await p.ev(`wl.io.write(${JSON.stringify({az,dist})});true`);
   const rgb=await p.pixels(.42);
   assert.equal(rgb.length,W*W*4);
   const [scale,err,trap]=await p.ev('[wl.textures.stats.Card.scale||1,wl.renderer.errors,wl.trap]');
   assert.deepEqual(err,[]);assert.equal(trap,null);assert.deepEqual(p.errors(),[]);
   let ae=0,over=0,ms=0;
   for(let j=0;j<index.length;j++){
     const diff=Math.abs(rgb[index[j]]-values[j]);ae+=diff;ms+=diff*diff;
     if(diff>16)over++;
   }
   row[name]=[scale,...[ae/index.length,10*Math.log10(65025*index.length/ms),over*100/index.length].map(x=>+x.toFixed(3))];
  }
  report.samples.push(row);
 }
 console.log(JSON.stringify(report));
}finally{await b.close()}
