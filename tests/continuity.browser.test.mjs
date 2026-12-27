import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {ROOT} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {webPage} from '../src/web.mjs';
import {createTypography} from '../runtime/typography.js';
import {createChart} from '../runtime/charts.js';

// A single offline work. The orthographic globe rotates on the simulation clock.
// Its observer's azimuth combines a story track with a manual drag offset.
const lesson=`program "地球观测站" {aspect:1.7777778}
input orbit:f32=0.0
input height:i32=1
output spin:f32=0.0
output yawOffset:f32=0.0
output cameraEye:vec3=vec3(0.0,0.0,1.0)
output stations:i32=0
state dragging:bool=false
on pointer down(_p,b){dragging=b==0}
on pointer move(_p,d){if dragging{yawOffset+=d.x}}
on pointer up(_p,_b){dragging=false}
on tick(dt){
  spin+=dt*0.4
  let a=orbit+yawOffset
  cameraEye=vec3(sin(a),0.0,cos(a))
  stations=height*8
}
on view(_a){
  let origin=vec2(960.0,344.0)
  circle(origin,180.0,vec4(#0f4772,1.0))
  for i in 0..240 {
    let y=(f32(i)+0.5)/120.0-1.0
    let r=sqrt(1.0-y*y)
    let lon=spin+f32(i)*2.39996
    let surface=vec3(r*sin(lon),y,r*cos(lon))
    if dot(surface,cameraEye)>0.0{
      let x=surface.x*cameraEye.z-surface.z*cameraEye.x
      circle(origin+vec2(x,y)*179.0,3.0,vec4(#66d8c8,1.0))
    }
  }
  for j in 0..stations{
    let a=f32(j)*6.2831853/f32(stations)-orbit-yawOffset
    circle(origin+vec2(cos(a),sin(a))*(190.0+10.0*f32(height)),6.0,vec4(#f4c173,1.0))
  }
}
presentation {
  theme:"dark",loop:true,controls:{height:{min:1,max:4},more:{type:"bool",value:false}},
  objects:[{id:"earth",kind:"model"},{id:"rig",kind:"camera",controls:["orbit"]}],
  tracks:[{control:"orbit",clock:"story",keys:[[0,0],[2,0.8],[4,1.2],[5,0]]}],
  chapters:[
    {id:"intro",title:"地球观测站",focus:"earth",layout:"feature",duration:2,
      set:{height:1},body:"观测站数量 {outputs.stations}",cues:[{id:"point",at:1.6}]},
    {id:"choice",title:"增加观测站吗？",layout:"feature",duration:0.5,wait:true,
      when:{control:"more",equals:true,then:"expand"}},
    {id:"keep",title:"保留原方案",layout:"feature",duration:0.75,set:{height:1},next:"end"},
    {id:"expand",title:"扩大覆盖",layout:"feature",duration:0.75,set:{height:3}},
    {id:"end",title:"观测结果",layout:"feature",duration:1,body:"共 {outputs.stations} 个观测站"}
  ],
  media:[
    {id:"voice",kind:"voice",chapter:"intro",start:0,end:2,src:"voice.wav"},
    {id:"words",kind:"caption",chapter:"intro",start:0,end:2,text:"观察地球的自转。"},
    {id:"signal",kind:"effect",chapter:"choice",start:0,end:0.5,src:"pulse.wav"},
    {id:"summary",kind:"caption",chapter:"end",start:0,end:1,text:"核对观测结果。"}
  ]
}`;

function fixture(dir){
  // Deterministic non-musical test noise. macOS uses an actual local voice.
  const wav=Buffer.alloc(44+8000*2*3);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  for(let i=44;i<wav.length;i+=2)wav.writeInt16LE((i*97)%317-158,i);
  writeFileSync(join(dir,'pulse.wav'),wav);
  const voice=join(dir,'voice.wav');
  if(process.platform==='darwin')execFileSync('/usr/bin/say',['-v','Tingting','-r','130','--data-format=LEI16@22050','-o',voice,'观察地球的自转。']);
  else writeFileSync(voice,wav);
  const file=join(dir,'lesson.wl'),html=join(dir,'lesson.html');
  writeFileSync(file,lesson);
  writeFileSync(html,webPage(compile(file,{portable:true,release:true})));
  return {html,src:'data:audio/wav;base64,'+readFileSync(voice).toString('base64')};
}

