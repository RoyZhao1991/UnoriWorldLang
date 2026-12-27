import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,build} from './util.mjs';

function open(c,id='main'){
  const p=instantiate(c);p.init();
  const read=name=>p.state(id+'.'+name);
  const data=name=>{
    const s=c.prog.consts.find(s=>s.meshSample&&s.name===name);
    return p.f32.subarray(s.addr/4,s.addr/4+s.ty.n*4);
  };
  function drive(value,port='phase'){
    p.f32[c.meta.state[id+'.'+port].addr/4]=value;
    p.tick();
    p.view(0,320,320);
  }
  return {p,c,read,data,drive};
}

function acceptance(id,options={}){
  const c=compile(join(ROOT,'acceptance','04',id+'.wl'),{verify:validate,...options});
  if(options.opt!==false)assert.equal(c.proof.ok,true);
  return open(c,id);
}

function nearArray(actual,expected,tolerance=1e-6){
  assert.equal(actual.length,expected.length);
  for(let k=0;k<expected.length;k++)assert.ok(Math.abs(actual[k]-expected[k])<tolerance,
    'component '+k+' expected '+expected[k]+' received '+actual[k]);
}

test('mesh_triangles follows indexed winding, accepts forward references and checks exact arity and length',()=>{
  const asset={'plane.obj':'v 1 0 0\nv 0 1 0\nv 0 0 1\nv 0 0 0\nf 1 3 2\nf 2 4 1\n'};
  const src=(n,args)=>'const corners:[vec4;'+n+']=mesh_triangles('+args+')\nmesh Plane from "plane.obj"';
  const indices=[1,0,0,1, 0,0,1,1, 0,1,0,1, 0,1,0,1, 0,0,0,1, 1,0,0,1];
  for(const opt of [false,true])assert.deepEqual([...open(build(src(6,'Plane'),{opt},asset)).data('corners')],indices);
  assert.throws(()=>build(src(5,'Plane'),{},asset),/E0262.*requires \[vec4; 6\]/);
  for(const args of ['','Plane,Plane','Plane[1]'])assert.throws(()=>build(src(6,args),{},asset),/E0262/);
  const box=open(build('use s from "std/stock"\nconst corners:[vec4;36]=mesh_triangles(s.Block)')).data('corners');
  const unique=new Set();
  for(let k=0;k<box.length;k+=4){unique.add(box.slice(k,k+3).join(','));assert.equal(box[k+3],1);}
  assert.equal(unique.size,8);
});

test('04.01 area, cavity and disconnected solid volume ratios are stable through optimization and reinitialization',()=>{
  const a=acceptance('04.01');
  assert.equal(a.read('invalid'),0);
  assert.ok(Math.abs(a.read('island')/65536-1/8)<.01);
  assert.ok(Math.abs(a.read('outer')/65536-2/3)<.0001);
  const copy=a.data('solid').slice();
  a.p.tick();a.p.view();a.p.init();
  assert.deepEqual(a.data('solid'),copy);
  const b=acceptance('04.01',{opt:false});
  assert.deepEqual(a.data('skin'),b.data('skin'));
  assert.deepEqual(b.data('solid'),copy);
});

test('04.01 open OBJ supports surface and edge sampling, but volume requires a closed mesh',()=>{
  const assets={'mesh.obj':'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'};
  const sheet=mode=>'mesh Sheet from "mesh.obj"\nconst X:[vec4;128]=sample_mesh(Sheet,"'+mode+'")';
  for(const mode of ['surface','wire','outline']){
    const a=open(build(sheet(mode),{},assets)).data('X');
    for(let i=0;i<a.length;i+=4){
      const [x,y,z,w]=a.subarray(i,i+4);
      assert.ok(x>=0&&y>=0&&x+y<=1.000001&&z===0&&w===1);
      if(mode!=='surface')assert.ok(x===0||y===0||Math.abs(x+y-1)<1e-6);
    }
  }
  assert.throws(()=>build(sheet('volume'),{},assets),/E0262.*watertight/);
});

test('04.01 literal mesh selection, explicit direction, and source-local diagnostics',()=>{
  const mesh='use f from "std/form"\nmesh Boxes[2](k){f.box(vec3(f32(k)*4.0,0.0,0.0),vec3(1.0),NO_ROTATION)}\n';
  const code=args=>mesh+'const X:[vec4;64]=sample_mesh('+args+')';
  const x=open(build(code('Boxes[1],"outline",vec3(-1.0,0.0,0.0)'))).data('X');
  assert.ok(x.every((v,i)=>i%4!==0||v>=3&&v<=5));
  for(const args of ['Boxes[2],"surface"','Boxes,"wire"','Boxes[0],"faces"',
    'Boxes[1],"outline",vec3(0.0,0.0,0.0)','Boxes[0],"wire",vec3(1.0,1.0,1.0)']){
    assert.throws(()=>build(code(args)),/E0262/);
  }
});

