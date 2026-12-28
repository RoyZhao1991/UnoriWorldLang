import test from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';
import {png} from '../src/image.mjs';
import {createImprint} from '../runtime/imprint.js';

test('glyph samples follow rich run layout, preserve grapheme ordinals and match painted ink',async t=>{
  const browser=await launch({width:1024,height:460,developer:false});
  t.after(()=>browser.close());
  const page=await browser.page('about:blank');
  await page.ev(`
    document.body.style.cssText='margin:0;background:white;color:black';
    document.body.innerHTML='<span id="source" lang="zh-CN" style="display:inline-block;min-width:13ch;text-align:end;white-space:nowrap;font:600 76px/1.8 system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.015em;">北2,é 8.1</span>';
    window.el=document.getElementById('source');
    window.sample=(${createImprint})(document.body);
    window.take=(n=3072)=>{
      const {points,...info}=sample(el,n),{x,y}=el.getBoundingClientRect();
      return {...info,x,y,points:Array.from(points)};
    };
    document.fonts.ready.then(()=>true)
  `);
  const a=await page.ev('take()');
  assert.equal(a.status,1);
  assert.equal(a.clusters,8);
  assert.equal(a.points.length,3072*4);
  assert.deepEqual(await page.ev('take()'),a);
  const {width,rgba}=png(await page.shot());
  const hits=new Map(),painted=new Uint8Array(rgba.length/4);
  let hit=0,near=0;
  for(let i=0;i<a.points.length;i+=4){
    const [u,v,coverage,ordinal]=a.points.slice(i,i+4);
    assert.ok(u>0&&u<1&&v>=0&&v<1&&coverage>0&&coverage<=1&&Number.isInteger(ordinal));
    const x=Math.floor(a.x+u*a.width),y=Math.floor(a.y+v*a.height);
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)painted[(y+dy)*width+x+dx]=1;
    const ink=(dx,dy)=>rgba[4*((y+dy)*width+x+dx)]<240;
    let close=false;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(ink(dx,dy))close=true;
    const stats=hits.get(ordinal)??[0,0,0];
    stats[0]++;stats[1]+=ink(0,0);stats[2]+=close;
    hits.set(ordinal,stats);
    hit+=ink(0,0);near+=close;
  }
  let dark=0,covered=0;
  for(let j=0;j<painted.length;j++)if(rgba[4*j]<128){dark++;covered+=painted[j];}
  t.diagnostic(JSON.stringify({hit,near,dark,covered,byGrapheme:[...hits]}));
  assert.ok(dark>0&&covered>dark*.95);
  assert.deepEqual([...hits.keys()],[0,1,2,3,5,6,7]);
  assert.ok(hit>3072*.86&&near>3072*.95);
  for(const [n,,close] of hits.values())assert.ok(close>n*.75);
  assert.deepEqual(await page.ev('el.style.color="transparent";el.style.opacity=0;take()'),a);
  assert.equal(await page.ev('el.textContent="1";Math.min(...take(500).points.filter((_,i)=>i%4===0))>.9'),true);
  assert.equal(await page.ev('el.textContent="北京";take(1).points.length'),4);
  assert.deepEqual(await page.ev('el.textContent="é 👨‍👩‍👧";[take().clusters,take(2).points[7]]'),[3,2]);
  assert.deepEqual(await page.ev(`(()=>{
    el.style.cssText='display:block;width:75px;font:60px/1.2 sans-serif';
    el.textContent='排版换行';const multi=take().status;
    el.textContent="文字";el.style.writingMode='vertical-rl';
    const vertical=take().status;
    el.style.cssText='display:inline-block;font:60px sans-serif;transform:rotate(30deg)';
    const rotate=take().status;
    el.style.transform='scale(1.3)';const scale=take().status;
    el.style.visibility='hidden';const hidden=take().status;
    el.style.visibility='visible';el.textContent="   ";const blank=take().status;
    el.innerHTML='<b>文字</b>';const nested=take().status;
    el.remove();const detached=take().status;
    return [multi,vertical,rotate,scale,hidden,blank,nested,detached,take(0).status,take(1.5).status,take(1048577).points.length]
  })()`),[-2,-2,-2,1,-1,-1,-2,-1,-3,-3,0]);
  const varied=await page.ev(`(()=>{
    document.body.append(el);
    el.style.cssText='display:inline-block;font:580 clamp(14px,5vw,80px)/1.4 system-ui,sans-serif;white-space:pre;rotate:0deg';
    const failures=[];
    for(const str of ['山河','1,239.4','é 👨‍👩‍👧','fff','A   B','…','0123ABC']){
      el.textContent=str;
      const occupied=Array.from(new Intl.Segmenter().segment(str),({segment},i)=>segment.trim()?i:-1).filter(i=>i>=0);
      for(const size of [12,42,97])for(const count of [1,2,7,19,4096,16384]){
        el.style.fontSize=size+'px';
        const {points,status}=sample(el,count);
        const seen=new Set();
        let ok=status===1&&points.length===count*4;
        for(let i=0;i<points.length;i+=4){
          if(!(points[i]>=0&&points[i]<=1&&points[i+1]>=0&&points[i+1]<=1&&points[i+2]>0&&points[i+2]<=1))ok=false;
          seen.add(points[i+3]);
        }
        if(!ok||count>=occupied.length&&occupied.some(id=>!seen.has(id)))failures.push([str,size,count,status,[...seen]]);
      }
    }
    return failures;
  })()`);
  assert.deepEqual(varied,[]);
  assert.deepEqual(page.errors(),[]);
});
