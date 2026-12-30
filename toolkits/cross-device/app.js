'use strict';
const $=s=>document.getElementById(s);
const engineNames={world:'WorldLang',three:'Three.js',babylon:'Babylon.js'};
const statusBox=$('status'),progress=document.querySelector('progress');
let active=null,report=null,seq=0,frame=null;
const qualityNotes=[];
function status(s,bad=false){statusBox.textContent=s;statusBox.classList.toggle('warning',bad)}
function preview(){if(frame)frame.style.transform='scale('+($('stage').clientWidth/Number(frame.width))+')'}
new ResizeObserver(preview).observe($('stage'));
function hint(){
 const letters=$('scene').value==='letters';
 $('hint').textContent=letters?'每轮回放 1,300 帧，记录温度读数改变时的延迟、字体加载和排版诊断。':
 '三端独立渲染。先逐帧核对线性 HDR、显示画面和状态。仅通过的分辨率进入计时。';
}
$('scene').onchange=hint;hint();
const support=!!navigator.gpu&&window.isSecureContext&&!!window.DecompressionStream;
$('gpu').textContent=support?'WebGPU 接口可用':'需要 WebGPU';
if(!support){$('start').disabled=true;status('请用新版 Chrome 或 Edge 打开并启用硬件加速。若本地文件受限，请按说明从 localhost 启动。',true)}
const cache={};
async function unpack(name){
 if(!cache[name]){
   const bytes=Uint8Array.from(atob(kit.assets[name]),c=>c.charCodeAt(0));
   cache[name]=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
 }
 return cache[name];
}
const script=s=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+'<\/script>';
function output(){
 const old=report;
 if(!old)return;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(old,null,2)],{type:'application/json'}));
 a.download='WorldLang-'+kit.version+'-'+old.scene+'-'+old.stamp.replace(/[^0-9]/g,'').slice(0,14)+'.json';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$('export').onclick=output;
