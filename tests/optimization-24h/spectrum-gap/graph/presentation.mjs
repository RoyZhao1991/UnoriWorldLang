// A separate external benchmark. Independent controls and solvers, explicit
// shared visual specification. No workload or logic enters a WL runtime.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {compile} from './ref/src/compile.mjs';
import {webPage} from './ref/src/web.mjs';
import {validate} from './ref/verify/index.mjs';
import {mem,src} from './ref/tests/util.mjs';
import {logs} from './ref/tests/optimization-24h/trials/records.mjs';
import {drafts,sha,digest} from './ref/tests/optimization-24h/trials/replay.mjs';
import {controls} from './ref/tests/orbit-edit/first/three/controls.mjs';
import {connect,drive} from './ref/tests/orbit-edit/first/three/drive.mjs';
import {three} from './ref/tests/orbit-edit/first/three/three.mjs';
import {babylon} from './ref/tests/orbit-peer/babylon.mjs';
import {observe,resources} from './ref/tests/orbit-peer/observe.mjs';
import {observeWork} from './ref/tests/mesh-relief/build.mjs';
const [wl,t]=drafts(logs()).filter(x=>x.id==='04');
assert.ok(wl.submitted&&t.submitted&&wl.side==='world'&&t.side==='three');
for(const n of ['controls.mjs','drive.mjs','three.mjs','gallery.wgsl']){
 assert.equal(t.files[n],readFileSync('./ref/tests/orbit-edit/first/three/'+n,'utf8'),n);
}
const source=wl.files['main.wl'];
const compiled=compile(mem,{...src(source),portable:true,verify:validate});
assert.deepEqual(compiled.diags.json(),[]);
assert.ok(compiled.proof.ok&&!compiled.meta.universe.adaptive);
const body=webPage(compiled);
const optics=t.files['gallery.wgsl'];
assert.equal(optics,readFileSync('./ref/tests/equation-orbit/shared.wgsl','utf8'));
export const meta={base:'4fd4459b586396f448fcf64d5dc46704d5749d26',world:wl.sourceSHA256,three:t.sourceSHA256,
 wgsl:sha(compiled.wgsl),wasm:sha(compiled.wasm),optics:sha(optics)};

function threeDriver(app,controls,connect,drive){
 const scene=connect(app,drive),tick=controls();
 let steps=0;const samples=[];
 return code=>{
  const pose=tick(code);
  scene.draw(pose);
  const [,,,,live,,k]=pose,value=Math.fround((1+k)/scene.motion[1]);
  const changed=!!live&&++steps%6===0;
  if(changed){samples.push(value);if(samples.length>16)samples.shift();}
  return {pose,motion:scene.motion,steps,samples,changed,value};
 };
}

function babylonDriver(app){
 const f=Math.fround,pi=f(Math.PI),dt=f(1/60),epsilon=f(5e-7);
 let time=0,angle=0,height=f(.48),light=1,play=true,direction=1,k=.5,mode=false;
 let steps=0;
 const slots=new Float32Array(16),motion=new Array(5),sampleView=[],params=new Float32Array(4);
 function solve(){
  const laps=f(time/pi),u=f(laps-2*Math.floor(f(laps+1)*.5)),y=f(f(1+k)*u);
  let x=u;
  for(let iteration=0;iteration<=8;iteration++){
   const xx=f(x*x);
   const factor=f(1+f(k*(mode?f(xx*xx):xx)));
   const gradient=mode?f(f(x*4)*xx):f(x*2);
   const derivative=f(factor+f(x*f(k*gradient)));
   const error=f(f(x*factor)-y),correction=f(error/derivative);
   if(Math.abs(error)<=epsilon&&Math.abs(correction)<=epsilon){
    motion[0]=f(time+f(pi*f(x-u)));motion[1]=derivative;motion[2]=error;motion[3]=0;motion[4]=iteration;
    return;
   }
   x=f(x-correction);
  }
  throw Error('Non-converged drive');
 }
 return code=>{
  switch(code){
   case 'Space':play=!play;break;
   case 'KeyM':mode=!mode;break;
   case 'KeyL':light=1.25-light;break;
   case 'KeyR':direction=-direction;break;
   case 'KeyT':height=f(f(1.42)-height);break;
   case 'ArrowUp':k=Math.min(1,k+.125);break;
   case 'ArrowDown':k=Math.max(.125,k-.125);break;
   case 'ArrowLeft':angle-=.25;break;
   case 'ArrowRight':angle+=.25;break;
   case 'Digit0':k=.5;mode=false;break;
  }
  if(play){time=f(time+direction*dt);steps++;}
  solve();
  const value=f((1+k)/motion[1]),changed=play&&steps%6===0;
  if(changed){
    const total=steps/6;
    slots[(total-1)%16]=value;
    for(let i=Math.max(0,total-16),j=0;i<total;i++,j++)sampleView[j]=slots[i%16];
  }
  params.set([motion[0],angle,height,light]);
  app.draw(params);
  return {pose:[time,angle,height,light,+play,direction,k,+mode],motion,value,steps,samples:sampleView,changed};
 };
}

