import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,sep,join} from 'node:path';
import assert from 'node:assert/strict';
import {launch} from '../browser.mjs';

export async function session(width,pages,fn,modules=resolve('../speed-ref/node_modules')){
  const root=resolve(modules,'@babylonjs/core'),three=resolve(modules,'three');
  assert.equal(JSON.parse(readFileSync(join(three,'package.json'))).version,'0.180.0');
  const version=JSON.parse(readFileSync(join(root,'package.json'))).version;
  assert.equal(version,'8.30.0');
  const srv=createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(Object.hasOwn(pages,path.slice(1))){
      res.setHeader('Content-Type','text/html;charset=utf-8');res.end(pages[path.slice(1)]);return;
    }
    const file=resolve(modules,'.'+path);
    if((file.startsWith(root+sep)||file.startsWith(join(three,'build')+sep))&&file.endsWith('.js')){
      try{res.setHeader('Content-Type','application/javascript');res.end(readFileSync(file));return;}catch{}
    }
    res.writeHead(204);res.end();
  });
  const height=width*9/16;
  const browser=await launch({width,height,developer:false});
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    await fn(async(key,visit)=>{
      const start=performance.now();
      const p=await browser.page('http://127.0.0.1:'+srv.address().port+'/'+key+
        '?manual=1&size='+width+'x'+height+'&quality=native');
      try{
        const value=await visit(p,start);
        assert.deepEqual(p.errors(),[]);
        return value;
      }finally{await p.close();}
    });
  }finally{srv.close();await browser.close();}
}
