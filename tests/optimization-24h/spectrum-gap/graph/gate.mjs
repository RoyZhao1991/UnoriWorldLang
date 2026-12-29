import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {isDeepStrictEqual as same} from 'node:util';
import {schedule,verifyState,reference} from './ref/tests/optimization-24h/trials/oracle.mjs';
import {verifyExtra,digest} from './ref/tests/optimization-24h/trials/replay.mjs';
import {extra} from './ref/tests/optimization-24h/trials/visual-checks.mjs';
import {held,captures} from './cases.mjs';
const [folder,sequence='pilot',negative='']=process.argv.slice(2);
assert.ok(folder&&['pilot','full'].includes(sequence));
const id='04',sides=['world','three','babylon'];
const commands=sequence==='pilot'?held:schedule(id);
const selected=captures(sequence);
const samples=['all','meter','help','plot','center'];
const result=[];
for(const width of [1920,3840]){
 const h=width*9/16;
 const rows=sides.map(side=>JSON.parse(gunzipSync(readFileSync(folder+'/'+width+'-'+side+'.json.gz'))));
 const [base]=rows;
 if(negative){
   assert.equal(negative,'--negative');
   const b=rows[1].frames[0],c=rows[2].frames[1];
   b.composite.all='0'.repeat(64);
   b.runs[2].glyphs[0][0]+=1;
   b.fonts[0][0].glyphCount++;
   b.workLog[0].draws.length=0;
   b.hdr='1'.repeat(64);
   c.keyEvents=[];
   c.state[4]=1-c.state[4];
   c.runs[4].s='传动比   0.000';
   c.lines[0][0]+=3;
 }
 for(const [n,row]of rows.entries()){
   const side=sides[n],name=width+'-'+side;
   assert.equal(row.header.side,side);assert.equal(row.header.w,width);
   assert.equal(row.header.inputs,digest(commands));
   assert.deepEqual(row.header.selected,[...selected]);assert.deepEqual(row.errors,[]);
   assert.equal(row.frames.length,commands.length);
   assert.ok(row.env.adapter.features.includes('rg11b10ufloat-renderable')&&!row.env.adapter.isFallbackAdapter);
   for(const k of ['vendor','architecture'])assert.equal(row.env.adapter[k],base.env.adapter[k]);
   assert.equal(row.env.ua,base.env.ua);
   const oracle=reference(id),bad={},first={},distinct=new Set(),signatures=[];
   const count=(k,i,ok,value)=>{
     if(ok)return;
     bad[k]=(bad[k]??0)+1;first[k]??={i,value};
   };
   for(const [i,key]of commands.entries()){
     const a=base.frames[i],b=row.frames[i],r=oracle(key);
     const ok=(k,yes,ex)=>count(k,i,!!yes,ex);
     const guarded=(k,fn)=>{try{fn();}catch(e){ok(k,false,e.message.slice(0,124));}};
     ok('events',same(b.keyEvents,key?[['keydown',key,true],['keyup',key,true]]:[]),b.keyEvents);
     ok('errors',b.errors.length===0,b.errors);
     guarded('state-ref',()=>verifyState(b.state,r));
     guarded('history-ref',()=>verifyExtra(id,b.state,b.extra,r,n?'three':'world'));
     for(const k of ['hdr','rgba','state','history','peak','lines','panels','physical'])ok(k,same(a[k],b[k]),[a[k],b[k]]);
     ok('camera',b.width===width&&b.height===h&&b.ratio===1&&same(b.physical,[0,0,width,h]),b.physical);
     ok('texture',b.coverage===width*h&&b.samples===4&&b.hdrFormat==='rg11b10ufloat'&&b.canvasFormat==='bgra8unorm'&&b.peak>1,b.peak);
     ok('full-hash',[b.hdr,b.rgba].every(s=>/^[a-f0-9]{64}$/.test(s)));
     ok('resources',b.alloc.complete&&b.alloc.liveBytes>=width*h*20);
     const expected=[[['rg11b10ufloat',width,h,4],['rg11b10ufloat',width,h,1]],[['bgra8unorm',width,h,1],null]];
     ok('passes',b.workLog.length===2&&b.workLog.every((p,j)=>same(p.targets,[expected[j]])&&p.draws.length===1&&
       ['draw','drawIndexed'].includes(p.draws[0][0])&&same(p.draws[0].slice(1),[3,1])),b.workLog);
     ok('runs',b.runs.length===8,b.runs.length);
     for(const [j,t] of b.runs.entries()){
       const old=a.runs[j];
       for(const k of ['s','size','weight','visibility','family','fill','box','glyphs']){
         const [p,q]=[old?.[k],t[k]];
         ok(k,same(p,q),k==='glyphs'?j:[j,p,q]);
       }
       const [x,y,w,height]=t.box;
       ok('screen',x>=0&&y>=0&&w>0&&height>0&&x+w<=width&&y+height<=h&&t.visibility==='visible',t.box);
       ok('safe-centre',y+height<=.3*h||y>=.7*h||x+w<=.3*width||x>=.7*width,t.box);
       ok('count',t.s.length===t.glyphs.length,[t.s.length,t.glyphs.length]);
       for(const u of b.runs.slice(0,j)){
        const [a,b,c,d]=u.box;
        ok('overlap',x>=a+c||a>=x+w||y>=b+d||b>=y+height,[u.s,t.s]);
       }
     }
     const [,,, ,isLive,,k,fifth,theta,slope]=b.state;
     const expectedStrings=[fifth?'五次':'三次',isLive?'运行':'暂停','k = '+k.toFixed(3)+'     θ = '+theta.toFixed(3)+' rad',
       'M  切换规律     ↑↓  刚度     空格  暂停或继续     0  复位','传动比   '+Math.fround((1+k)/slope).toFixed(3),'0','1','2'];
     ok('label-ref',same(b.runs.map(t=>t.s),expectedStrings),b.runs.map(t=>t.s));
     guarded('data-plot',()=>extra(id,{...b,chart:{lines:b.lines.map(v=>v.slice(0,4)),point:b.panels[3]?.slice(0,4)??null}},'world',r));
     if(selected.has(i)){
       ok('fonts',!b.fontError&&b.fonts?.length===8&&b.fonts.every(v=>v.length>0)&&same(a.fonts,b.fonts),[b.fontError,b.fonts]);
       ok('size',b.composite.w===width&&b.composite.h===h);
       for(const k of samples)ok('screenshot-'+k,a.composite[k]===b.composite[k]);
     }
     distinct.add(b.hdr);
     signatures.push(b.runs.map(v=>v.s).join('\n'));
   }
   const status={name,frames:commands.length,distinct:distinct.size,
    samples:Math.floor(row.frames.filter(x=>x.state[4]).length/6),keys:commands.filter(Boolean).length,
    textChanges:signatures.filter((x,i)=>i&&x!==signatures[i-1]).length,
    liveMiB:row.frames.at(-1).alloc.liveBytes/1024**2,
    checks:[...selected],draws:row.frames[0].workLog,failures:bad,first};
   console.error(name,status.frames,status.distinct,status.liveMiB,JSON.stringify(bad).slice(0,284));
   result.push(status);
 }
}
if(negative){
 for(const {name,failures} of result){
   if(name.endsWith('world'))assert.deepEqual(failures,{});
   const targets=name.endsWith('three')?['screenshot-all','glyphs','fonts','passes','hdr']:
     name.endsWith('babylon')?['events','state-ref','state','s','label-ref','lines','data-plot']:[];
   for(const key of targets)assert.ok(failures[key]>0,key);
 }
 console.log('Negative controls detected for entries, state, draw count, radiance, labels, chart, fonts, glyphs and page image.');
}else{
 console.log(JSON.stringify(result,null,2));
 if(result.some(v=>Object.keys(v.failures).length))process.exitCode=1;
}
