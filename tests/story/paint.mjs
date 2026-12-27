// Offline compositor proxy. Only the test page in a fresh project-owned Chrome is recorded.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cpus,release} from 'node:os';
import {createHash} from 'node:crypto';
import {launch} from '../browser.mjs';
import {png} from '../../src/image.mjs';
const url=new URL('../../examples/annual/index.html',import.meta.url);
const digest=data=>createHash('sha256').update(data).digest('hex');
const width=1280,height=720,warmup=6,n=60;
const b=await launch({width,height,developer:false,flags:['--disable-background-networking']});
const frames=[],events=[],refs={};
let area,report;
function crop(bytes) {
  const img=png(bytes);
  assert.equal(img.width,width);assert.equal(img.height,height);
  const {x,y,w,h}=area,raw=Buffer.alloc(w*h*4);
  for(let j=0;j<h;j++){
    const start=4*((y+j)*width+x);
    raw.set(img.rgba.subarray(start,start+4*w),4*j*w);
  }
  return raw;
}
function diff(a,b) {
  let count=0;
  for(let i=0;i<a.length;i+=4)
    if(Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])))>16)count++;
  return count;
}
try {
  // The existing launcher handles request/reply. Also listen for events on its one new page.
  const Native=globalThis.WebSocket;
  let connection,p;
  globalThis.WebSocket=class extends Native{constructor(...args){super(...args);connection=this;}};
  try{p=await b.page('about:blank');}finally{globalThis.WebSocket=Native;}
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:url.href+'?quality=native'});
  await p.ready();
  const chapter=await p.ev(`(()=>{
    const {revision,branch,generation}=wl.io.state();
    return wl.io.command({id:'paint',source:'user',revision,branch,generation,action:'jump',key:'half',expires:Date.now()+20000}).status;
  })()`);
  assert.equal(chapter,'applied');
  await b.wait(700);
  const setup=await p.ev(`(()=>{
    const field=document.querySelector('#field-adjust'),profit=document.querySelector('[data-id=profit] .number span');
    const r=field.getBoundingClientRect(),box=profit.getBoundingClientRect();
    const events=[];
    field.addEventListener('pointerdown',e=>events.push({down:performance.timeOrigin+e.timeStamp,trusted:e.isTrusted}),true);
    field.addEventListener('input',e=>Object.assign(events.at(-1),{input:performance.timeOrigin+e.timeStamp,trustedInput:e.isTrusted}),true);
    window.readClick=()=>({...events.at(-1),count:events.length,amount:profit.textContent,value:field.valueAsNumber});
    return {area:{x:Math.floor(box.left),y:Math.floor(box.top),w:Math.ceil(box.width),h:Math.ceil(box.height)},
      slider:[r.left,r.width,Math.round(r.top+r.height/2)],initial:profit.textContent,
      dpr:devicePixelRatio,browser:navigator.userAgent,online:navigator.onLine,origin:performance.timeOrigin};
  })()`);
  assert.equal(setup.initial,'500');assert.equal(setup.online,false);
  area=setup.area;
  const [left,span,y]=setup.slider;
  async function click(value){
    const x=Math.round(left+8+(span-16)*(value+10)/50);
    await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
    await p.mouse('mouseReleased',x,y,{button:'left',buttons:0,clickCount:1});
    const record=await p.ev('readClick()');
    assert.equal(record.trusted,true);assert.equal(record.trustedInput,true);
    assert.equal(record.value,value);assert.equal(record.amount,String(500-6*value));
    return {...record,x,y};
  }
  for(const value of [10,20]){
    const {amount}=await click(value);
    await b.wait(550);
    refs[amount]=crop(await p.shot());
  }
  const separation=diff(refs['380'],refs['440']);assert.ok(separation>100);
  const acks=[];
  connection.addEventListener('message',({data})=>{
    const event=JSON.parse(data);
    if(event.method!=='Page.screencastFrame')return;
    const {sessionId,data:bytes,metadata}=event.params;
    acks.push(p.cdp('Page.screencastFrameAck',{sessionId}));
    frames.push({timestamp:metadata.timestamp*1000,bytes});
  });
  await p.cdp('Page.startScreencast',{format:'png',everyNthFrame:1,maxWidth:width,maxHeight:height});
  await b.wait(180);
  for(let i=0;i<warmup+n;i++){
    const item=await click(i%2?20:10);
    assert.equal(item.count,i+3);events.push(item);
    await b.wait(255+i*7%23);
  }
  await b.wait(180);
  await p.cdp('Page.stopScreencast');
  await Promise.all(acks);
  assert.deepEqual(p.errors(),[]);
  report={method:'Trusted slider pointerdown to first matching CDP Page.screencastFrame timestamp. Not hardware or photon latency.',
    html:'examples/annual/index.html',sha256:digest(readFileSync(url)),cpu:cpus()[0].model,os:release(),node:process.version,
    viewport:[width,height],chapter:'half',quality:'native',...setup,calibrationClicks:2,warmup,n,frames:frames.length,
    refs:Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,digest(v)])),separation};
} finally {await b.close();}
const round=x=>Math.round(x*1000)/1000;
const samples=[];
for(const [i,e] of events.entries()){
  const previous=e.amount==='440'?'380':'440';
  const matching=frames.filter(f=>f.timestamp>=e.down&&f.timestamp<(events[i+1]?.down??Infinity));
  const checked=[];
  for(const {timestamp,bytes} of matching){
    const pixels=crop(Buffer.from(bytes,'base64'));
    const change=diff(pixels,refs[previous]),residual=diff(pixels,refs[e.amount]);
    checked.push({timestamp,change,residual});
    if(change>report.separation*0.95&&residual<report.separation*0.05)break;
    assert.ok(change<report.separation*0.05,'Unexpected intermediate digits '+JSON.stringify(checked));
  }
  const first=checked.at(-1);
  assert.ok(first&&first.residual<report.separation*0.05,JSON.stringify({i,e,checked,frames:frames.length}));
  samples.push({...e,warmup:i<warmup,checked,downMs:round(first.timestamp-e.down),inputMs:round(first.timestamp-e.input)});
}
function summary(k){
  const a=samples.slice(warmup).map(x=>x[k]).sort((a,b)=>a-b);
  assert.ok(a[0]>=0);const q=v=>a[Math.ceil(v*a.length)-1];
  return {min:a[0],p50:q(.5),p95:q(.95),p99:q(.99),max:a.at(-1),above50:a.filter(x=>x>50).length};
}
console.log(JSON.stringify({...report,downMs:summary('downMs'),inputMs:summary('inputMs'),samples},null,2));
