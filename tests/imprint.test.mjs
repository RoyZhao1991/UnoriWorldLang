import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {diagnose,mem,src} from './util.mjs';

const decl='imprint beam[3] from "source.reading" to "chart.row"';
const output='output value:i32=42';
const binding='{outputs.value}';
const label=(text=binding)=>({id:'source',kind:'text',rich:[{text:'Amount '},{id:'reading',text}]});
const chart=(value=binding)=>({id:'chart',kind:'chart',type:'column',rows:[{key:'row',label:'A',value}]});
const chapter=(nodes,id='one')=>({id,title:id,nodes});
function scene({top=output,statement=decl,data=binding,chapters=[chapter([label(data),chart(data)])],extra={}}={}){
  return top+'\n'+statement+'\npresentation '+JSON.stringify({...extra,chapters})+'\n';
}
const rejects=(source,code='E0470',more)=>{
  const ds=diagnose(source,more);
  assert.ok(ds.some(d=>d.code===code),source+'\n'+JSON.stringify(ds));
};
const ledger={name:'Demo',key:'id',source:{id:'local',version:1,asOf:'2026-12-27T00:00:00Z'},
  columns:{id:{type:'text'},amount:{type:'integer'}},rows:[{id:'A',amount:'42'}]};

test('imprint: nested runs, optional targets and constant sizes expose separate read-only slots',()=>{
  const nodes=[{id:'panel',kind:'group',nodes:[label(),chart()]},{id:'caption',kind:'text',rich:[{id:'title',text:'Hello'}]}];
  const source=scene({top:output+'\nconst N:i32=2',statement:
    decl.replace('[3]','[N+1]')+'\nimprint letters[5] from "caption.title"',chapters:[chapter(nodes)]});
  const c=compile(mem,{...src(source),portable:true});
  assert.deepEqual(c.diags.json(),[]);
  const [b,a]=c.meta.imprints;
  assert.deepEqual([b.owner,b.run,b.chart,b.key,b.count,b.text],['source','reading','chart','row',3,binding]);
  assert.deepEqual([a.owner,a.run,a.chart,a.key,a.count,a.text],['caption','title',null,null,5,'Hello']);
  assert.deepEqual(c.report.imprints[0].slots,['beam','beam_box','beam_target','beam_clusters','beam_status','beam_selected']);
  const [group,caption]=c.meta.presentation.chapters[0].nodes;
  assert.equal(group.nodes[0].rich[1].nowrap,true);
  assert.equal(caption.rich[0].nowrap,true);
  assert.ok(!group.nodes[0].rich[0].nowrap);
  const occupied=new Set();
  for(const {count,addresses} of [a,b]){
    for(const [slot,n] of Object.entries({points:count*4,box:4,target:4,clusters:1,status:1,selected:1})){
      const addr=addresses[slot];
      assert.ok(Number.isInteger(addr)&&addr%4===0&&addr>=0&&addr+4*n<=c.meta.stateRange[0]);
      for(let i=0;i<n;i++){
        const word=addr+4*i;
        assert.ok(!occupied.has(word));occupied.add(word);
      }
    }
  }
  assert.deepEqual(Object.keys(c.meta.state),['main.value']);
  assert.deepEqual(c.meta.ports.map(x=>x.name),['value']);
});

