import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLedger} from '../runtime/ledger.js';
import {annualReference} from '../toolkits/ledger/reference.mjs';

const fixture = () => JSON.parse(readFileSync(new URL('../examples/annual/ledger.json',import.meta.url),'utf8'));
const source = {id:'orders',version:3,asOf:'2026-01-02T12:00:00Z'};
const book = (columns,rows,formulas={},extra={}) =>
  createLedger({name:'orders',key:'id',source,columns:{id:{type:'text'},...columns},rows,formulas,...extra});
const integer = {type:'integer'};
const cents = {type:'decimal',unit:'元',currency:'CNY',scale:2};
const problem = (code,path) => e => e.code === code && typeof e.path === 'string' && (!path || e.path === path);
const roundTrip = x => JSON.parse(JSON.stringify(x));

test('annual baseline, S0 rerun, S1 intervention and parallel plan use independent full reference',()=>{
  const spec = fixture(), l = createLedger(spec), s0 = roundTrip(l.snapshot());
  const base = l.totals();
  assert.deepEqual(base,annualReference(spec.rows));
  assert.equal(base.profit,'500');
  assert.equal(base.growth,'25');
  assert.equal(l.totals({region:'东区'}).profit,'350');
  assert.equal(l.totals({region:'东区',product:'A'}).profit,'200');
  assert.deepEqual(l.groups('region').map(g=>[g.region,g.profit]),[['东区','350'],['西区','150']]);
  assert.equal(l.groups(['product','region']).length,4);
  const b = l.fork('rerun',s0);
  b.update({params:{rise:20}});
  assert.deepEqual(b.totals(),annualReference(spec.rows,{rise:'20'}));
  assert.deepEqual([b.totals().h1Profit,b.totals().profit,b.totals().margin],['120','300','20']);
  assert.equal(l.compare(b).delta.profit,'-200');
  b.update({params:{rise:'10'}});
  assert.equal(b.totals().profit,'400');
  assert.equal(l.totals().profit,'500');
  l.update({params:{settled:true}});
  const s1 = l.snapshot();
  for (const [rise,profit,rerun] of [['20','380','300'],['7','458','430'],['10','440','400']]) {
    l.update({params:{rise}});
    b.update({params:{rise}});
    assert.equal(l.totals().profit,profit);
    assert.equal(b.totals().profit,rerun);
    assert.equal(l.totals().h1Profit,'200');
    if (rise==='10') assert.equal(l.totals().h2Cost,'660');
    assert.deepEqual(l.totals(),annualReference(spec.rows,{rise,settled:true}));
  }
  l.restore(roundTrip(s1));
  assert.deepEqual(l.totals(),base);
  assert.deepEqual(l.params,{settled:true,rise:'0',firstShare:'40'});
  assert.equal(b.totals().profit,'400');
});

test('all labels, totals, and stable keys agree after replacements, edits, reorder, deletion, insert and undo',()=>{
  const spec = fixture(), l = createLedger(spec), saved = l.snapshot();
  const check = rows => {
    const actual = l.totals(), reference = annualReference(rows,l.params);
    assert.deepEqual(actual,reference);
    for (const [k,v] of Object.entries(reference)) assert.equal(l.format(k,actual[k]),v ?? '—');
    for (const {region,product} of rows) {
      const slice = rows.filter(r=>r.region===region && r.product===product);
      assert.deepEqual(l.totals({region,product}),annualReference(slice,l.params));
    }
  };
  const rows = structuredClone(spec.rows);
  const selected = l.rows({where:{id:'WA'}})[0];
  l.update({patch:[{id:'EA',baseCost:'301'}]});
  rows[0].baseCost='301';
  assert.equal(l.stats.visited,1);
  assert.ok(l.stats.formulas > 0 && l.stats.formulas < Object.keys(spec.formulas).length);
  check(rows);
  l.update({remove:['WB']});
  rows.pop();
  check(rows);
  const extra = {...rows[0],id:'X',region:'新',baseCost:'1.003005',revenue:'7.000001'};
  l.update({insert:[extra],params:{rise:'17.3649',firstShare:'39.9876'}});
  rows.push(extra);
  check(rows);
  const sorted = l.rows({sort:'profit',desc:true});
  assert.deepEqual(sorted.find(r=>r.id==='WA').region,selected.region);
  assert.equal(sorted.at(-1).id,'X');
  const version = l.version;
  l.rows({sort:'region'});
  assert.equal(l.version,version);
  l.update({rows:rows.reverse()});
  assert.deepEqual(l.rows().map(r=>r.id),rows.map(r=>r.id));
  assert.equal(l.stats.formulas,0);
  check(rows);
  l.update({patch:[{id:'X',region:'新二'}]});
  assert.deepEqual(l.stats,{visited:1,changed:1,formulas:0,aggregates:0});
  l.restore(saved);
  check(spec.rows);
  assert.deepEqual(l.rows({where:{id:'WA'}})[0],selected);
});