test('04.02 model opacity and a checked, immutable surface mirror drive the particle cloud',()=>{
  const {drive,c,data,read,p}=acceptance('04.02');
  const [src]=c.meta.compute.buffers;
  assert.equal(src.immutable,true);
  assert.equal(src.addr,data('surfacePoints').byteOffset);
  for(const t of [0,.5,1,.5,0]){
    drive(t);
    assert.equal(read('blend'),t);
    assert.equal(p.i32[c.meta.layout.n_dyn.addr/4],t<1?1:0);
  }
});

test('04.03 distinct wire, silhouette, surface sources and normalized representation weights',()=>{
  const {drive,c,data,read}=acceptance('04.03');
  assert.equal(c.meta.compute.buffers.filter(b=>b.immutable).length,3);
  assert.notDeepEqual(data('edges'),data('rim'));
  assert.notDeepEqual(data('rim'),data('skin'));
  for(let k=0;k<=6;k++){
    drive(k/6);
    nearArray(read('layer'),Array.from({length:4},(_,j)=>Math.max(0,1-Math.abs(j-k/2))));
  }
});

test('04.04 sampled transport follows a cube to a toroidal surface without dropping a target sample',()=>{
  const {data,drive,c}=acceptance('04.04');
  const [src,dst,link]=['left','right','links'].map(data);
  const seen=new Uint32Array(dst.length/4);
  for(let i=0;i<src.length;i+=4){
    assert.equal(link[i],i/4);
    assert.equal(link[i+2],1);
    const j=link[i+1];
    assert.ok(j>=0&&j<seen.length&&Number.isInteger(j));
    seen[j]++;
    const r=Math.hypot(dst[j*4],dst[j*4+1])-1.35;
    assert.ok(Math.abs(Math.hypot(r,dst[j*4+2])-.28)<.02);
  }
  assert.ok(seen.every(n=>n===1||n===2));
  assert.equal(c.meta.compute.buffers.filter(b=>b.immutable).length,3);
  for(const t of [0,.5,1,0])drive(t);
});

test('04.05 large stable match preserves mass through repeated destination IDs',()=>{
  const {read,p}=acceptance('04.05');
  assert.equal(read('bad'),0);
  assert.equal(read('covered'),39977);
  nearArray(read('mass'),[1,1,1]);
  const h=p.hash();p.view();p.init();
  assert.equal(h,p.hash());
});

test('04.05 reverse ratio, forward declarations, repeated consumers and identical input',()=>{
  const code=`
    use stock from "std/stock"
    const ab:[vec4;7]=match_samples(A,B)
    const ba:[vec4;7]=match_samples(B,A)
    const aa:[vec4;3]=match_samples(A,A)
    const A:[vec4;3]=sample_mesh(stock.Block,"surface")
    const B:[vec4;7]=sample_mesh(stock.Pipe,"surface")
  `;
  const {data}=open(build(code));
  const [ab,ba]=['ab','ba'].map(data);
  nearArray(data('aa'),[0,0,1,1,1,1,1,1,2,2,1,1]);
  const counts=[0,0,0];
  for(let i=0;i<7;i++){
    const [a,b,na,nb]=ab.subarray(4*i,4*i+4);
    assert.equal(b,i);assert.equal(nb,1);counts[a]++;
    nearArray(ba.subarray(4*i,4*i+4),[b,a,nb,na]);
  }
  assert.deepEqual(counts.slice().sort(),[2,2,3]);
  for(let i=0;i<7;i++)assert.equal(ab[4*i+2],counts[ab[4*i]]);
  assert.throws(()=>build(code.replace('ab:[vec4;7]','ab:[vec4;6]')),/E0262/);
  assert.throws(()=>build(code.replace('match_samples(A,B)','match_samples(A,aa)')),/E0262/);
});

test('04.06 delayed motion preserves anchor points and reverses exactly',()=>{
  const {drive,read}=acceptance('04.06');
  const initial=read('points');
  drive(.18);
  const early=read('weights');
  assert.ok(early[1]>0&&early[2]===0&&early[3]===0);
  drive(1);
  const full=read('points');
  for(let i=0;i<12;i++){
    const x=3*i;
    if(i%4)assert.ok(full[x]>initial[x]+.7);
    else assert.deepEqual(full.slice(x,x+3),initial.slice(x,x+3));
  }
  drive(.18);assert.deepEqual(read('weights'),early);
  drive(0);assert.deepEqual(read('points'),initial);
});

test('04.07 independently evaluated segments agree at the join on pose, derivatives and material',()=>{
  const {drive,read}=acceptance('04.07');
  const pose=[0,.75,0,2.4,0,0,0,-2,0];
  const finish=[1,.53,.09,1,.12,.56,.12,.03,0];
  for(const t of [.9999,1,1.0001]){
    drive(t,'seconds');
    nearArray(read('pose').slice(0,6),pose.slice(0,6),.0005);
    nearArray(read('pose').slice(6),pose.slice(6),.02);
    nearArray(read('finish'),finish,1e-5);
  }
  for(const direction of [1,-1]){
    drive(1+direction,'seconds');
    nearArray(read('pose'),[2*direction,-.6,0,0,0,0,0,0,0]);
  }
});
