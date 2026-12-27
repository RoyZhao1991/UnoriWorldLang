import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff} from './browser.mjs';
import {ROOT} from './util.mjs';

const W=960,H=540;
const theta=32*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta);
const distance=Math.hypot(9,4.5),focal=H/(2*Math.tan(24*Math.PI/180));
function project([x,y,z]){
  // Independent projection at the default camera. The pixel classifier
  // never sees the instance buffer or the application's HUD coordinates.
  const along=x*s+z*c;
  const scale=focal/(distance-(9*along+4.5*y)/distance);
  return [W/2+scale*(x*c-z*s),H/2-scale*(9*y-4.5*along)/distance];
}
function pixelsAt(image,background,point){
  const [u,v]=project(point);
  let amber=0,ice=0;
  for(let y=Math.floor(v)-6;y<=v+6;y++)for(let x=Math.floor(u)-6;x<=u+6;x++){
    if(Math.hypot(x+.5-u,y+.5-v)>6)continue;
    const k=4*(W*y+x),r=image[k],g=image[k+1],b=image[k+2];
    if(r>b+18&&r>background[k]+24)amber++;
    if(b>r+18&&b>background[k+2]+12&&g>background[k+1]+12)ice++;
  }
  return {amber,ice};
}
function checkFrame(image,background,points,selected){
  assert.equal(image.length,W*H*4);
  let minimum=Infinity;
  for(const [i,point] of points.entries()){
    const {amber,ice}=pixelsAt(image,background,point);
    const [wanted,other]=i===selected?[amber,ice]:[ice,amber];
    const info=JSON.stringify({point,i,selected,amber,ice});
    assert.ok(wanted>=10&&wanted>other*2,info);
    minimum=Math.min(minimum,wanted);
  }
  return minimum;
}
async function verifyPage(p,t){
  const frames=[];
  async function capture(){
    const image=await p.pixels();
    frames.push(image);
    return image;
  }
  await p.ready();
  await p.settle();
  async function input(steps){
    return p.ev('for(const input of '+JSON.stringify(steps)+'){wl.io.write(input);wl.step(1)};wl.io.read()');
  }
  const background=await capture();
  // At least 22 pixels between adjacent projected centres, well clear
  // of the radius-six colour probes. Four points tie at the origin.
  const grid=Array.from({length:32},(_,i)=>[(i%8)*.5-1.75,Math.floor(i/8)-1.5,0]);
  const filled=await input(grid.map(sample=>({sample})));
  assert.equal(filled.count,32);
  assert.equal(filled.age,11);
  assert.deepEqual(filled.nearest,grid[20]);
  const minima=[checkFrame(await capture(),background,grid,20)];
  const query=target=>input([{accept:false,sample:[0,0,-2],target}]);
  const oldest=await query([-2,-2,0]);
  assert.equal(oldest.age,31);
  const first=await capture();
  minima.push(checkFrame(first,background,grid,0));
  const newest=await query([2,2,0]);
  assert.equal(newest.age,0);
  minima.push(checkFrame(await capture(),background,grid,31));
  await query([-2,-2,0]);
  assert.equal(diff(first,await capture()).max,0);
  const incoming=[0,0,-2];
  const wrapped=await input([{accept:true,sample:incoming}]);
  assert.equal(wrapped.count,32);
  assert.equal(wrapped.age,31);
  assert.deepEqual(wrapped.nearest,grid[1]);
  const after=await capture();
  minima.push(checkFrame(after,background,[...grid.slice(1),incoming],0));
  assert.deepEqual(pixelsAt(after,background,grid[0]),{amber:0,ice:0});
  const cleared=await input([{clear:true,accept:true,sample:[2,2,2],target:[0,0,0]}]);
  assert.equal(cleared.count,0);
  assert.equal(cleared.age,-1);
  assert.equal(diff(background,await capture()).max,0);
  const corners=Array.from({length:8},(_,i)=>[1,2,4].map(k=>i&k?2:-2));
  const boundary=await input(corners.map(sample=>({clear:false,sample})));
  assert.equal(boundary.age,0);
  assert.equal(boundary.distance2,12);
  minima.push(checkFrame(await capture(),background,corners,7));
  t.diagnostic(JSON.stringify({width:W,height:H,minMatchingPixels:minima}));
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
  assert.deepEqual(p.errors(),[]);
  return frames;
}

test('AI E newest tie, color change, eviction, reset and full cube on WebGPU',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-ai-telemetry-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:W,height:H,developer:false});
  t.after(()=>b.close());
  let original;
  for(const name of ['attempt1','stdlib']){
    await t.test(name,async t=>{
      const file=join(dir,name+'.html');
      const c=compile(join(ROOT,'trials/telemetry/'+name+'.wl'),{portable:true});
      writeFileSync(file,webPage(c));
      const p=await b.page(pathToFileURL(file).href+'?manual=1&size='+W+'x'+H);
      t.after(()=>p.close());
      const images=await verifyPage(p,t);
      if(name==='attempt1')original=images;
      else if(original){
        assert.equal(images.length,original.length);
        const maximum=images.map((image,i)=>diff(image,original[i]).max);
        t.diagnostic(JSON.stringify({maximumRGBDifference:maximum}));
        assert.ok(maximum.every(k=>k===0));
      }
    });
  }
});