const remove=()=>{frame?.remove();frame=null;$('idle').style.display='grid'};
function stop(reason){if(active)active.abort(reason)}
$('stop').onclick=()=>stop('已停止，已完成的数据可导出。');
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop('页面进入后台，已停止。请保持窗口在前台后重试。')});
async function visit(spec,signal,title){
 const {engine,width,height,job}=spec;
 const config={...spec,runId:++seq};
 const world=engine==='world',src=await unpack(world?(job==='letters'?'letters':'orbit'):engine);
 const runner=await unpack('runner'),probe=job==='check'?await unpack('observe'):'';
 if(signal.aborted)throw Error(signal.reason);
 let html=world?src:'<!doctype html><html><head><style>body{margin:0;background:#050608}canvas{display:block}</style></head><body><canvas width="'+width+'" height="'+height+'"></canvas></body></html>';
 const head=script('window.__t0=performance.now();window.__config='+JSON.stringify(config)+';window.__testQuery="manual=1&size='+width+'x'+height+'&quality=native";'+
 'const fail=e=>parent.postMessage({runId:window.__config.runId,kind:"error",value:String(e.reason?.message||e.reason||e.message||"场景加载失败")},"*");addEventListener("error",fail);addEventListener("unhandledrejection",fail);'+probe);
 html=html.replace('<head>',()=>'<head>'+head);
 const end=(world?'':script(src))+script('(()=>{'+runner+'\n})();');
 html=html.includes('</body>')?html.replace('</body>',()=>end+'</body>'):html+end;
 remove();$('idle').style.display='none';
 frame=document.createElement('iframe');frame.width=width;frame.height=height;frame.title=title;frame.allow='webgpu';
 return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>finish(null,'测试超时，请检查 GPU 状态和浏览器支持。'),job==='letters'?360000:180000);
   const abort=()=>finish(null,signal.reason);
   function finish(r,err){
     clearTimeout(timer);window.removeEventListener('message',receive);signal.removeEventListener('abort',abort);
     remove();if(err)reject(Error(err));else resolve(r);
   }
   function receive(e){
     if(e.source!==frame?.contentWindow||e.data?.runId!==config.runId)return;
     const {kind,value}=e.data;
     if(kind==='error')finish(null,value||'场景异常');
     if(kind==='phase')status(title+' · '+value);
     if(kind==='progress')status(title+' · '+value.join(' / ')+' 帧');
     if(kind==='done')finish(value);
   }
   window.addEventListener('message',receive);signal.addEventListener('abort',abort,{once:true});
   frame.srcdoc=html;$('stage').appendChild(frame);preview();
 });
}
function stats(xs){
 if(!xs.length)return null;
 const sorted=xs.slice().sort((a,b)=>a-b),pct=p=>sorted[Math.ceil(sorted.length*p)-1];
 return {count:xs.length,mean:xs.reduce((s,v)=>s+v,0)/xs.length,p50:pct(.5),p95:pct(.95),p99:pct(.99),max:sorted.at(-1)};
}
function summary(rows){
 const phase=k=>{const a=rows.flatMap(r=>r[k]?.rows||[]);return {duration:stats(a.map(x=>x[1])),cpu:stats(a.map(x=>x[0])),wait:stats(a.map(x=>x[1]-x[0])),priorPending:a.filter(x=>x[2]).length,interval:stats(a.map(x=>x[3]).filter(x=>x!==null))}};
 const batches=rows.flatMap(r=>r.throughput?.batches||[]);
 const changes=rows.flatMap(r=>r.paced.changes.map(([i])=>r.paced.rows[i][1]));
 return {ready:stats(rows.map(r=>r.readyMs)),serial:phase('serial'),paced:phase('paced'),changes:stats(changes),
   fps:batches.length?1000*rows[0].throughput.batchSize/stats(batches).mean:null};
}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function record(note,ok){
 qualityNotes.push((ok?'✓ ':'⚠ ')+note);$('quality').textContent=qualityNotes.join('\n');
 if(!ok){report.mismatch=true;$('quality').classList.add('warning')}
}
function groupCheck(width,items){
 const ref=items.world,expected=32+3*report.framesPerPhase;
 const complete=Object.keys(engineNames).every(id=>{
   const r=items[id];
   return r&&r.proof.length===expected&&r.values.length===expected&&
     r.proof.every((p,i)=>p.i===i&&p.hdr&&p.rgba&&p.coverage>0)&&
     r.values.every(v=>v.length===11&&v.every(Number.isFinite));
 });
 const devices=Object.values(items).every(r=>eq(r.adapter,ref.adapter)&&r.format===ref.format&&r.samples===4);
 const checks=Object.values(items).map(r=>({hdr:r.proof.map(v=>v.hdr),rgba:r.proof.map(v=>v.rgba),values:r.values}));
 const same=k=>checks.every(r=>eq(r[k],checks[0][k]));
 const g={width,complete,devices,hdr:same('hdr'),rgba:same('rgba'),state:same('values')};report.verification.push(g);
 const diff=['complete','devices','hdr','rgba','state'].filter(k=>!g[k]).map(k=>({complete:'校验记录',devices:'设备或格式',hdr:'线性 HDR',rgba:'显示画面',state:'动态状态'}[k]));
 record(width+' px · '+(diff.length?diff.join('、')+'有差异，已跳过这档计时。':ref.proof.length+' 帧 HDR、显示像素与状态一致。'),!diff.length);
 return !diff.length;
}
function drawTable(){
 const body=$('results');body.replaceChildren();report.summary=[];
 for(const width of report.widths)for(const [id,name] of Object.entries(engineNames)){
   const rows=report.runs.filter(r=>r.width===width&&r.engine===id);
   if(!rows.length)continue;
   const s=summary(rows);report.summary.push({width,engine:id,...s});
   const tr=document.createElement('tr');const fmt=v=>Number.isFinite(v)?v.toFixed(2):'—';
   const values=[name,width===1920?'1080p':'4K',fmt(s.ready.mean),fmt(s.serial.duration?.mean),fmt(s.fps),fmt(s.paced.duration.mean),fmt(s.paced.duration.p95),fmt(s.paced.duration.p99),fmt(s.changes?.p95)];
   for(const value of values){const cell=document.createElement('td');cell.textContent=value;tr.appendChild(cell)}
   body.appendChild(tr);
 }
}
async function start(){
 if(active||!support)return;
 active=new AbortController();const {signal}=active;
 const scene=$('scene').value,letters=scene==='letters',full=$('length').value==='full';
 const widths=$('size').value==='both'?[1920,3840]:[Number($('size').value)];
 const rounds=full?3:1,frames=full?128:64;
 report={version:kit.version,source:kit.base,peers:kit.versions,comparison:letters?undefined:kit.comparison,stamp:new Date().toISOString(),scene,widths,rounds,
    framesPerPhase:letters?1300:frames,environment:{userAgent:navigator.userAgent,devicePixelRatio,screen:[screen.width,screen.height],logicalCores:navigator.hardwareConcurrency},
    units:'ms',rowFields:['submitMs','inputToCallbackMs','priorPending','intervalMs'],checks:[],verification:[],runs:[],rejectedRuns:[],summary:[],mismatch:false,status:'running'};
 window.testReport=report;
 qualityNotes.length=0;$('quality').textContent='';$('quality').classList.remove('warning');$('results').replaceChildren();
 for(const k of ['scene','size','length','start','export'])$(k).disabled=true;
 $('stop').disabled=false;
 progress.value=0;progress.max=widths.length*(letters?rounds:3*(rounds+1));
 try{
   const ids=letters?['world']:Object.keys(engineNames);
   for(const width of widths){
     const height=width*9/16,tag=width===1920?'1080p':'4K';
     const measure=async(job,engine,round)=>{
       const spec={width,height,engine,round,job,frames},title=[tag,engineNames[engine],job==='check'?'画面校验':'第 '+round+' / '+rounds+' 轮'].join(' · ');
       status(title+' · 初始化');
       const value=await visit(spec,signal,title);progress.value++;
       return {...spec,...value};
     };
     if(!letters){
       const items={};
       for(const id of ids){const r=await measure('check',id,0);items[id]=r;report.checks.push(r)}
       if(!groupCheck(width,items)){progress.value+=3*rounds;continue}
     }
     for(let round=1;round<=rounds;round++){
       const set=[];
       for(let i=0;i<ids.length;i++){
         const id=ids[(i+round-1)%ids.length];
         const r=await measure(letters?'letters':'timing',id,round);
         set.push(r);
         if(letters){
           const n=r.paced.changes.length,issues=r.glyphs.issues;
           const ok=r.glyphs.customFonts.some(x=>/Unori/i.test(x))&&Array.isArray(issues)&&issues.length===0;
           record(tag+' · 第 '+round+' 轮记录 '+n+' 次读数变化。'+(ok?'字体和排版诊断正常。':'请检查字体和排版诊断。'),ok);
         }
       }
       if(!letters){
         const consistent=set.every(r=>{
           const checked=report.checks.find(t=>t.width===width&&t.engine===r.engine);
           const phase=k=>checked.values.slice(32+k*frames,32+(k+1)*frames).filter((_,i)=>i%16===15);
           return eq(r.adapter,checked.adapter)&&r.format===checked.format&&
             eq(r.serial.marks,phase(0))&&eq(r.throughput.final,phase(1).at(-1))&&eq(r.paced.marks,phase(2));
         });
         report.verification.push({width,round,timedStatesAndDevice:consistent});
         if(!consistent){
           record(tag+' · 第 '+round+' 轮计时状态或设备有差异，已撤下这档结果。',false);
           report.rejectedRuns.push(...report.runs.filter(r=>r.width===width),...set);
           report.runs=report.runs.filter(r=>r.width!==width);
           progress.value+=ids.length*(rounds-round);drawTable();break;
         }
       }
       report.runs.push(...set);drawTable();
     }
   }
   report.status='complete';status(report.mismatch?'测试完成 · 有差异，请导出完整记录。':'测试完成 · 请导出 JSON 留存结果。',report.mismatch);
 }catch(err){
   report.status=signal.aborted?'stopped':'error';report.error=String(err.message||err);
   status(report.error+' 可导出记录。',true);
 }finally{
   report.finished=new Date().toISOString();remove();active=null;
   for(const k of ['scene','size','length','start','export'])$(k).disabled=false;
   $('stop').disabled=true;
 }
}
$('start').onclick=start;
