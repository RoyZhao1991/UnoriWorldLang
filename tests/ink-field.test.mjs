import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inkProfile} from '../runtime/ink-profile.js';
import {writeInkField} from '../runtime/ink-field.js';
import {createImprint} from '../runtime/imprint.js';
import {compile} from '../src/compile.mjs';
import {mem,src} from './util.mjs';

function raster(w,h,alpha){
  const mask=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)mask[(y*w+x)*4+3]=alpha(x,y);
  return mask;
}

// Binary64 reference. Locate each half-opacity crossing by walking from
// the interior to the exterior. Enumerate all sites for each pixel, with
// transparent padding, then interpolate between pixel centers at each UV.
function reference(mask,w,h){
  const alpha=(x,y)=>x<0||y<0||x>=w||y>=h?0:mask[(y*w+x)*4+3]/255;
  const sites=[];
  for(let x=0;x<w;x++)for(let y=0;y<h;y++){
    const a=alpha(x,y);
    if(a<.5)continue;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const b=alpha(x+dx,y+dy);
      if(b>=.5)continue;
      const t=(a-.5)/(a-b);
      sites.push([x+dx*t,y+dy*t]);
    }
  }
  if(!sites.length)return ()=>-1;
  const signed=Array.from({length:h+2},(_,row)=>Array.from({length:w+2},(_,col)=>{
    const x=col-1,y=row-1;
    let near=Infinity;
    for(const [sx,sy] of sites)near=Math.min(near,Math.hypot(x-sx,y-sy));
    return (alpha(x,y)<.5?-near:near)/h;
  }));
  return (u,v)=>{
    const x=w*u+.5,y=h*v+.5;
    let value=0;
    for(const ix of [Math.floor(x),Math.floor(x)+1])for(const iy of [Math.floor(y),Math.floor(y)+1])
      value+=signed[iy][ix]*(1-Math.abs(x-ix))*(1-Math.abs(y-iy));
    return value;
  };
}

test('imprint field reproduces the full signed contour independently of particle locations',t=>{
  let seed=51003,checks=0,maxPixels=0;
  const byte=()=>((seed=(1664525*seed+1013904223)>>>0)>>>24);
  for(let k=0;k<45;k++){
    const w=1+byte()%17,h=1+byte()%13,n=2+byte()%24;
    const mask=raster(w,h,(x,y)=>k<4?[0,127,128,255][k]:k%3===0?((x+y)%2?255:0):byte());
    const ref=reference(mask,w,h),grid=new Float32Array(n*n).fill(NaN);
    const p=Float32Array.of(.12,.38,1,0,.87,.75,.2,1);
    const before=inkProfile(mask,w,h,p);
    assert.deepEqual(inkProfile(mask,w,h,p,grid),before);
    const single=new Float32Array(grid.length);
    inkProfile(mask,w,h,Float32Array.of(0,0,1,0),single);
    assert.deepEqual(single,grid);
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const error=h*Math.abs(ref(i/(n-1),j/(n-1))-grid[j*n+i]);
      assert.ok(error<3e-6,`case ${k}, node ${i},${j}: ${error} px`);
      maxPixels=Math.max(maxPixels,error);
      checks++;
    }
  }
  t.diagnostic(JSON.stringify({checks,maxPixels}));
});

test('one-pixel stems, narrow counters and white gaps keep opposite signs and bounded coverage',()=>{
  // Odd grid nodes sample the exact raster pixel centers.
  const w=27,n=2*w+1;
  const alpha=(x,y)=>255*Number(
    x===1&&y>0&&y<26 || x===3&&y>=4&&y<22 ||
    x>=6&&x<=21&&y>=3&&y<=21&&(x===6||x===21||y===3||y===21) ||
    x===25&&y===20);
  const grid=new Float32Array(n*n),packed=new Float32Array(4*grid.length);
  inkProfile(raster(w,w,alpha),w,w,Float32Array.of(0,0,0,0),grid);
  const copy=grid.slice();
  writeInkField(packed,grid,n,1);
  assert.deepEqual(grid,copy);
  for(let y=0;y<w;y++)for(let x=0;x<w;x++){
    const at=((2*y+1)*n+2*x+1)*4;
    assert.equal(packed[at+2]>0,!!alpha(x,y));
    assert.equal(packed[at+3],alpha(x,y)/255);
  }
  for(let i=0;i<packed.length;i+=4){
    assert.ok(Math.hypot(packed[i],packed[i+1])<=1.000001);
    assert.equal(packed[i+2],grid[i/4]);
    assert.equal(packed[i+3],Math.fround(Math.max(0,Math.min(1,.5+grid[i/4]*(n-1)))));
  }
  const edge=(i,j)=>packed.subarray(4*(j*n+i),4*(j*n+i+1));
  // Both sides of the one-pixel gap have outward, opposing normals.
  assert.ok(edge(4,21)[0]>.4&&edge(6,21)[0]<-.4);
  assert.equal(edge(4,21)[3],.5);
  assert.equal(edge(6,21)[3],.5);
});