// The two outside engines use this same independently authored vector HUD.
// Units are 1280 x 720. Lengths, order and colours follow the visual brief.
function mount(app,controller){
 const svg=document.querySelector('svg'),pending=[];
 function put(name,attrs){
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);
  svg.append(node);return node;
 }
 const f=Math.fround;
 function color(hex,alpha=1){
  const rgb=hex.match(/../g).map(part=>{
   const x=parseInt(part,16)/255;
   return 255*f(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  });
  return 'rgba('+rgb.join(',')+','+f(alpha)+')';
 }
 const gold=color('ffcd83'),ink=color('f5f9ff'),panel=color('081827',.85);
 const rect=(x,y,width,height)=>put('rect',{x,y,width,height,rx:8,fill:panel});
 function label(x,y,size,fill=ink,s='',anchor='start'){
  const e=put('text',{x,y,'font-size':size,fill,'text-anchor':anchor});
  e.textContent=s;
  return value=>{if(e.textContent!==value)e.textContent=value;};
 }
 rect(28,26,444,52);
 const law=label(46,40,20,gold),status=label(106,40,20),meter=label(174,40,20);
 rect(28,646,432,46);
 label(46,659,17,ink,'M  切换规律     ↑↓  刚度     空格  暂停或继续     0  复位');
 rect(976,536,276,156);
 const ratio=label(994,550,19,gold);
 for(let i=0;i<3;i++)label(1008,662-40*i,15,ink,String(i),'end');
 put('line',{x1:1020,x2:1230,y1:630,y2:630,'stroke-width':1,stroke:color('90acc2',.6),fill:'none'});
 const lines=[];let marker;
 function plot(samples){
  let x,y;
  for(let i=0;i<samples.length;i++){
   const X=1230-14*(samples.length-1-i),Y=f(670-f(40*samples[i]));
   if(i){
    let e=lines[i-1];
    if(!e){
      e=put('line',{'stroke-width':2.5,stroke:gold,fill:'none'});
      lines.push(e);
      if(marker)svg.insertBefore(e,marker);
    }
    for(const [key,val]of [['x1',x],['y1',y],['x2',X],['y2',Y]])e.setAttribute(key,val);
   }
   x=X;y=Y;
  }
  marker??=put('rect',{x:1226,rx:4,width:8,height:8,fill:ink});
  marker.setAttribute('y',f(y-4));
 }
 addEventListener('keydown',e=>{
  if(!e.repeat)pending.push(e.code);
  if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault();
 });
 let last;
 function step(){
  const v=controller(pending.shift()||'');
  const {pose,motion,changed,samples,value}=v;
  law(pose[7]?'五次':'三次');status(pose[4]?'运行':'暂停');
  meter('k = '+pose[6].toFixed(3)+'     θ = '+motion[0].toFixed(3)+' rad');
  ratio('传动比   '+value.toFixed(3));
  if(changed)plot(samples);
  last=v;
 }
 globalThis.start={app,step,get last(){return last;}};
}

function watch(){
 const saved=GPUAdapter.prototype.requestDevice;
 GPUAdapter.prototype.requestDevice=async function(...args){
  const d=await saved.apply(this,args);
  const {vendor,architecture,description,isFallbackAdapter}=this.info;
  globalThis.adapter={vendor,architecture,description,isFallbackAdapter,features:[...d.features]};
  return d;
 };
 globalThis.keyboard=[];
 for(const evt of ['keydown','keyup'])addEventListener(evt,e=>keyboard.push([evt,e.code,e.isTrusted]),true);
}

export function pages(w,quality=true){
 const addition=quality?'<script>'+[resources,observe,observeWork,watch].map(fn=>'('+fn+')();').join('')+'</script>':'';
 const result={world:body.replace('<head>',()=>'<head>'+addition)};
 for(const [name,render]of Object.entries({three,babylon})){
  const driver=name==='three'?'('+threeDriver+')(scene,'+controls+','+connect+','+drive+')':'('+babylonDriver+')(scene)';
  result[name]=`<!doctype html><html lang="en"><head><meta charset="utf-8">${addition}
  <style>
  html,body{margin:0;background:#050608;overflow:hidden;height:100%;font:15px/1.5 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
  canvas,svg{position:absolute;inset:0;width:100%;height:100%}
  svg{pointer-events:none;stroke-linecap:round;font-weight:500}
  text{dominant-baseline:text-before-edge;white-space:pre;text-rendering:geometricPrecision}
  </style></head><body><canvas width="${w}" height="${w*9/16}"></canvas><svg id="hud" viewBox="0 0 1280 720" preserveAspectRatio="none"></svg>
  <script type="module">
  const scene=await (${render})(${w},${w*9/16},${JSON.stringify(optics)});
  (${mount})(scene,${driver});
  </script></body></html>`;
 }
 return result;
}
export {threeDriver,babylonDriver,compiled};
