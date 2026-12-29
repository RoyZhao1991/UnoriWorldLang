// Optional loopback-only fallback when local WebGPU is not available on file URLs.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const base=new URL('.',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',base)));
const files=new Set(['index.html','README.md',...Object.keys(manifest.files).filter(k=>/^demos\/[a-z]+\.html$/.test(k))]);
const server=createServer((req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html';
 if(!files.has(name)||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
 try{
   const bytes=readFileSync(new URL(name,base));
   res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html;charset=utf-8':'text/plain;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(req.method==='GET'?bytes:undefined);
 }catch{res.writeHead(404);res.end()}
});
server.listen(0,'127.0.0.1',()=>console.log('请打开 http://127.0.0.1:'+server.address().port+'/  ·  Ctrl+C 停止服务'));