test('field derivatives use the physical aspect, one-sided boundaries and unit-length saturation',()=>{
  for(const n of [2,7,21])for(const aspect of [.25,2.5])for(const [ax,ay] of [[0,0],[.25,-.5],[-3,4]]){
    const src=Float32Array.from({length:n*n},(_,i)=>
      ax*aspect*((i%n)/(n-1)-.5)+ay*(Math.floor(i/n)/(n-1)-.5));
    const field=new Float32Array(src.length*4);
    writeInkField(field,src,n,aspect);
    const norm=Math.max(1,Math.hypot(ax,ay));
    for(let i=0;i<src.length;i++){
      assert.ok(Math.abs(field[4*i]+ax/norm)<4e-6);
      assert.ok(Math.abs(field[4*i+1]+ay/norm)<4e-6);
      assert.equal(field[4*i+2],src[i]);
      assert.equal(field[4*i+3],Math.fround(Math.min(1,Math.max(0,.5+(n-1)*src[i]))));
    }
  }
  const dst=new Float32Array(16),grid=new Float32Array(4);
  for(const args of [[dst,grid,1,1],[dst,grid,2,0],[dst,null,2,1],[dst.subarray(4),grid,2,1]])
    assert.throws(()=>writeInkField(...args),RangeError);
});

// The DOM and Canvas are deterministic stand-ins. Use the real sampler,
// cache, motion matching and published Wasm offsets.
function fixture(opacity){
  const style={visibility:'visible',writingMode:'horizontal-tb',direction:'ltr',textTransform:'none',
    fontVariantCaps:'normal',fontStretch:'normal',fontVariantNumeric:'normal',fontFeatureSettings:'normal',
    fontVariationSettings:'normal',perspective:'none',transform:'none',letterSpacing:'normal',fontSize:'8px',
    fontStyle:'normal',fontWeight:'500',fontFamily:'sans-serif'};
  const rect={left:0,top:0,right:8,width:8,height:8};
  const run={getBoundingClientRect:()=>rect,isConnected:true,namespaceURI:'http://www.w3.org/1999/xhtml',
    childNodes:[{}],firstChild:{nodeType:3},closest:()=>null,
    get textContent(){return this.firstChild.data;},
    set textContent(value){Object.assign(this.firstChild,{data:value,length:value.length});}};
  run.textContent='A';
  const events={},fonts={status:'loaded',addEventListener(type,fn){events[type]=fn;}};
  let paints=0;
  const ctx={setTransform(){},clearRect(){},measureText:()=>({fontBoundingBoxAscent:6}),fillText(){},
    getImageData(_x,_y,w,h){
      paints++;
      return {data:raster(w,h,(x,y)=>{
        if(opacity)return opacity(x,y,w,h);
        if(run.textContent==='A B')return (x<w/4||x>=3*w/4)&&y%2?255:0;
        if(run.textContent==='?')return 0;
        return (run.textContent==='A'?x<w/3:x>=2*w/3)?255:0;
      })};
    }};
  const stage={contains:()=>true,getBoundingClientRect:()=>rect,ownerDocument:{
    defaultView:{Intl,getComputedStyle:()=>style},fonts,createElement:()=>({getContext:()=>ctx}),
    createRange:()=>({selectNodeContents(){},getClientRects:()=>[rect],
      setStart(text,index){this.ordinal=index;this.length=text.length;},setEnd(){},
      getBoundingClientRect(){
        const width=rect.width/this.length,left=width*this.ordinal;
        return {...rect,left,width,right:left+width};
      }})}};
  return {stage,style,run,events,get paints(){return paints;}};
}

test('a solid square has one particle per equal-area cell and no uncovered interior at the cell radius',()=>{
  const f=fixture(()=>255),sample=createImprint(f.stage);
  for(const side of [4,9,16]){
    const n=side*side,{points,status}=sample(f.run,n,inkProfile,1,31);
    assert.equal(status,1);
    const cells=new Set();
    for(let i=0;i<n;i++){
      const [x,y,alpha]=points.subarray(4*i,4*i+3);
      const u=x*side,v=y*side,l=Math.floor(u),t=Math.floor(v);
      assert.equal(alpha,1);
      assert.ok(l>=0&&l<side&&t>=0&&t<side);
      // The farthest corner of the assigned cell bounds every interior point.
      const radius=Math.hypot(Math.max(u-l,l+1-u),Math.max(v-t,t+1-v));
      assert.ok(radius<Math.SQRT1_2+2e-6);
      cells.add(l+t*side);
    }
    assert.equal(cells.size,n);
  }
});

