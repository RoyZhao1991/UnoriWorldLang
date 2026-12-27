// A host-side compiler for a new, restricted vector view. This file is never in the player.
import {Worker,workerData,isMainThread,parentPort} from 'node:worker_threads';
import {resolve} from 'node:path';
import {compile,defaultRead} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
export function component(source){
  const name=resolve('component.wl');
  if(/^\s*(?:use|texture|mesh|presentation)\b/m.test(source))throw Error('Local component must be self contained');
  const c=compile(name,{portable:true,release:true,verify:validate,readFile:path=>{
    if(path===name)return source;
    if(!path.endsWith('/lib/rt.wl')&&!path.endsWith('/lib/core.wl'))throw Error('Unresolved component resource');
    return defaultRead(path);
  }});
  if(!c.proof?.ok)throw Error('IR check failed');
  return {module:Buffer.from(c.wasm).toString('base64'),certificates:c.proof.stats.certificates};
}
if(!isMainThread&&workerData?.kind==='component'){
  try{parentPort.postMessage(component(workerData.source));}
  catch(e){parentPort.postMessage({error:e.message});}
}
export function compileBackground(source,{signal}={}){
  return new Promise((ok,no)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{kind:'component',source},execArgv:[]});
    const cancel=()=>{w.terminate();no(Error('Cancelled'));};
    if(signal?.aborted)return cancel();
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,20000);
    w.on('exit',()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);});
    w.on('error',no);w.on('message',m=>m.error?no(Error(m.error)):ok(m));
  });
}
// Build a moving balance tree from the public measure paths. Coordinates, weighted
// edges, phase and node motion are all compiled from scratch, outside the page.
export function balanceGraph(nodes){
  if(!Array.isArray(nodes)||nodes.length<2||nodes.length>12)throw Error('Expected 2–12 metric nodes');
  const bindings={t:{path:'simulation',type:'f32'}};
  const input=[],vars=[],links=[],draw=[];
  for(const [i,n] of nodes.entries()){
    if(!/^[\p{L}\s·]{1,16}$/u.test(n.label)||!/^totals\.\w+$/.test(n.path)||(i&&(!Number.isInteger(n.parent)||n.parent<0||n.parent>=i)))throw Error('Invalid tree node');
    bindings['a'+i]={type:'f32',path:n.path};
    const left=i===0;
    const x=left?308:788,y=left?345:215+260*(i-1)/Math.max(1,nodes.length-2);
    input.push('input a'+i+':f32=0.0');
    vars.push('let p'+i+'=vec2('+x+'.0,'+Number(y).toFixed(2)+'+11.0*sin(1.4*t+'+i+'.7))');
    const r=left?'76.0':'28.0+40.0*sqrt(abs(a'+i+')/max(abs(a0),1.0))';
    vars.push('let r'+i+'='+r);
    if(!left){
      links.push('line(p'+n.parent+',p'+i+',max(1.0,abs(a'+i+')*16.0/max(1.0,abs(a0))),vec4(#27768a,1.0))');
      links.push('circle(mix(p'+n.parent+',p'+i+',fract(t*0.39+'+i+'.24)),5.4,vec4(#ffca8c,1.0))');
    }
    const col=i%2===1?'#ffca8c':'#86ead7';
    draw.push('circle(p'+i+',r'+i+',vec4('+col+',1.0))');
    draw.push('circle(p'+i+',max(1.0,r'+i+'-5.0),vec4(#0e3044,1.0))');
    draw.push('text(p'+i+'+vec2(0.0,-15.0),27.0,vec4('+col+',1.0),CENTER,"'+n.label+'")');
  }
  const source=['program "明细关系" {}','input t:f32=0.0',...input,'output count:i32=0','on tick(_dt){count='+nodes.length+'}','on view(_a){',
    'rect(vec2(40.0,66.0),vec2(1200.0,553.0),vec4(#071c2d,1.0),22.0)',
    'text(vec2(82.0,106.0),21.0,vec4(#c1e9f4,1.0),LEFT,"预算构成     /     连线宽度表示金额占比")',
    ...vars,...links,...draw,'}'].join('\n');
  return {name:'经营预算关系',source,bindings,tests:{count:nodes.length},labels:nodes.map((n,i)=>({path:n.path,x:i?883:256,y:i?215+260*(i-1)/Math.max(1,nodes.length-2):470,unit:'万元'}))};
}