test('07-A1 one offline narration: drag, pause, wait, alternate paths, loop and replay media events',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-continuity-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {html,src}=fixture(dir);
  const browser=await launch({developer:false,flags:['--autoplay-policy=no-user-gesture-required']});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(html).href});
  await p.ready();
  const send=async(action,args={})=>{
    const reply=await p.ev(`(()=>{
      const {generation,branch,revision}=wl.io.state();
      return wl.io.command({id:crypto.randomUUID(),source:'user',expires:Date.now()+30000,
        generation,branch,revision,action:${JSON.stringify(action)},...${JSON.stringify(args)}})
    })()`);
    assert.equal(reply.status,'applied',JSON.stringify(reply));
  };
  const read=()=>p.ev(`({s:wl.io.state(),m:wl.io.media(),events:wl.io.events(),caption:document.querySelector('.subtitle').textContent})`);
  const until=async expr=>assert.ok(await p.until(`(()=>{const s=wl.io.state(),m=wl.io.media();return ${expr}})()`),expr);
  const samples=[];
  function check({s,m,caption},label){
    const voice=m.tracks.find(x=>x.id==='voice');
    const limit=s.paused ? .04 : .12;
    const expected=s.chapter==='intro'&&s.elapsed<2?'观察地球的自转。':s.chapter==='end'&&s.elapsed<1?'核对观测结果。':'';
    assert.equal(caption,expected);assert.equal(m.subtitle,expected);
    assert.ok(m.tracks.every(x=>!x.error&&!x.blocked));
    assert.equal(voice.active,s.chapter==='intro'&&s.elapsed<2);
    if(voice.active){
      assert.equal(voice.paused,s.paused);
      assert.ok(Math.abs(voice.time-s.elapsed)<=limit,JSON.stringify({label,voice,at:s.elapsed,limit}));
    }
    samples.push({label,chapter:s.chapter,time:s.time,at:s.elapsed,voice:voice.time,limit,caption});
  }
  const pose=({s})=>[s.chapter,s.time,s.focus,s.selected,s.tracks,s.owners,s.values,s.outputs.cameraEye,s.outputs.stations];
  await send('resume');
  await until('s.elapsed>.28 && m.tracks[0].time>0 && !m.tracks[0].paused');
  check(await read(),'playing');
  await send('pause');await send('select',{key:'earth'});await send('save',{key:'anchor'});
  const base=await read();
  assert.ok(base.s.values.orbit>0 && base.s.outputs.cameraEye[0]>0);
  check(base,'paused');
  await until('s.outputs.spin>'+base.s.outputs.spin+'+.06');
  const frozen=await read();
  assert.deepEqual(pose(frozen),pose(base));check(frozen,'still');
  await send('fork',{key:'explore'});
  await p.mouse('mousePressed',938,310,{button:'left',buttons:1,clickCount:1});
  await p.mouse('mouseMoved',1040,320,{button:'left',buttons:1});
  await p.mouse('mouseReleased',1040,320,{button:'left',buttons:0,clickCount:1});
  await send('set',{changes:{height:4}});
  await until('s.outputs.stations===32 && s.outputs.yawOffset>.2');
  assert.notDeepEqual((await read()).s.outputs.cameraEye,base.s.outputs.cameraEye);
  await send('jump',{key:'end',at:.4});check(await read(),'seek');
  await send('back');assert.equal((await read()).s.chapter,'expand');
  await send('next');assert.equal((await read()).s.chapter,'end');
  await p.ev(`wl.io.feedback({...wl.io.state(),id:'live',src:${JSON.stringify(src)},text:'补充讲解',duration:2})`);
  await send('resume');
  await until('m.tracks.some(x=>x.id==="live" && x.time>0 && !x.paused && !x.error)');
  await send('restore',{key:'anchor'});
  const restored=await read();check(restored,'restored');
  assert.deepEqual(pose(restored),pose(base));assert.ok(!restored.m.tracks.some(x=>x.id==='live'));
  await send('resume');
  await until('s.blocked && s.chapter==="choice"');
  await send('save',{key:'decision'});
  const decision=await read();check(decision,'wait');
  assert.deepEqual(decision.events.map(e=>e.id),['intro','point','choice']);
  const signals=decision.m.events.filter(e=>e.id==='signal').map(e=>e.event);
  assert.deepEqual(signals,['start','end']);
  const prior=new Map();
  for(const more of [false,true,false,true]){
    await send('restore',{key:'decision'});
    assert.deepEqual(pose(await read()),pose(decision));
    await send('set',{changes:{more}});
    const first=(await read()).m.events.length;
    await send('resume');
    const route=more?'expand':'keep';
    await until(`s.chapter==="${route}" && s.outputs.stations===${more?24:8}`);
    await until('s.chapter==="end"');
    const end=await read();check(end,route);
    assert.equal(end.s.outputs.stations,more?24:8);
    assert.ok(await p.ev(`document.querySelector('.intro p').textContent.includes('${more?24:8} 个观测站')`));
    await until('s.chapter==="intro" && m.tracks[0].time>0 && !m.tracks[0].paused');
    await send('pause');
    const round=await read();check(round,'loop');
    const events=round.events.map(e=>e.id);
    assert.deepEqual(events,['intro','point','choice',route,'end','intro']);
    const transitions=round.m.events.slice(first).map(e=>[e.id,e.event]);
    assert.deepEqual(transitions.filter(([id])=>id==='summary'),[['summary','start'],['summary','end']]);
    for(const id of ['words','voice'])assert.deepEqual(transitions.filter(([key])=>key===id),[[id,'start']]);
    assert.equal(transitions.length,4);
    if(prior.has(route))assert.deepEqual([events,transitions],prior.get(route));
    prior.set(route,[events,transitions]);
  }
  assert.deepEqual(p.errors(),[]);
  t.diagnostic(JSON.stringify({intervals:{intro:[0,2],choice:[0,.5],end:[0,1]},samples,signals,paths:Object.fromEntries(prior)}));
});