test('band centroids avoid inter-stroke white space and retain grapheme quotas across field sizes',()=>{
  const f=fixture(),sample=createImprint(f.stage);
  f.run.textContent='A B';
  const get=side=>sample(f.run,64,inkProfile,1,side);
  const image=get(129);
  assert.equal(image.status,1);assert.equal(image.clusters,3);
  assert.equal(image.points.length,256);
  assert.equal(image.grid.length,129**2);
  for(let k=0;k<64;k++){
    const [x,y,alpha,ordinal]=image.points.subarray(4*k,4*k+4);
    assert.equal(ordinal,k<32?0:2);
    assert.ok(k<32?x<.25:x>=.75);
    assert.equal(alpha,1);
    // The centroid of each pair of thin horizontal lines is white.
    // Every assigned particle must return to an inked cell.
    assert.equal(Math.floor(y*64)%2,1);
  }
  assert.ok(image.grid[3*129+5]>0);
  assert.ok(image.grid[5*129+5]<0);
  assert.ok(image.grid[3*129+64]<0);
  const small=get(21);
  assert.equal(small.grid.length,21**2);
  assert.ok(!small.cached);
  assert.deepEqual(small.points,image.points);
  assert.deepEqual(small.profile,image.profile);
  const again=get(129);
  assert.equal(again.cached,true);
  assert.deepEqual(again.grid,image.grid);
  assert.equal(f.paints,2);
  const profileOnly=get(undefined);
  assert.equal(profileOnly.grid,undefined);
  assert.ok(!profileOnly.cached);
  assert.equal(f.paints,3);
  f.style.fontWeight='700';
  assert.ok(!get(129).cached);
  assert.equal(f.paints,4);
});

const code=['ink-match','ink-motion','ink-warm','imprint-view'].map(name=>
  readFileSync(new URL('../runtime/'+name+'.js',import.meta.url),'utf8').replace(/^export /gm,'')
).join('\n');
const mount=new Function('createImprint','inkProfile','writeInkField',code+'\nreturn mountImprintView;')(
  createImprint,inkProfile,writeInkField);

test('view publishes field revisions only on retarget, invalidation and restore, including interrupted morphs',()=>{
  for(const options of ['','morph 1s','morph 1s profile']){
    const text=`imprint ink[64] from "copy.run" ${options} field 17
presentation {chapters:[{id:"c",title:"C",nodes:[{id:"copy",kind:"text",rich:[{id:"run",text:"A"}]}]}]}`;
    const {meta}=compile(mem,{...src(text),portable:true});
    const {addresses:a,field:n}=meta.imprints[0];
    const f32=new Float32Array(meta.stateRange[0]/4),i32=new Int32Array(f32.buffer);
    const data=f32.subarray(a.field/4,a.field/4+4*n*n);
    const f=fixture(),owner={querySelector:()=>f.run};
    let present=true,now=0;
    const ui={frame(){},api:{diagnose:()=>[]},layout:{node:()=>present?owner:null,bind:()=>f.run.textContent}};
    const prog={meta,f32,i32,X:{view(){}},story:{generation:1,notify(){},clock:()=>({simulation:now})}};
    mount(f.stage,prog,ui);
    const view=(letter,t,revision,status=1)=>{
      f.run.textContent=letter;now=t;
      prog.X.view();
      assert.equal(i32[a.status/4],status);
      assert.equal(ui.api.imprint('ink').field,n);
      assert.equal(prog.inkVersions.get(a.field),revision);
      if(status!==1)assert.ok(data.every(x=>x===0));
      else{
        assert.equal(data[4*(8*n+3)+3],letter==='A'?1:0);
        assert.equal(data[4*(8*n+13)+3],letter==='B'?1:0);
      }
    };
    view('A',0,1);
    const initial=data.slice();
    view('A',0,1);
    view('B',.1,2);
    view('B',.35,2);
    if(a.progress)assert.equal(f32[a.progress/4],.25);
    view('A',.4,3);
    view('A',.7,3);
    assert.deepEqual(data,initial);
    assert.equal(f.paints,2);
    if(a.profile)assert.equal(ui.api.imprint('ink').cacheHits,1);
    prog.story.generation++;
    view('A',0,4);
    assert.equal(f.paints,3);
    if(a.progress)assert.equal(f32[a.progress/4],1);
    f.events.loadingdone();
    view('A',0,5);
    assert.equal(f.paints,4);
    f.style.visibility='hidden';
    view('A',0,6,-1);
    view('A',0,6,-1);
    f.style.visibility='visible';
    view('A',0,7);
    assert.deepEqual(data,initial);
    present=false;
    view('A',0,8,0);
    view('A',1,8,0);
    present=true;
    view('A',1,9);
    view('?',1,10,-1);
    view('B',1,11);
    assert.equal(prog.inkVersions.size,1);
  }
});
