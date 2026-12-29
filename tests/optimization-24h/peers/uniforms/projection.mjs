// Stress the stage boundary at a different cut of the same checked tree.
// Take only transcendental results across the boundary. Keep their
// consuming add/multiply operations inside the fragment invocation.
// Deliberately narrow test backend: no source parsing or copied formula.
import assert from 'node:assert/strict';

const ty=t=>({i32:'i32',f32:'f32',bool:'bool',vec2:'vec2f',vec3:'vec3f',vec4:'vec4f'})[t.name];
function number(v){
  const s=String(Math.fround(v));
  assert.ok(Number.isFinite(Math.fround(v)));
  return s+(/[.e]/.test(s)?'f':'.0f');
}
export function projection({prog},plan){
  const fn=prog.fns.find((f,i)=>'f_'+i+'_'+f.name===plan.symbol);
  assert.ok(fn);
  const names=new Map(fn.params.map((p,i)=>[p.v,'arg'+i]));
  const channels=[],prefix=[],read=[],writes=[];
  let guarded=true;
  function render(e,stored){
    switch(e.k){
      case 'int': assert.ok(e.v<=2147483647);return e.v+'i';
      case 'float':return number(e.v);
      case 'bool':return String(e.v);
      case 'name':assert.ok(names.has(e.ref));return names.get(e.ref);
      case 'bin':
        assert.ok(!e.opfn&&['+','-','*','==','!=','>','>=','<','<='].includes(e.op));
        return '('+render(e.a,stored)+' '+e.op+' '+render(e.b,stored)+')';
      case 'un':return '('+e.op+render(e.a,stored)+')';
      case 'member':assert.ok(e.swz);return '('+render(e.a,stored)+').'+e.name;
      case 'call':{
        const inputs=e.args.map(a=>render(a,stored)).join(', ');
        if(['ctor','conv'].includes(e.call.k)){
          assert.ok(ty(e.ty));
          return ty(e.ty)+'('+inputs+')';
        }
        assert.equal(e.call.k,'intr');
        assert.ok(['sin','cos'].includes(e.f.name)&&e.ty.name==='f32');
        if(!stored)return e.f.name+'('+inputs+')';
        // Render the producer's complete pure argument, even when it
        // contains a call that has also been lifted for another use.
        const index=channels.push(render(e,false))-1;
        writes.push('  row['+index+'] = '+channels[index]+';');
        return 'wl_samples[arg0]['+index+']';
      }
      default:throw Error('unsupported projection node '+e.k);
    }
  }
  const body=fn.body.body;
  for(const stmt of body){
    if(stmt.k==='if'){
      assert.ok(guarded&&!stmt.b&&stmt.a.body.length===1);
      const exit=stmt.a.body[0];
      assert.equal(exit.k,'return');
      const guard='  if ('+render(stmt.c,false)+')';
      prefix.push(guard+' { return row; }');
      read.push(guard+' { return '+render(exit.e,false)+'; }');
      continue;
    }
    guarded=false;
    if(stmt.k==='let'){
      assert.ok(!stmt.mut&&ty(stmt.v.ty));
      const v='item'+names.size;
      const decl='  let '+v+': '+ty(stmt.v.ty)+' = ';
      const original=render(stmt.e,false),consume=render(stmt.e,true);
      // A producer expression may only depend on earlier assignments.
      writes.push(decl+original+';');
      read.push(decl+consume+';');
      names.set(stmt.v,v);
    }else{
      assert.equal(stmt.k,'return');
      assert.ok(stmt===body.at(-1));
      read.push('  return '+render(stmt.e,true)+';');
    }
  }
  assert.ok(channels.length>0&&body.at(-1).k==='return');
  const row='array<f32,'+channels.length+'>';
  const args=fn.params.map((p,i)=>'arg'+i+': '+ty(p.v.ty)).join(', ');
  const source=[
    'fn wl_produce('+args+') -> '+row+' {',
    '  var row: '+row+';',
    ...prefix,...writes,
    '  return row;',
    '}',
    'fn wl_consume('+args+') -> '+ty(fn.ret)+' {',
    ...read,
    '}'
  ].join('\n');
  return {source,row,make:'wl_produce',call:'wl_consume('+plan.index+', '+plan.argument+')',stride:4*channels.length};
}
