// Run in the unpacked project root. Do not use prior build artifacts.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const cases=process.argv.length>2?process.argv.slice(2):['launch','annual','mechanism','oscillator','district','live','typebook','callout','effects','linked','imported'];
const published=[];
for(const name of cases){
 const entry='examples/'+name+'/main.wl',path='examples/'+name+'/index.html';
 const args=['wl.mjs','web',entry,'--release','--verify','--gpu-check','-o',path];
 if(name==='typebook')args.push('--notice','examples/typebook/OFL.txt');
 const start=performance.now();
 const output=String(execFileSync(process.execPath,args,{timeout:180000,stdio:['ignore','pipe','pipe']}));
 const bytes=readFileSync(path);
 console.error(name,bytes.length);
 published.push({name,entry,path,command:'node '+args.join(' '),ms:Math.round(performance.now()-start),bytes:bytes.length,
   sha256:createHash('sha256').update(bytes).digest('hex'),output:output.replaceAll(process.cwd()+'/','').trim()});
}
console.log(JSON.stringify(published,null,2));
