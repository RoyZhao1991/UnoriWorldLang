import {join} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,overlay} from './util.mjs';

export const entry=join(ROOT,'acceptance','03','resident.wl');
export const buildRoute=(edit=s=>s,opts={})=>compile(entry,{portable:true,readFile:overlay({[entry]:edit}),...opts});

// Use the same content-addressed .wlp transport as the CLI. Delay and corrupt
// only transport replies. Movement, demand and drawing always come from WL.
export async function routeServer(program,delayMs=0) {
  const pages=new Map(),files=new Map(),requests=[],held=new Set(),bad=new Set(),pending=[];
  pages.set('http',webPage(program,bytes=>{
    const name=createHash('sha256').update(bytes).digest('hex')+'.wlp';
    files.set(name,{bytes,id:files.size});return name;
  }));
  pages.set('offline',webPage(program));
  const server=createServer((req,res)=>{
    const key=req.url.slice(1).split('?')[0];
    if(pages.has(key)){
      res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store'});
      res.end(pages.get(key));return;
    }
    const file=files.get(key);
    if(!file){res.writeHead(204);res.end();return;}
    const {id,bytes}=file;
    requests.push(id);
    const send=()=>{
      if(res.destroyed)return;
      res.writeHead(200,{'content-type':'application/octet-stream','cache-control':'no-store'});
      res.end(bad.has(id)?Buffer.alloc(bytes.length):bytes);
    };
    if(held.has(id))pending.push({id,send});
    else if(delayMs)setTimeout(send,delayMs);
    else send();
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  return {port:server.address().port,pages,files,requests,held,bad,
    unblock(){
      held.clear();
      for(const x of pending.splice(0))x.send();
    },
    async open(b,key='http',live=false){
      const p=await b.page('http://127.0.0.1:'+server.address().port+'/'+key+'?size=640x360'+(live?'':'&manual=1'));
      await p.ready();return p;
    },
    close(){server.closeAllConnections();server.close();}
  };
}

export function sample(p,steps=0,settle=true){
  return p.ev(`(async()=>{
    if(${steps})await wl.step(${steps});
    wl.frame(0);
    ${settle?'await wl.prog.sections.detail.request(true);wl.frame(0);':''}
    return {leg:wl.state('resident.leg'),x:wl.state('resident.x'),want:wl.state('resident.want'),
      status:wl.state('resident.status'),previous:wl.io.read().previous,
      draws:wl.stats().dynamic,detail:wl.prog.sections.detail.stats,gpu:wl.renderer.geometry};
  })()`);
}

// Persistent geometry, a generated patch and a painted texture. The reported
// GPU total can be checked against the component sizes without double counting.
export const accounting=`
use stock from "std/stock"
universe {geometryHostBytes:1048576,adaptive:false}
observe perf
output geometry:vec4=vec4(0.0)
output resources:vec3=vec3(0.0)
texture Chart[16,16] nearest {rect(vec2(0.0),vec2(16.0),vec4(1.0),0.0)}
patch Sheet(u,v){return vec3(2.0*u-1.0,1.6*v-0.8,0.1*sin(6.0*u)*cos(7.0*v))}
material Painted{
  surface(f){
    return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:sample2d(Chart,f.uv).xyz}
  }
}
on tick(_dt){
  geometry=vec4(perf.geometry_active_mib,perf.geometry_capacity_mib,perf.geometry_host_mib,perf.detail_pending)
  resources=vec3(perf.textures_mib,perf.patches_mib,perf.gpu_known_mib)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}
  draw stock.Panel with Painted at translate(vec3(-0.5,0.0,0.0))
  draw Sheet with Painted at translate(vec3(0.5,0.0,0.0))
}
`;
