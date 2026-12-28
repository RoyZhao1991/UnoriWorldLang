// node tests/equation/demo.mjs [output-directory] [--cpu]
// Check physical dimensions independently of the solver, then replay the
// identical pointer and keyboard events using a real Chromium page.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';

const args=process.argv.slice(2),folder=args.find(v=>v!=='--cpu');
const c=compile(join(ROOT,'examples/equation/main.wl'),{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.proof.ok);
assert.deepEqual(c.report.equations.map(e=>[e.name,e.dimension,e.strategy]),[['reach',2,'newton']]);
const page=webPage(c);
const p=instantiate(c),api=ports(p).api;
p.init();
const base=[384,360],scale=144,A=1.25,B=.75;
const pixel=([x,y])=>[base[0]+scale*x,base[1]-scale*y];
const dist=([x,y],[u,v])=>Math.hypot(x-u,y-v);
const pointer=(kind,x,y)=>p.pointer(kind,(x-640)/360,(360-y)/360,0,0,0);
let maxLength=0,maxElbow=0,count=0;
function check(row,expected){
 const {goal,poses,elbowA,elbowB}=row;
 assert.equal(poses,expected,JSON.stringify(row));
 const [x,y]=goal,r=Math.hypot(x,y);
 if(!poses){
  assert.ok(r<A-B||r>A+B);
  assert.equal(Math.hypot(...elbowA,...elbowB),0);
  return;
 }
 // Binary64 circle intersection, independent of the local WL residual.
 const u=(A*A-B*B+r*r)/(2*r),v=Math.sqrt(Math.max(0,A*A-u*u));
 if(poses===1)assert.ok(Math.abs(v)<1e-6);
 if(poses===2)assert.ok(dist(elbowA,elbowB)>0);
 for(const [q,sign] of [[elbowA,1],[elbowB,-1]]){
  const expected=[(x*u-sign*y*v)/r,(y*u+sign*x*v)/r];
  const length=Math.max(Math.abs(Math.hypot(...q)-A),Math.abs(dist(q,goal)-B));
  const elbow=dist(q,expected);
  // Displacements at tangency are ill-conditioned. Preserve a separate,
  // tight bound on physical link lengths even for subpixel displacements.
  assert.ok(length<2e-6&&elbow*scale<.01,JSON.stringify({row,length,elbow}));
  maxLength=Math.max(maxLength,length);
  maxElbow=Math.max(maxElbow,elbow);
 }
}
pointer(1,550,250);
for(let i=0;i<180;i++)for(const d of [0,63,71.9,72.001,72.01,72.1,73,78,90,108,137,225,280,287,287.9,287.99,287.999,288.1,320]){
 const a=i*Math.PI/90,x=384+d*Math.cos(a),y=360-d*Math.sin(a);
 pointer(0,x,y);p.tick();
 const row=api.read();
 check(row,d>72&&d<288?2:0);
 assert.ok(dist(pixel(row.goal),[x,y])<.0001);
 count++;
}
pointer(2,550,250);p.tick();p.init();
const events=[
 ['home',null,546,252,2],
 ['drag',1,250,232,2],['folded',0,312,360,1],['near',0,384,360,0],
 ['inner',0,457,360,2],['full',0,672,360,1],['far',0,705,360,0],
 ['other',0,314,529,2],['release',2,314,529,2],['hover',0,680,340,2],
 ['reset','R',546,252,2],['left',1,174,404,2],['up',2,174,404,2],
 ['button',1,1158,648,2],['done',2,1158,648,2]
];
const rows=[];
for(const [id,event,x,y,n] of events){
 if(event==='R'){p.key('KeyR',1);p.key('KeyR',0);}
 else if(event!==null)pointer(event,x,y);
 p.tick();p.view();
 const row=api.read(),hud=p.drain().hud;
 check(row,n);
 const location=['button','done'].includes(id)?[546,252]:id==='hover'?[314,529]:[x,y];
 assert.ok(dist(pixel(row.goal),location)<.0001,id);
 const text=hud.filter(h=>h.text).map(h=>h.text);
 assert.ok(text.some(t=>t.includes(['目标不可达','到达边界','姿态 B'][n])));
 const bars=hud.filter(h=>h.line?.[4]===19).map(h=>h.line.slice(0,4));
 assert.equal(bars.length,2*n);
 for(const [i,[x1,y1,x2,y2]] of bars.entries()){
  assert.ok(Math.abs(Math.hypot(x2-x1,y2-y1)-scale*(i%2?B:A))<.001);
  if(i%2)assert.ok(dist([x2,y2],pixel(row.goal))<.001);
 }
 rows.push({row,text,bars});
}
for(const i of [10,13,14])assert.deepEqual(rows[i],rows[0]);
console.log('Wasm',{count,events:rows.length,maxLength,maxElbow,page:digest(page)});
if(!args.includes('--cpu')){
 const dir=folder?resolve(folder):mkdtempSync(join(tmpdir(),'wl-equation-'));
 mkdirSync(dir,{recursive:true});
 const file=join(dir,'equation.html');
 writeFileSync(file,page);
 const browser=await launch({width:1280,height:720,developer:false});
 try{
  const tab=await browser.page(pathToFileURL(file).href+'?manual=1&size=1280x720');
  await tab.ready(45000);
  let down=false;
  for(const [i,[id,event,x,y]] of events.entries()){
   if(event==='R'){await tab.key('KeyR',true);await tab.key('KeyR',false);}
   else if(event!==null){
    if(event===1)down=true;
    if(event===2)down=false;
    await tab.mouse(['mouseMoved','mousePressed','mouseReleased'][event],x,y,{
     button:down||event===2?'left':'none',buttons:+down,clickCount:event===0?0:1});
   }
   const got=await tab.ev(`(async()=>{
    if(await wl.step(1))throw Error("step failed");
    await wl.frame(0);
    const nodes=tag=>Array.from(document.querySelectorAll('#hud '+tag));
    return {row:wl.io.read(),text:nodes('text').map(n=>n.textContent),
      bars:nodes('line').filter(n=>+n.getAttribute('stroke-width')===19)
       .map(n=>['x1','y1','x2','y2'].map(k=>+n.getAttribute(k)))};
   })()`);
   assert.deepEqual(got,JSON.parse(JSON.stringify(rows[i])),id);
   if(folder&&['home','folded','far'].includes(id))await tab.shot(join(dir,id+'.png'));
  }
  assert.deepEqual(tab.errors(),[]);
  await tab.close();
  console.log('Chromium',{events:events.length,states:digest(JSON.stringify(rows))});
 }finally{
  await browser.close();
  if(!folder)rmSync(dir,{recursive:true,force:true});
 }
}