test('deterministic replacement series exercises rounding, zero denominators and negative growth',()=>{
  const spec = fixture(), l = createLedger(spec);
  let x=701;
  const random = () => (x=(x*48271)%2147483647);
  for (let i=0;i<80;i++) {
    const r = spec.rows[random()%4];
    r.revenue = i%8===0 ? '0' : random()+'.'+String(random()%1000000).padStart(6,'0');
    r.baseCost = String(random()%1000000);
    r.priorRevenue = i%3===0 ? r.priorCost : String(random()%100);
    const params = {rise:String(random()%350 - 100),settled:!!(i%2),firstShare:String(random()%101)};
    l.update({patch:[r],params});
    assert.deepEqual(l.totals(),annualReference(spec.rows,params));
    assert.deepEqual(l.totals({id:r.id}),annualReference([r],params));
  }
});

test('integer display and decimal text never round-trip through a float',()=>{
  const file = {format:'json',data:'[{"id":"a","n":100000001,"v":900719925474099312345.67}]'};
  const l=book({n:integer,v:cents},file,{out:{expr:['+','n',0],scale:0}});
  assert.equal(l.totals().v,'900719925474099312345.67');
  assert.equal(l.format('v',l.totals().v,{group:true,unit:true}),'900,719,925,474,099,312,345.67元');
  const token=l.request('set');
  l.receive(roundTrip(token),{insert:[{id:'b',n:100000001,v:'0.33'}]});
  assert.equal(l.totals().v,'900719925474099312346');
  assert.equal(l.format('v',l.totals().v,{fixed:true}),'900719925474099312346.00');
  assert.equal(l.format('out',roundTrip(l.rows())[1].out),'100000001');
  assert.equal(l.totals().n,'200000002');
  for (const n of [1.25,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,'1e3',' 1','-'])
    assert.throws(()=>l.update({patch:[{id:'a',n}]}),problem('TYPE'));
  assert.throws(()=>l.update({patch:[{id:'a',v:'0.001'}]}),problem('SCALE'));
});

test('negative ties, rational intermediates, signed comparisons and cent precision',()=>{
  const vals = ['1.005','1.015','-1.005','-1.015','-0.005','0.005'];
  const l=book({v:{type:'decimal',scale:3}},vals.map((v,i)=>({v,id:String(i)})),{
    even:{expr:'v'},away:{expr:'v',round:'half-away'},trunc:{expr:'v',round:'toward-zero'},
    exact:{expr:['*',['/','v',3],3],scale:3},
    negative:{expr:['if',['<',['/',1,'v'],0],1,0],scale:0}
  });
  const column = k => l.rows().map(r=>r[k]);
  assert.deepEqual(column('even'),['1','1.02','-1','-1.02','0','0']);
  assert.deepEqual(column('away'),['1.01','1.02','-1.01','-1.02','-0.01','0.01']);
  assert.deepEqual(column('trunc'),['1','1.01','-1','-1.01','0','0']);
  assert.deepEqual(column('exact'),vals);
  assert.deepEqual(column('negative'),['0','0','1','1','1','0']);
});

test('reject unit and period mismatch, cycles, undefined references, invalid dates and type failures before use',()=>{
  for (const [expr,code] of [
    [['+','priorRevenue','baseCost'],'PERIOD'],
    [['-','revenue','rise'],'UNIT'],
    [['+','revenue','settled'],'TYPE'],
    [['if','rise',0,'revenue'],'TYPE'],
    [['adjust','revenue','baseCost'],'UNIT'],
    [['+','missing',1],'FIELD'],
    [['js','revenue',1],'FORMULA']]) {
    const spec=fixture();
    spec.formulas.x={expr};
    assert.throws(()=>createLedger(spec),problem(code));
  }
  const spec=fixture();
  spec.columns.baseCost.currency='USD';
  assert.throws(()=>createLedger(spec),problem('UNIT'));
  assert.throws(()=>book({},[],{a:{expr:'b'},b:{expr:'a'}}),problem('CYCLE'));
  assert.throws(()=>book({},[],{m:{expr:'1',scale:25}}),problem('SCALE'));
  const dates = book({d:{type:'date',period:'Q1'}},[],{},{periods:{Q1:['2024-01-01','2024-03-31']}});
  dates.update({insert:[{id:'ok',d:'2024-02-29'}]});
  assert.throws(()=>dates.update({insert:[{id:'x',d:'2024-02-30'}]}),problem('DATE'));
  assert.throws(()=>dates.update({insert:[{id:'x',d:'2024-04-01'}]}),problem('PERIOD'));
});

