import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {diagnose,mem,src} from './util.mjs';
import {createImprint} from '../runtime/imprint.js';
import {inkProfile} from '../runtime/ink-profile.js';

const scene=(options='profile',code='')=>`imprint dots[4] from "copy.shape" ${options}
presentation {chapters:[{id:"c",title:"C",nodes:[{id:"copy",kind:"text",rich:[{id:"shape",text:"形"}]}]}]}
${code}`;
function build(options,code='',release=false){
  const c=compile(mem,{portable:true,verify:validate,release,...src(scene(options,code))});
  assert.deepEqual(c.diags.json(),[]);
  return c;
}

test('profile is an opt-in, read-only vec4 stream with the original count and view lifetime',()=>{
  const c=build('fit morph 480ms profile','uniform x:vec4=vec4(0.0)\non view(_a){x=dots_profile[2]}');
  const [b]=c.meta.imprints,a=b.addresses;
  assert.ok(b.profile&&b.morph&&b.placement);
  assert.ok(a.profile>=a.points+16*b.count&&a.profile+16*b.count<=c.meta.stateRange[0]);
  const p=instantiate(c);p.init();
  const initial=p.hash();
  const data=[-.5,.25,.125,.0625];
  p.f32.set(data,(a.profile>>2)+8);
  p.view(0,1920,1080);
  const offset=c.prog.uniforms.find(u=>u.name==='x').addr>>2;
  assert.deepEqual([...p.f32.subarray(offset,offset+4)],data);
  assert.equal(p.hash(),initial);
  for(const [opts,code,id] of [
    ['profile','on view(_a){dots_profile[1]=vec4(1.0)}','E0226'],
    ['profile','on tick(_a){let _p=dots_profile[1]}','E0240'],
    ['profile','on view(_a){let _p=dots_profile[4]}','E0216'],
    ['profile profile','','E0110'],['fit profile morph 60ms','','E0110'],
    ['','on view(_a){let _p=dots_profile[1]}','E0206'],
    ['profile','state dots_profile:i32=0','E0202']
  ]){
    const ds=diagnose(scene(opts,code));
    assert.ok(ds.some(d=>d.code===id),JSON.stringify(ds));
  }
});

