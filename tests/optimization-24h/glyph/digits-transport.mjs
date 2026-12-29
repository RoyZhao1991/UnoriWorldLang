// Run the real serialised worker functions over deterministic test rasters.
// Real DOM glyphs and WebGPU are checked separately. Here each handoff and
// detachment, interrupt, cache reuse and stale generation can be asserted.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const twoWay=process.argv.includes('--two-way'),gated=process.argv.includes('--gated');
function read(id){
  const files=['ink-profile','ink-match','ink-motion','ink-field','imprint','ink-warm'];
  const source=files.map(name=>readFileSync(join(root,id,'runtime/'+name+'.js'),'utf8').replace(/^export /gm,'')).join('\n');
  return Function(source+';return {inkProfile,inkMotion,writeInkField,createImprint,inkLookahead};')();
}
const next=read('next'),base=read('base');
const style={visibility:'visible',writingMode:'horizontal-tb',direction:'ltr',textTransform:'none',
  fontVariantCaps:'normal',fontStretch:'normal',fontVariantNumeric:'tabular-nums',fontFeatureSettings:'normal',
  fontVariationSettings:'normal',perspective:'none',transform:'none',letterSpacing:'normal',fontSize:'14px',
  fontStyle:'normal',fontWeight:'500',fontFamily:'"Shared"'};
const box={left:0,top:0,width:20,height:26,right:20},cell={...box};
const run={getBoundingClientRect:()=>box,textContent:'21',isConnected:true,namespaceURI:'http://www.w3.org/1999/xhtml',
  childNodes:[{}],firstChild:{nodeType:3,length:2,data:'21'},closest:()=>null};
let tokens=[],changed=false;
const ctx={setTransform(){},clearRect(){tokens=[];},measureText:()=>({fontBoundingBoxAscent:12,width:10}),
  fillText(word){tokens.push(Number(word));},
  getImageData(_x,_y,w,h){
    assert.equal(tokens.length,2);
    const bytes=new Uint8ClampedArray(4*w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=x*2/w,j=u<1?0:1,local=u-j,n=tokens[j];
      const a=local>.1&&local<.65+n*.02&&y>h*.15&&y<h*.85;
      bytes[4*(y*w+x)+3]=a?(x+y+n)%7?255:172:0;
    }
    if(changed)bytes[3]=1;
    return {data:bytes};
  }};
const stage={contains:()=>true,getBoundingClientRect:()=>box,ownerDocument:{
  defaultView:{Intl,getComputedStyle:()=>style},createElement:()=>({getContext:()=>ctx}),
  createRange:()=>({selectNodeContents(){},getClientRects:()=>[box],
    setStart(t,i){cell.left=i*10;},setEnd(t,i){cell.right=i*10;},getBoundingClientRect:()=>cell})}};
const dest=(payload,transfer)=>structuredClone(payload,{transfer});
let tasks=0,reused=0,terminated=0,plans=0,reversals=0,comparisons=0;
const host={
  requestIdleCallback(){throw Error('not scheduled by the test harness');},
  cancelIdleCallback(){},
  Blob:class{constructor(parts){this.value=parts.join('');}},
  URL:{createObjectURL:v=>v.value,revokeObjectURL(){}},
  Worker:class{
    constructor(code){
      const self=this.self={postMessage:(message,list)=>this.onmessage({data:dest(message,list)})};
      Function('self',code)(self);
    }
    postMessage(job,transfer){
      tasks++;if(job.scratch)reused++;
      const request=dest(job,transfer);
      assert.ok(transfer.every(b=>b.byteLength===0));
      this.self.onmessage({data:request});
    }
    terminate(){terminated++;}
  }
};
for(const count of [256,2048,12288]){
  const ctrl=new AbortController(),warm=next.inkLookahead(ctrl.signal,host);
  const sample=next.createImprint(stage,warm),side=64;
  const build=runtime=>{
    const points=new Float32Array(4*count),profile=points.slice(),motion=runtime.inkMotion(points,1,()=>{},profile);
    return {points,profile,motion,field:new Float32Array(4*side*side)};
  };
  const hot=build(next),cold=build(base);
  let prior,now=0,scope=1;
  function invoke(guess){
    return sample(run,count,next.inkProfile,scope,side,guess,...(gated?[null]:twoWay?[]:[hot.motion.endpoint]),prior);
  }
  function render(text,kind,elapsed=2){
    run.textContent=run.firstChild.data=text;
    now+=elapsed;
    const a=invoke(),b=base.createImprint(stage)(run,count,base.inkProfile,undefined,side);
    assert.equal(a.status,1);
    assert.equal(a.cached?'cache':a.preparedField?'warm':'fresh',kind);
    if(a.plan){plans++;if(a.cached)reversals++;}
    for(const k of ['status','clusters','width','height','points','profile','grid'])assert.deepEqual(a[k],b[k]);
    if(a.preparedField){hot.field.set(a.preparedField);warm.release(a.preparedField);}
    else next.writeInkField(hot.field,a.grid,side,a.width/a.height);
    base.writeInkField(cold.field,b.grid,side,b.width/b.height);
    assert.deepEqual(hot.field,cold.field);
    prior={text,key:a.cacheKey};
    hot.motion.retarget(a,now,text,a.width/a.height);cold.motion.retarget(b,now,text,b.width/b.height);
    for(const time of [now,now+.12]){
      for(const view of [hot,cold])view.motion.advance(time);
      assert.deepEqual(hot.points,cold.points);assert.deepEqual(hot.profile,cold.profile);
      assert.deepEqual(hot.motion.info(),cold.motion.info());comparisons++;
    }
  }
  changed=false;
  render('21','fresh');invoke('22');render('22','warm');
  invoke('23');render('23','warm');render('22','cache');
  render('21','cache',.2);render('22','cache');
  invoke('24');render('25','fresh');render('24','fresh');
  invoke('26');scope++;changed=true;
  hot.motion.reset();cold.motion.reset();
  render('26','fresh');invoke('27');render('27','warm');
  invoke('28');box.width=21;
  render('28','fresh');box.width=20;
  ctrl.abort();
}
assert.equal(terminated,3);assert.ok(plans>0&&reversals>0&&reused>0);
console.log({tasks,reused,plans,reversals,comparisons});
