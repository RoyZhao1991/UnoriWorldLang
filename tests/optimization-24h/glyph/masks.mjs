// A deliberately adversarial raster. Font metrics are identical even when
// one sub-threshold pixel changes, or a whole glyph is substituted.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const source=['ink-profile','ink-field','ink-match','imprint'].map(name=>
  readFileSync(join(root,'next/runtime/'+name+'.js'),'utf8').replace(/^export /gm,'')).join('\n');
const {createImprint,inkProfile}=Function(source+';return {createImprint,inkProfile};')();
const style={visibility:'visible',writingMode:'horizontal-tb',direction:'ltr',textTransform:'none',
  fontVariantCaps:'normal',fontStretch:'normal',fontVariantNumeric:'normal',fontFeatureSettings:'normal',
  fontVariationSettings:'normal',perspective:'none',transform:'none',letterSpacing:'normal',fontSize:'14px',
  fontStyle:'normal',fontWeight:'500',fontFamily:'"Shared"'};
const box={left:0,top:0,width:20,height:26,right:20},cell={...box};
const run={getBoundingClientRect:()=>box,textContent:'形',isConnected:true,namespaceURI:'http://www.w3.org/1999/xhtml',
  childNodes:[{}],firstChild:{nodeType:3,length:1,data:'形'},closest:()=>null};
let alpha=1,substitute=false,channel=0,paint=0;
const ctx={setTransform(){},clearRect(){},measureText:()=>({fontBoundingBoxAscent:12}),fillText(){},
  getImageData(_x,_y,w,h){
    paint++;
    const heavy=this.font.includes(' 550 ');
    const bytes=new Uint8ClampedArray(4*w*h);
    for(let i=0;i<w*h;i++){
      const x=i%w;
      bytes[4*i]=channel;
      bytes[4*i+3]=i===0?alpha:(x>w*.25&&x<w*(heavy ? .82 : .64))!==substitute?255:0;
    }
    return {data:bytes};
  }};
const canvas={getContext:()=>ctx};
const stage={contains:()=>true,getBoundingClientRect:()=>box,ownerDocument:{
  defaultView:{Intl,getComputedStyle:()=>style},createElement:()=>canvas,
  createRange:()=>({selectNodeContents(){},getClientRects:()=>[box],setStart(){},setEnd(){},getBoundingClientRect:()=>cell})}};
const face=(weight='500',owner='copy.title',epoch=1)=>({font:style.fontFamily,weight,owner,epoch:[epoch,0]});
const a=face(),b=face('550');
let pending,jobs=0;
const warm={
  run(job,assemble,bands,profile,expand){
    jobs++;
    const {key,count,side,width,height,w,h,ink,mask,clusters}=job;
    const out={width,height,clusters,status:-3,points:new Float32Array(count*4)};
    assemble(mask,w,h,width,ink,count,out,side,profile,bands,!!job.face);
    assert.equal(out.status,1);
    const field=new Float32Array(side*side*4);
    expand(field,out.grid,side,width/height);
    pending={key,out,field};
  },
  take(key){
    if(key!==pending?.key)return;
    const hit=pending;pending=null;return hit;
  }
};
const sample=createImprint(stage,warm);
let scope=0,checked=0;
const render=(form,expected='miss',count=128,side=64)=>{
  style.fontWeight=form.weight;
  const got=sample(run,count,inkProfile,++scope,side,undefined,form);
  const fresh=createImprint(stage)(run,count,inkProfile,undefined,side);
  assert.equal(got.status,1);
  assert.equal(got.cached?'hit':got.preparedField?'warm':'miss',expected);
  for(const k of ['status','clusters','width','height','points','profile','grid'])assert.deepEqual(got[k],fresh[k]);
  checked++;
  return got;
};
const initial=render(a);
channel=209;
render(a,'hit'); // RGB is intentionally outside the scalar coverage contract.
sample(run,128,inkProfile,scope,64,undefined,{...b,predict:true});
assert.equal(jobs,1);
const other=render(b,'warm');
assert.notDeepEqual(other.grid,initial.grid);
render(a,'hit');
render(b,'hit');
render(face('550','copy.subtitle'));
render(face('550','copy.title',2));
cell.right-=.125;
render(b);
cell.right+=.125;
render(b,'hit');
render(b,'miss',127);
render(b,'miss',128,32);
for(const v of [0,1,2,126,127,128,129,254,255]){
  alpha=v;
  render(a);
  render(a,'hit');
}
substitute=true;
render(a);
render(a,'hit');
const third=face('550','copy.other');
sample(run,128,inkProfile,scope,64,undefined,{...third,predict:true});
assert.equal(jobs,2);
alpha=254;
render(third); // The worker measured 255, the real run now has 254.
render(third,'hit');
const count=paint;
sample(run,128,inkProfile,undefined,64,undefined,a);
assert.equal(paint,count+1);
console.log({checked,paint,jobs});