test('imprint: Wasm view and helper consume actual addresses outside the hash and rewind interval',()=>{
  const source=scene({top:output+'\ninput index:i32=1'})+`
uniform point:vec4=vec4(0.0)
uniform bounds:vec4=vec4(0.0)
uniform bar:vec4=vec4(0.0)
uniform info:vec4=vec4(0.0)
fn readPoint(i:i32)->vec4{return beam[i]}
fn header()->vec4{return vec4(f32(beam_clusters),f32(beam_status),f32(beam_selected),f32(len(beam)))}
on tick(_dt){value+=1}
on view(_a){
  point=readPoint(index)
  bounds=beam_box
  bar=beam_target
  info=header()
}`;
  for(const opt of [false,true]){
    const c=compile(mem,{...src(source),opt,portable:true,verify:validate});
    if(opt)assert.ok(c.proof.ok);
    const p=instantiate(c);p.init();
    const [start,end]=p.meta.rewind;
    assert.deepEqual([start,end],p.meta.stateRange);
    const state=new Uint8Array(p.X.memory.buffer,start,end-start);
    const saved=state.slice(),initial=p.hash();
    const a=p.meta.imprints[0].addresses;
    const read=name=>{
      const at=c.prog.uniforms.find(s=>s.name===name).addr>>2;
      return [...p.f32.subarray(at,at+4)];
    };
    p.f32.set([1,2,3,4,5,6,7,8,9,10,11,12],a.points>>2);
    p.f32.set([10,20,30,40],a.box>>2);
    p.f32.set([50,60,70,80],a.target>>2);
    p.i32[a.clusters>>2]=2;
    p.i32[a.status>>2]=3;
    p.i32[a.selected>>2]=1;
    p.view(0,1920,1080);
    assert.deepEqual(read('point'),[5,6,7,8]);
    assert.deepEqual(read('bounds'),[10,20,30,40]);
    assert.deepEqual(read('bar'),[50,60,70,80]);
    assert.deepEqual(read('info'),[2,3,1,3]);
    assert.equal(p.hash(),initial);
    p.tick();assert.equal(p.state('main.value'),43);
    p.i32[a.selected>>2]=0;
    p.f32[(a.points>>2)+4]=12.25;
    state.set(saved);p.view(0,640,360);
    assert.equal(p.state('main.value'),42);
    assert.equal(p.hash(),initial);
    assert.deepEqual(read('info'),[2,3,0,3]);
    assert.deepEqual(read('point'),[12.25,6,7,8]);
    p.i32[p.meta.state['main.index'].addr>>2]=3;
    assert.throws(()=>p.view(),/index out of range/);
  }
});

test('imprint: reject writes and static out-of-bounds reads for every slot kind',()=>{
  for(const op of ['beam[0]=vec4(0.0)','beam[1].z+=1.0','beam_box=vec4(0.0)',
    'beam_target.x=0.0','beam_clusters=8','beam_status+=1','beam_selected=false'])
    rejects(scene()+'on view(_a){'+op+'}','E0226');
  for(const i of [-1,3])rejects(scene()+'on view(_a){let _v=beam['+i+']}','E0216');
});

test('imprint: the view-only effect survives indirect calls and cannot feed simulation, geometry or GPU code',()=>{
  for(const extra of [
    'on tick(_dt){value=beam_status}',
    'on start {value=beam_clusters}',
    'on key "KeyA" down {let _x=beam_selected}',
    'fn read()->f32{return beam_target.x}\nfn middle()->f32{return read()}\non view(_a){let _a0=middle()}\non tick(_dt){value=i32(middle())}',
    'state frozen:vec4=beam[0]',
    'const fixed:vec4=beam_box',
    'world {let _v=beam_selected}',
    'mesh Shape {let _v=beam[0]}',
    'material Paint {surface(f){return Surface{normal:f.normal,albedo:beam_target.xyz}}}',
    'storage dst:[vec4;1]\ncompute update(i) frame -> dst{return beam[i]}'
  ])rejects(scene()+extra,'E0240');
  rejects(scene()+'input flag:i32=0\n@on_change fn sync(){value=flag+beam_clusters}','E0465');
});

test('imprint: late-bound helper effects cannot leak into initial values',()=>{
  for(const init of ['state frozen:i32=read()','uniform frozen:i32=read()','const frozen:i32=read()',
    'state frozen:[i32;2]=[read(),read()]','const frozen:[i32;2]=[read(),read()]'])
    rejects(scene()+init+'\nfn read()->i32{return nested()}\nfn nested()->i32{return i32(beam[0].x)}','E0240');
  assert.deepEqual(diagnose(scene()+'state frozen:i32=read()\nfn read()->i32{return 2}'),[]);
});

