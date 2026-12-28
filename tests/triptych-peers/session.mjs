import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import assert from 'node:assert/strict';
import {launch} from '../browser.mjs';
import {observe,resources} from '../orbit-peer/observe.mjs';
import {digest} from '../scatter-beam.mjs';
import {start,world,peer,capture} from './client.mjs';

const engines=readFileSync(new URL('engines.mjs',import.meta.url),'utf8');
const probe='('+resources+')();('+observe+')()';
const script=({header:{w,h}},id)=>'<!doctype html><canvas width="'+w+'" height="'+h+'"></canvas>'+
  '<script type=module>import {'+id+'} from "/engines.mjs"; import build from "/builder.mjs";'+
  'window.init=async()=>('+peer+')('+id+',build,await (await fetch("/spec")).json());</script>';
const install='('+start+')';
export function header(b){
  return {...b.header,adapters:digest(engines),pages:['babylon','three'].map(id=>digest(script(b,id))),
    probe:digest(probe+capture.toString()),start:digest(world.toString()+install)};
}

export async function visit(b,order,check,cb){
  const modules=resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules');
  for(const [name,version] of [['three','0.180.0'],['@babylonjs/core','8.30.0']])
    assert.equal(JSON.parse(readFileSync(join(modules,name,'package.json'))).version,version);
  const {w,h,phases}=b.header;
  const spec=JSON.stringify(b.spec);
  const server=createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    const send=(type,value)=>{res.setHeader('Content-Type',type);res.end(value);};
    if(path==='world')return send('text/html;charset=utf-8',b.html);
    if(path==='babylon'||path==='three')return send('text/html;charset=utf-8',script(b,path));
    if(path==='spec')return send('application/json',spec);
    if(path==='engines.mjs')return send('application/javascript',engines);
    if(path==='builder.mjs')return send('application/javascript','export default '+b.builder+';');
    const file=resolve(modules,path);
    if(file.startsWith(modules+sep)&&/^(three|@babylonjs\/core)\/.*\.js$/.test(path)){
      try{return send('application/javascript',readFileSync(file));}catch{}
    }
    res.writeHead(204);res.end();
  });
  const browser=await launch({width:w,height:h,developer:false});
  try{
    await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
    const base='http://127.0.0.1:'+server.address().port+'/';
    for(const id of order){
      const p=await browser.page('about:blank');
      try{
        if(check)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:probe});
        const begin=performance.now();
        await p.cdp('Page.navigate',{url:base+id+'?manual=1&quality=native&size='+w+'x'+h});
        if(id==='world'){
          await p.ready(90000);
          await p.ev('globalThis.world=('+world+');true');
        }else assert.ok(await p.until('!!globalThis.init',30000));
        const setup=await p.ev(install+'('+JSON.stringify(phases)+','+check+')',120000);
        setup.navigationThroughWarmupMs=performance.now()-begin;
        await cb(id,setup,p);
        assert.deepEqual(p.errors(),[]);
      }catch(e){console.error(id,p.log.slice(-8));throw e;}
      finally{await p.close();}
    }
  }finally{server.close();await browser.close();}
}
export async function quality(b){
  const {w,h,phases}=b.header,results={};
  await visit(b,['world','babylon','three'],true,async(id,setup,p)=>{
    const frames=[];
    for(const v of phases){
      const f=await p.ev('('+capture+')('+v+','+w+','+h+')',120000);
      frames.push(f);
      console.log(id,v,f.output.histogram,f.output.hdr32.slice(0,10),f.output.image.hdr.slice(0,10),
        f.output.image.rgba.slice(0,10),f.trace.dispatches.length,f.trace.draws);
    }
    results[id]={setup,frames};
  });
  return {header:header(b),utc:new Date().toISOString(),compileMs:b.compileMs,results};
}