// Check the actual inscription, with no display or wall clock in the integrator test.
test('05-A2 release preserves the lettering state and changes its trajectory with mass and damping',t=>{
  const c=compile(join(ROOT,'examples/launch/main.wl'));
  function trace(mass,damping){
    const p=instantiate(c);
    p.init();
    const {api}=ports(p);
    api.write({chapter:1,progress:.43,mass,damping});
    p.tick();
    p.pointer(1,0,0,0,0,0);
    p.pointer(0,.32,0,.32,0,0);
    for(let i=0;i<9;i++)p.tick();
    const sample=()=>[api.read().lettering[0],api.read().speed[0]];
    const [x,v]=sample();
    assert.ok(api.read().held && x>.1 && Math.abs(v)>.01);
    p.pointer(2,.32,0,0,0,0);
    assert.deepEqual(sample(),[x,v]);
    const dt=c.meta.tick;
    const next=(v*mass-x*51*dt)/(mass+dt*(damping+51*dt));
    p.tick();
    const [x1,v1]=sample();
    assert.ok(!api.read().held && Math.abs(v1-next)<1e-5 && Math.abs(x1-x-dt*next)<1e-6);
    for(let i=1;i<30;i++)p.tick();
    return [[x,v],[x1,v1],sample()];
  }
  const baseline=trace(1,7),heavy=trace(3,7),damped=trace(1,18);
  for(const [m,d,expected] of [[1,7,baseline],[3,7,heavy],[1,18,damped]])assert.deepEqual(trace(m,d),expected);
  assert.deepEqual(baseline[0],damped[0]);
  for(const variant of [heavy,damped])assert.ok(Math.abs(variant[2][0]-baseline[2][0])>.01);
  t.diagnostic(JSON.stringify({dt:c.meta.tick,baseline,heavy,damped}));
});

