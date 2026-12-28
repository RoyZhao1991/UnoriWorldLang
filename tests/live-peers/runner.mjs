import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,sep,join} from 'node:path';
import {createServer} from 'node:http';
import {createCompute} from '../../runtime/compute.js';
import {launch} from '../browser.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {start} from './client.mjs';

export const adapters=readFileSync(new URL('../equation/solver-adapters/engines.mjs',import.meta.url),'utf8');

function serve({base,spec,targets,generate},modules,compare,capture){
  const plan=JSON.stringify(spec);
  return createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body);};
    if(Object.hasOwn(base.versions,path)){
      const runtime=path==='world'?createCompute.toString():'';
      return send('text/html;charset=utf-8','<!doctype html><canvas width="320" height="180"></canvas>'+
        '<script type=module>import {'+path+'} from "/engines.mjs";import build from "/builder.mjs";'+runtime+'\n'+
        'window.initLive=async check=>('+start+')('+path+',await (await fetch("/spec")).json(),'+
        (runtime?'createCompute':'null')+',build,check);</script>');
    }
    if(path==='spec')return send('application/json',plan);
    if(/^targets\/[0-2]$/.test(path))return send('application/octet-stream',targets[Number(path.at(-1))]);
    const dest=path.startsWith('output/')?capture:compare;
    if(req.method==='POST'&&dest&&/^(compare|output)\/[0-2]$/.test(path)){
      try{
        const chunks=[];let bytes=0;
        for await(const buf of req){
          bytes+=buf.length;
          if(bytes>(path.startsWith('output/')?spec.output:spec.inputs[0]).count*16)throw Error('Excess data');
          chunks.push(buf);
        }
        await dest(Number(path.at(-1)),Buffer.concat(chunks));
        res.writeHead(204);return res.end();
      }catch(e){console.error(e);res.writeHead(400);return res.end();}
    }
    if(path==='engines.mjs')return send('application/javascript',adapters);
    if(path==='builder.mjs')return send('application/javascript','export default '+generate+';');
    const file=resolve(modules,path);
    if(file.startsWith(modules+sep)&&/^(three|@babylonjs\/core)\/.*\.js$/.test(path)){
      try{return send('application/javascript',readFileSync(file));}catch{}
    }
    res.writeHead(404);res.end();
  });
}

export async function visit(fixture,order,check,compare,callback,capture){
  const modules=resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules');
  for(const [id,name] of [['babylon','@babylonjs/core'],['three','three']]){
    assert.equal(JSON.parse(readFileSync(join(modules,name,'package.json'))).version,fixture.base.versions[id]);
  }
  const server=serve(fixture,modules,compare,capture);
  const browser=await launch({width:320,height:180,developer:false});
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    const base='http://127.0.0.1:'+server.address().port+'/';
    for(const id of order){
      const p=await browser.page('about:blank');
      try{
        if(check)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+resources+')()'});
        const start=performance.now();
        await p.cdp('Page.navigate',{url:base+id});
        assert.ok(await p.until('!!window.initLive',30000));
        const mode=compare&&id===order[0]?(capture?'capture':'compare'):check;
        const v=await p.ev('window.initLive('+JSON.stringify(mode)+')',120000);
        v.navigation=performance.now()-start;
        await callback({id,...v},p);
        assert.deepEqual(p.errors(),[]);
      }catch(error){
        console.error('live peer',id,p.errors().slice(0,3));throw error;
      }finally{await p.close();}
    }
  }finally{server.close();await browser.close();}
}