test('imprint: declaration scope, count, path, names and aggregate size are checked before allocation',()=>{
  for(const n of ['0','-2','1048577','value'])rejects(scene({statement:decl.replace('[3]','['+n+']')}));
  for(const n of ['2.0','true'])rejects(scene({statement:decl.replace('[3]','['+n+']')}),'E0203');
  assert.deepEqual(diagnose(scene({statement:decl.replace('[3]','[1048576]')})),[]);
  rejects(scene({statement:'pub '+decl}));
  rejects(scene({statement:decl.replace('source.reading','source')}));
  rejects(scene({statement:decl.replace('chart.row','chart.row.extra')}));
  rejects(scene({statement:decl+'\nimprint duplicate[4] from "source.reading"'}));
  const extra={id:'extra',kind:'text',rich:[{id:'word',text:'Area'}]};
  rejects(scene({statement:decl.replace('[3]','[1048576]')+'\nimprint second[1] from "extra.word"',
    chapters:[chapter([label(),chart(),extra])]}));
  rejects(scene()+'state beam_status:i32=0','E0202');
  rejects('use other from "./piece.wl"\n'+scene({statement:''}),'E0470',{'piece.wl':decl});
  rejects(decl+'\non view(_a){}');
});

test('imprint: the same text and one keyed bar or column must coexist in each chapter',()=>{
  for(const nodes of [
    [label(),chart('{outputs.different}')],
    [label(),{...chart(),type:'line'}],
    [label(),{...chart(),rows:[]}],
    [{...label(),rich:[{id:['reading'],text:'999'},...label().rich]},chart()],
    [label(),{...chart(),rows:[...chart().rows,...chart().rows]}],
    [label(),{...chart(),series:[{key:'v'}]}],
    [label('42'),chart('42')],
    [label(),{...chart(),rows:[{...chart().rows[0],key:'different'}]}],
    [label()],[chart()],
    [{kind:'text',id:'outer',text:'no group',nodes:[label()]},chart()],
    [{...label(),vertical:true},chart()],
    [{...label(),motion:{duration:1}},chart()],
    [{...label(),rich:[{id:'reading',text:binding,motion:{duration:1}}]},chart()],
    [{...label(),rich:[...label().rich,...label().rich]},chart()]
  ])rejects(scene({chapters:[chapter(nodes)]}));
  rejects(scene({chapters:[chapter([label()]),chapter([chart()],'two')]}));
  rejects(scene({top:output+'\noutput other:i32=42',chapters:[
    chapter([label(),chart()]),chapter([label('{outputs.other}'),chart('{outputs.other}')],'two')
  ]}));
  rejects(scene({chapters:[chapter([label(),{...chart(),drill:['id'],measure:'amount'}])],extra:{ledger}}));
  const rows=[chapter([label(),chart()]),chapter([label(),{...chart(),type:'bar'}],'two')];
  assert.deepEqual(diagnose(scene({chapters:rows})),[]);
});

test('imprint: connected chart data must resolve to an existing numeric scalar',()=>{
  const numericKey={...ledger,columns:{...ledger.columns,id:{type:'integer'}},rows:[{id:'7',amount:'42'}]};
  for(const [top,data,extra] of [
    ['output n:f32=1.0','{outputs.n}'],['input n:i32=0','{values.n}'],
    ['','{values.n}',{controls:{n:{type:'f32',value:0}}}],['','{totals.amount}',{ledger}]
  ])assert.deepEqual(diagnose(scene({top,data,extra})),[]);
  for(const [top,data,extra] of [
    ['output n:bool=false','{outputs.n}'],['output n:vec2=vec2(0.0)','{outputs.n}'],
    ['state n:i32=0','{outputs.n}'],['input n:i32=0','{outputs.n}'],
    ['','{outputs.unknown}'],['','{values.unknown}'],
    ['input n:bool=true','{values.n}'],['input n:vec2=vec2(1.0)','{values.n}'],
    ['','{values.n}',{controls:{n:{type:'text',value:'42'}}}],
    ['','{totals.unknown}'],['','{totals.id}',{ledger}],['','{totals.missing}',{ledger}],
    ['','{totals.id}',{ledger:numericKey}]
  ])rejects(scene({top,data,extra}));
});

test('imprint fit exposes a read-only constraint result without adding a state field',()=>{
  const source=scene({statement:decl+' fit'});
  const c=compile(mem,{...src(source+'on view(a){let _rect=beam_fit}'),portable:true});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.report.imprints[0].placement.objective,'maximize uniform scale');
  assert.ok(c.meta.imprints[0].addresses.fit+16<=c.meta.stateRange[0]);
  rejects(source+'on tick(dt){let a=beam_fit}', 'E0240');
  rejects(scene({statement:decl+' fit',top:output+'\nstate beam_fit:i32=0'}), 'E0202');
});