// Sample the live DOM at known times without real-time timer jitter.
test('01-A3 real font fallback, paragraph geometry, exact number reflow, word/line staggering and spatial motion',async t=>{
  const browser=await launch({width:1280,height:720,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  const dir=join(ROOT,'examples/typebook');
  const font=JSON.parse(readFileSync(join(dir,'Tide.json')));
  const bytes=readFileSync(join(dir,font.src)).toString('base64');
  const info=await p.ev(`(async()=>{
    const root=document.body,create=${createTypography};
    const face=new FontFace('Tide SC','url(data:font/woff2;base64,${bytes})');
    document.fonts.add(await face.load());
    root.style.cssText='font:20px/1.5 "Tide SC",sans-serif;background:white;color:black;';
    const ty=create(root,{fonts:[${JSON.stringify(font)}]});
    const frame=t=>ty.frame({elapsed:t,time:t,simulation:t,index:0});
    let value='-1234.5';
    function add(id,node){
      const el=document.createElement('div');
      el.id=id;el.className='text';el.dataset.id=id;root.append(el);
      const update=ty.mount(el,{id,...node},v=>v==='value'?value:v);
      update();return {el,update};
    }
    add('missing',{text:'潮Ω',flow:{indent:2,leading:1.5},align:'left'});
    const amount=add('amount',{flow:{transition:1},rich:[
      {text:'value',format:{minDigits:3,prefix:'¥',suffix:' 元'}},{text:' / A'}
    ]});
    add('words',{text:'east west',lang:'en',motion:{unit:'word',duration:1,stagger:.5}});
    add('lines',{text:'AB\\nCD',motion:{unit:'line',duration:1,stagger:.5}});
    add('space',{text:'A',motion:{unit:'run',duration:1,path:[[0,0,0],[80,14,8],[120,-6,0]]}});
    const amounts=()=>amount.el.querySelector('[data-run="0"]').textContent;
    const neighbor=amount.el.querySelector('[data-run="1"]');
    const x=()=>neighbor.getBoundingClientRect().x;
    const position=()=>document.querySelector('#space [data-unit]').style.transform;
    const opacity=id=>[...document.querySelectorAll('#'+id+' [data-unit]')].map(u=>+u.style.opacity);
    frame(0);
    const from=amounts(),start=x();
    value='-9007199254740993.123456';
    amount.update();frame(0);
    const initial=x();
    frame(.5);
    const middle=x(),words=opacity('words'),lines=opacity('lines'),path=position();
    frame(1);
    const end=x();
    const missing=ty.diagnose().find(d=>d.code==='MISSING_GLYPH' && d.object==='missing');
    const block=document.querySelector('#missing p');
    const indent=block.firstElementChild.getBoundingClientRect().left-block.getBoundingClientRect().left;
    return {missing,from,to:amounts(),start,initial,middle,end,words,lines,path,finish:position(),indent,
      leading:getComputedStyle(block).lineHeight,stable:neighbor.isConnected};
  })()`);
  assert.deepEqual(info.missing.missing,['Ω']);
  assert.equal(info.indent,40);assert.equal(info.leading,'30px');
  assert.equal(info.from,'¥-1,234.500 元');
  assert.equal(info.to,'¥-9,007,199,254,740,993.123456 元');
  assert.ok(info.stable && Math.abs(info.initial-info.start)<.1 && info.end>info.start+40);
  assert.ok(Math.abs(info.middle-(info.start+info.end)/2)<.1);
  assert.deepEqual(info.words,[.5,0]);assert.deepEqual(info.lines,[.5,.5,0,0]);
  assert.match(info.path,/translate3d\(80px, 14px, 8px\)/);
  assert.match(info.finish,/translate3d\(120px, -6px, 0px\)/);
  await p.cdp('DOM.enable');await p.cdp('CSS.enable');
  const {root}=await p.cdp('DOM.getDocument');
  const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#missing [data-run]'});
  const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
  assert.ok(fonts.some(f=>f.isCustomFont && f.glyphCount===1));
  assert.ok(fonts.some(f=>!f.isCustomFont && f.glyphCount===1));
  assert.deepEqual(p.errors(),[]);
  t.diagnostic(JSON.stringify({info,fonts}));
});

// pre-wrap can hang a trailing space outside a line. Measure the visible words.
function wordRects(block){
  const range=document.createRange(),source=block.querySelector('[data-run]').firstChild;
  const result=[];
  for(const match of source.data.matchAll(/\S+/g)){
    range.setStart(source,match.index);
    range.setEnd(source,match.index+match[0].length);
    result.push(...range.getClientRects());
  }
  return result;
}

test('01.02.08 live paragraph fragments wrap around an image and chart at two widths',async t=>{
  const browser=await launch({width:1160,height:920,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  const results=await p.ev(`(async()=>{
    const root=document.body,create=${createTypography},makeChart=${createChart};
    root.style.cssText='font:16px/1.5 sans-serif;background:white;color:black;';
    const ty=create(root),rows=[];
    for(const [id,side] of [['image','left'],['chart','right']]){
      const block=document.createElement('div');
      block.className='text';block.dataset.id='body-'+id;
      const media=document.createElement(id==='image'?'img':'div');
      media.dataset.id=id;root.append(block,media);
      if(id==='image'){
        media.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="204" height="140" viewBox="0 0 204 140"><circle cx="102" cy="70" r="68"/></svg>');
        await media.decode();
      }
      const avoid=[{id,width:204,height:140,side,margin:8}];
      ty.mount(block,{id:block.dataset.id,flow:{leading:1.5,avoid},text:'With the tide turning, a new waterline appears. '.repeat(12)},v=>v)();
      rows.push({block,media,id,side});
    }
    const frame=()=>ty.frame({elapsed:0,time:0,simulation:0,index:0});
    frame();
    const chart=makeChart(rows[1].media);
    chart.update({type:'column',rows:[{key:'a',value:3},{key:'b',value:7}]});
    const readings=[];
    for(const width of [960,488]){
      for(const {block} of rows)block.style.width=width+'px';
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      frame();chart.frame(0);
      for(const {id,block,media,side} of rows){
        const m=media.getBoundingClientRect();
        const lines=(${wordRects})(block);
        const beside=lines.filter(r=>r.top<m.bottom && r.bottom>m.top);
        const clear=beside.every(r=>side==='left'?r.left>=m.right:r.right<=m.left);
        readings.push({id,width,box:[m.width,m.height],lines:new Set(lines.map(r=>r.top)).size,beside:new Set(beside.map(r=>r.top)).size,clear});
      }
    }
    chart.destroy();ty.destroy();
    return readings;
  })()`);
  for(const row of results){
    assert.deepEqual(row.box,[204,140],JSON.stringify(results));
    assert.ok(row.beside>=3 && row.clear,JSON.stringify(row));
    if(row.width===488)assert.ok(row.lines>results.find(r=>r.id===row.id).lines);
  }
  t.diagnostic(JSON.stringify(results));
});

test('01.02.08 a moving projected model rewraps existing text on either side and releases its space',async t=>{
  const browser=await launch({width:960,height:640,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  const results=await p.ev(`(()=>{
    const root=document.body,create=${createTypography};
    root.style.cssText='margin:0;width:960px;height:640px;font:18px/1.5 sans-serif';
    const ty=create(root),block=document.createElement('div');
    block.dataset.id='report';root.append(block);
    const text='We use the long shadow of the clock tower to estimate the position of the sun. '.repeat(18);
    let projected=null;
    const update=ty.mount(block,{id:'report',text,flow:{leading:1.5,avoid:[{bounds:'outputs.box',margin:8}]}},
      v=>v,path=>path==='outputs.box'?projected:null);
    const samples=[];
    for(const rect of [[.02,.1,.33,.2],[.64,.05,.31,.28],[1.1,.1,.25,.2]]){
      projected=rect;update();
      ty.frame({elapsed:0,time:0,simulation:0,index:0});
      const [x,y,w,h]=rect.map((v,i)=>v*(i%2?640:960));
      const lines=(${wordRects})(block);
      const beside=lines.filter(r=>r.top<y+h && r.bottom>y);
      samples.push({rect,beside:new Set(beside.map(r=>r.top)).size,lines:new Set(lines.map(r=>r.top)).size,
        left:Math.min(...beside.map(r=>r.left)),right:Math.max(...beside.map(r=>r.right)),
        clear:beside.every(r=>r.left>=x+w||r.right<=x)});
    }
    ty.destroy();
    return samples;
  })()`);
  for(const row of results)assert.ok(row.beside>2 && row.clear,JSON.stringify(results));
  const [left,right,gone]=results;
  assert.ok(left.left>=344 && right.right<=607,JSON.stringify(results));
  assert.ok(gone.left===0 && gone.right>860 && gone.lines<left.lines && gone.lines<right.lines,JSON.stringify(results));
  t.diagnostic(JSON.stringify(results));
});