test('all failures provide a field location and preserve previous data, parameters and version',()=>{
  const l = createLedger(fixture()), before = l.snapshot();
  for (const [batch,code] of [
    [{insert:[{id:'EA'}]},'DUPLICATE'],
    [{remove:['EA'],patch:[{id:'EA',baseCost:'50'}]},'DUPLICATE'],
    [{remove:['EA','none']},'KEY'],
    [{patch:[{id:'EA',baseCost:'123'},{id:'EB',revenue:null}]},'MISSING'],
    [{patch:[{id:'EA',baseCost:'-0.01'}]},'RANGE'],
    [{patch:[{id:'EA',baseCost:{unit:'元',value:1}}]},'UNIT'],
    [{patch:[{id:'EA',baseCost:{currency:'USD',value:1}}]},'UNIT'],
    [{patch:[{id:'EA',baseCost:{period:'prior',value:1}}]},'PERIOD'],
    [{params:{rise:2,settled:1}},'TYPE'],
    [{params:{rise:1001}},'RANGE'],
    [{patch:[{id:'EA',profit:0}]},'FIELD'],
    [{insert:[{id:'extra'}]},'MISSING'],
    [{patch:[{id:'EA',revenue:'1'+'0'.repeat(32)}]},'OVERFLOW'],
    [{rows:[],remove:[]},'BATCH']
  ]) {
    assert.throws(()=>l.update({params:{rise:8},...batch}),problem(code));
    assert.deepEqual(l.snapshot(),before);
  }
  l.update({patch:[{id:'EA',baseCost:{value:'100',unit:'万元',currency:'CNY',period:'budget'}}]});
  assert.equal(l.totals().profit,'700');
});

test('row and aggregate failures roll back the entire staged transaction',()=>{
  const l = book({x:{...integer,precision:2},y:integer},[{id:'a',x:50,y:2},{id:'b',x:40,y:3}],
    {r:{expr:['/','x','y'],aggregate:'formula'}});
  const before=l.snapshot();
  assert.throws(()=>l.update({patch:[{id:'a',x:60}]}),problem('OVERFLOW','totals.x'));
  assert.throws(()=>l.update({patch:[{id:'a',y:0}]}),problem('ZERO','rows.a.r'));
  assert.throws(()=>l.update({patch:[{id:'a',y:-3}]}),problem('ZERO','totals.r'));
  assert.deepEqual(l.snapshot(),before);
  assert.equal(l.totals().r,'18');
  l.update({patch:[{id:'a',x:90},{id:'b',x:0}]});
  assert.equal(l.totals().x,'90');
});

test('missing values and empty tables show unavailable results, never fabricated zeroes',()=>{
  const l=book({x:{...integer,nullable:true},n:integer},[],
    {f:{expr:['/','x','n'],aggregate:'formula',zero:'null'}});
  assert.deepEqual(l.totals(),{x:null,n:null,f:null});
  assert.deepEqual(l.groups('id'),[]);
  l.update({insert:[{id:'a',n:1,x:null},{id:'b',n:0,x:2}]});
  assert.deepEqual(l.totals(),{x:null,n:'1',f:null});
  assert.equal(l.format('f',l.totals().f),'—');
  l.update({patch:[{id:'a',x:0}]});
  assert.equal(l.totals().f,'2');
  assert.equal(l.rows({where:{id:'b'}})[0].f,null);
  l.update({remove:['a']});
  assert.deepEqual(l.totals(),{x:'2',n:'0',f:null});
  assert.throws(()=>l.update({insert:[{id:'c',n:1}]}),problem('MISSING'));
});