test('offline pages ship the profile kernel and restore getter only when used',()=>{
  for(const release of [true,false])for(const options of ['','morph 1s','profile','fit morph 1s profile']){
    const c=build(options,'',release),withProfile=options.endsWith('profile');
    const html=webPage(c);
    assert.equal((html.match(/function inkProfile\(/g)||[]).length,Number(withProfile));
    assert.equal(html.includes('profileScale('),withProfile);
    assert.equal(html.includes('get generation()'),withProfile||options.includes('morph'));
    assert.ok(!html.includes('inkprofile:'));
    const input=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    const check=spawnSync(process.execPath,['--check','--input-type=module'],{input,encoding:'utf8'});
    assert.equal(check.status,0,check.stderr.slice(-300));
  }
});

function fixture(){
  const style={visibility:'visible',writingMode:'horizontal-tb',direction:'ltr',textTransform:'none',
    fontVariantCaps:'normal',fontStretch:'normal',fontVariantNumeric:'normal',fontFeatureSettings:'normal',
    fontVariationSettings:'normal',perspective:'none',transform:'none',letterSpacing:'normal',fontSize:'4px',
    fontStyle:'normal',fontWeight:'500',fontFamily:'sans-serif'};
  const rect={left:0,top:0,right:4,width:4,height:4};
  const el={getBoundingClientRect:()=>rect,textContent:'A',isConnected:true,namespaceURI:'http://www.w3.org/1999/xhtml',
    childNodes:[{}],firstChild:{nodeType:3,length:1,data:'A'},closest:()=>null};
  const canvas={getContext:()=>({setTransform(){},clearRect(){},measureText:()=>({fontBoundingBoxAscent:3}),
    fillText(){},getImageData:(_x,_y,w,h)=>({data:new Uint8ClampedArray(4*w*h).fill(255)})})};
  const glyph={...rect};
  const stage={contains:()=>true,getBoundingClientRect:()=>rect,ownerDocument:{defaultView:{Intl,getComputedStyle:()=>style},
    createRange:()=>({selectNodeContents(){},getClientRects:()=>[rect],setStart(){},setEnd(){},getBoundingClientRect:()=>glyph}),
    createElement:()=>canvas}};
  return {sample:createImprint(stage),el,canvas,rect,glyph,stage,style};
}

test('profile uses the sampled RGBA mask, bounded supersampling and a shared point order',()=>{
  const {sample,el,canvas,rect,glyph}=fixture();
  const plain=sample(el,256);
  assert.equal(plain.status,1);
  assert.deepEqual([canvas.width,canvas.height],[16,16]);
  assert.ok(!('profile' in plain));
  const ink=sample(el,256,inkProfile);
  assert.equal(ink.status,1);
  assert.deepEqual([canvas.width,canvas.height],[128,128]);
  assert.equal(ink.profile.length,ink.points.length);
  assert.ok(ink.profile.every(Number.isFinite));
  for(let i=0;i<ink.profile.length;i+=4){
    const [x,y]=ink.points.subarray(i,i+2);
    assert.ok(Math.abs(ink.profile[i+2]-Math.min(x,1-x,y,1-y))<1/128);
    assert.equal(ink.profile[i+3],1/16);
  }
  const bad=sample(el,256,()=>new Float32Array(4));
  assert.equal(bad.status,-3);
  assert.ok(bad.points.every(x=>x===0));
  canvas.getContext=()=>null;
  for(const [width,height] of [[1234.56,654.32],[12000.7,2.2]]){
    Object.assign(rect,{width,height,right:width});
    Object.assign(glyph,rect);
    sample(el,180000,inkProfile);
    assert.ok(canvas.width>=width&&canvas.height>=height);
    assert.ok(canvas.width<=16384&&canvas.height<=16384&&canvas.width*canvas.height<=8388608);
  }
});

test('profile cache enforces byte and entry limits, excludes failures and checks measured glyph geometry',()=>{
  const {sample,el,glyph,style}=fixture();
  function get(ch,n=2){
    el.textContent=el.firstChild.data=ch;
    const out=sample(el,n,inkProfile,1);
    assert.equal(out.status,1);
    return !!out.cached;
  }
  const key=i=>String.fromCharCode(0x4e00+i);
  for(let i=0;i<64;i++)assert.equal(get(key(i)),false);
  assert.ok(get(key(0)));
  assert.ok(!get(key(64)));
  assert.ok(get(key(0)));
  assert.ok(!get(key(1)));
  glyph.left=.5;
  assert.ok(!get(key(0)));
  style.fontKerning='none';
  assert.ok(!get(key(0)));
  assert.ok(get(key(0)));
  // One raw pair fits in 8 MiB, two do not. Oversized entries bypass.
  assert.ok(!get('1',133000));
  assert.ok(get('1',133000));
  assert.ok(!get('2',133000));
  assert.ok(!get('1',133000));
  assert.ok(!get('3',262144));
  assert.ok(!get('3',262144));
  assert.ok(get('1',133000));
  el.isConnected=false;
  assert.equal(sample(el,133000,inkProfile,1).status,-1);
  el.isConnected=true;
  assert.equal(sample(el,2,()=>null,1).status,-3);
  assert.ok(!get('1'));
});

// Exercise the same shared lexical scope as a packed offline page.
const runtime=['ink-match.js','ink-motion.js','imprint-view.js'].map(name=>
  readFileSync(new URL('../runtime/'+name,import.meta.url),'utf8').replace(/^export /gm,'')
).join('\n');
const hooks=sample=>new Function('createImprint','inkProfile',runtime+'\nreturn {inkMotion,mountImprintView};')(()=>sample,inkProfile);

test('matching, interrupted motion and profile-only changes follow the same smoothstep',()=>{
  const points=new Float32Array(8),profile=new Float32Array(8);
  const m=hooks().inkMotion(points,2,()=>{},profile);
  const a={status:1,points:Float32Array.of(.125,.25,.5,0,.75,.875,1,1),profile:Float32Array.of(1,2,3,4,5,6,7,8)};
  const b={status:1,points:Float32Array.of(.25,.25,.25,0,.625,.75,1,1),profile:Float32Array.of(16,18,20,22,8,10,12,14)};
  m.retarget(a,6,'甲乙',2);
  m.retarget(b,8,'乙甲',2);
  assert.deepEqual(profile,a.profile);
  const end=Float32Array.of(8,10,12,14,16,18,20,22);
  m.advance(8.5);
  const visible=a.profile.map((v,i)=>v+.15625*(end[i]-v));
  assert.deepEqual(profile,visible);
  m.retarget(a,8.5,'甲乙',2);
  assert.deepEqual(profile,visible);
  m.advance(9.5);
  assert.deepEqual(profile,visible.map((v,i)=>(v+a.profile[i])/2));
  m.advance(10.5);
  assert.deepEqual(profile,a.profile);
  m.retarget({...a,profile:end},11,'甲乙',2);
  assert.equal(m.info().progress,0);
  m.advance(13);
  assert.deepEqual(profile,end);
  m.reset();
  assert.ok(profile.every(x=>x===0));
});

test('view clears missing and invalid samples, re-reads on restore and caches unchanged text',()=>{
  for(const options of ['profile','morph 1s profile']){
    const {meta}=build(options),[b]=meta.imprints;
    const f32=new Float32Array(meta.stateRange[0]/4),i32=new Int32Array(f32.buffer);
    const at=b.addresses.profile/4,profile=f32.subarray(at,at+4*b.count);
    const rect=()=>({left:0,top:0,width:100,height:32});
    const stage={getBoundingClientRect:rect,ownerDocument:{defaultView:{getComputedStyle:()=>({font:'serif'})}}};
    const run={textContent:'A',getBoundingClientRect:rect},owner={querySelector:()=>run};
    let visible=true,reads=0;
    const ui={api:{diagnose:()=>[]},layout:{node:()=>visible?owner:null,bind:()=>run.textContent},frame(){}};
    const prog={meta,f32,i32,X:{view(){}},story:{notify(){},generation:1,clock:()=>({simulation:0})}};
    hooks((el,count,attribute)=>{
      assert.equal(attribute,inkProfile);
      reads++;
      const points=new Float32Array(4*count);
      if(el.textContent==='?')return {status:-1,points};
      return {status:1,clusters:1,points,profile:new Float32Array(4*count).fill(reads)};
    }).mountImprintView(stage,prog,ui);
    function check(value){
      prog.X.view();
      assert.ok(profile.every(v=>v===value));
    }
    check(1);check(1);assert.equal(reads,1);
    prog.story.generation++;check(2);
    run.textContent='?';check(0);
    assert.equal(ui.api.imprint('dots').status,-1);
    run.textContent='B';check(4);
    visible=false;check(0);
    visible=true;check(5);
  }
});

test('cache hits replay raw ink through the same interrupted assignments and restore rules',()=>{
  const {meta}=build('morph 1s profile'),[b]=meta.imprints;
  function replay(cache){
    const {sample,el,style,stage,canvas}=fixture(),events={};
    let now=0,run=el,owner={querySelector:()=>run};
    stage.ownerDocument.fonts={addEventListener(type,fn){events[type]=fn;}};
    const ctx=canvas.getContext();
    let paints=0;
    ctx.getImageData=(_x,_y,w,h)=>{
      paints++;
      const data=new Uint8ClampedArray(4*w*h);
      for(let i=0;i<w*h;i++)if(run.textContent==='1'?i%w<w/3:i%w>w/2)data[4*i+3]=255;
      return {data};
    };
    canvas.getContext=()=>ctx;
    const f32=new Float32Array(meta.stateRange[0]/4),i32=new Int32Array(f32.buffer);
    const ui={api:{diagnose:()=>[]},layout:{node:()=>owner,bind:()=>run.textContent},frame(){}};
    const prog={meta,f32,i32,X:{view(){}},story:{notify(){},generation:1,clock:()=>({simulation:now})}};
    hooks(cache?sample:(el,n,fn)=>sample(el,n,fn)).mountImprintView(stage,prog,ui);
    const frames=[];
    function frame(text,time){
      run.textContent=run.firstChild.data=text;now=time;
      prog.X.view();
      frames.push(f32.slice());
    }
    frame('1',0);frame('2',.25);frame('1',.5);frame('1',.75);frame('2',1.25);frame('2',2.25);
    assert.equal(paints,cache?2:4);
    const misses=paints;
    prog.story.generation++;
    frame('2',0);
    run={...el};frame('2',0);
    owner={querySelector:()=>run};frame('2',0);
    style.fontWeight='700';frame('2',0);
    events.loadingdone();frame('2',0);
    assert.equal(paints,misses+5);
    assert.equal(ui.api.imprint('dots').cacheHits,cache?2:0);
    return frames;
  }
  assert.deepEqual(replay(true),replay(false));
});