test('CSV quoting, table conversion and JSON import are strict and preserve record identity',()=>{
  const cols={n:integer,label:{type:'text'},active:{type:'bool'}};
  const data='\uFEFFlabel,n,active,id\r\n"ab,""cd""\nxy",2,true,a\r\n"一",1,false,b\r\n';
  const l=book(cols,{format:'csv',data},{mix:{expr:['if',['==','label',['text','一']],'n',0]}});
  assert.equal(l.rows()[0].label,'ab,"cd"\nxy');
  assert.equal(l.rows()[1].active,false);
  assert.equal(l.totals().mix,'1');
  for (const [format,data,code] of [
    ['csv','id,label,n,active\na,x,1','FIELD'],
    ['csv','id,id,n,active','FIELD'],
    ['csv','id,label,n,active\na,"x,3,true','CSV'],
    ['csv','id,label,n,active\na,"x"z,4,true','CSV'],
    ['csv','id,label,n,active\na,ok,4,true\na,dup,2,false','DUPLICATE'],
    ['json','[1,2,]','JSON'],
    ['json','[{"id":"x","n":1.000000000000000001,"active":true,"label":"x"}]','SCALE']
  ]) assert.throws(()=>l.update({rows:{format,data}}),problem(code));
  assert.equal(l.version,0);
  l.update({rows:{format:'table',data:[['n','label','active','id'],[5,'abc','true','c']]}});
  assert.equal(l.rows()[0].active,true);
  assert.equal(l.totals().n,'5');
});

test('live data requires contiguous source versions. Offline exploration and guarded resumption do not double count',()=>{
  const l=book({amount:cents},[{id:'a',amount:'10'}]);
  const next = {...source,version:4};
  const batch = {insert:[{id:'b',amount:'20'}]};
  const token = l.request('load');
  l.disconnect();
  assert.throws(()=>l.receive(token,batch,next),problem('STALE'));
  assert.equal(l.source.status,'offline');
  for (const bad of [source,{...next,version:5},{...next,id:'other'},{...next,asOf:'2026-01-01T00:00:00Z'}])
    assert.throws(()=>l.push(bad,batch),problem('VERSION'));
  assert.throws(()=>l.push(next,{insert:[{id:'a',amount:20}]}),problem('DUPLICATE'));
  assert.equal(l.source.version,3);
  assert.equal(l.totals().amount,'10');
  const req=l.request('load');
  l.receive(roundTrip(req),batch,next);
  assert.equal(l.source.status,'live');
  assert.throws(()=>l.receive(req,batch,next),problem('STALE'));
  assert.throws(()=>l.push(next,batch),problem('VERSION'));
  assert.equal(l.totals().amount,'30');
});

test('snapshots, branch isolation, diagnostics and delayed responses use only public data',()=>{
  const spec=fixture(), l=createLedger(spec);
  const token=l.request('x'), b=l.fork('b');
  assert.throws(()=>b.receive(token,{params:{rise:19}}),problem('STALE'));
  const snapshot=l.snapshot();
  b.update({patch:[{id:'EB',revenue:0}]});
  assert.equal(b.totals().profit,'100');
  assert.equal(l.totals().profit,'500');
  l.restore(snapshot);
  assert.throws(()=>l.receive(token,{params:{rise:19}}),problem('STALE'));
  const newer=l.request('y');
  l.update({params:{rise:6}});
  assert.throws(()=>l.receive(newer,{params:{rise:19}}),problem('STALE'));
  const prior=l.request('a'), newest=l.request('b');
  assert.throws(()=>l.receive(prior,{}),problem('STALE'));
  assert.throws(()=>l.receive({...newest,branch:'fake'},{}),problem('STALE'));
  l.receive(newest,{params:{rise:0}});
  const t=l.trace('margin',{region:'东区'});
  assert.deepEqual(t.graph.margin.deps,['profit','revenue']);
  assert.equal(t.graph.profit.currency,'CNY');
  assert.deepEqual(t.rows,spec.rows.slice(0,2));
  assert.equal(t.value,'38.8889');
  const before=l.snapshot();
  t.graph.margin.expr[0]='malformed';
  l.schema.columns.revenue.scale=0;
  l.rows()[0].profit='broken';
  spec.rows[0].baseCost=0;
  snapshot.rows[0].baseCost=0;
  assert.deepEqual(l.snapshot(),before);
  assert.throws(()=>l.restore({...snapshot,model:'x'}),problem('SNAPSHOT'));
  assert.throws(()=>l.restore({...snapshot,rows:[{id:'x'}]}),problem('MISSING'));
  assert.deepEqual(l.snapshot(),before);
});
