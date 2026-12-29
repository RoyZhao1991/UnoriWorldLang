import test from 'node:test';
import assert from 'node:assert/strict';
import {encode} from '../src/wasm.mjs';

const int=v=>({o:'c',v,t:'i32'});
const binary=op=>({o:'b',op,a:int(7),b:int(3)});
const unary=op=>({o:'u',op,a:int(7)});
function program(value,prior=[]){
  const entry={name:'value',params:0,locals:[],results:['i32'],body:[...prior,{o:'ret',es:[value]}]};
  return encode({funcs:[entry],exports:{value:entry}},{memBytes:65536});
}
test('an unknown operation cannot turn into a valid but trapping module',()=>{
  for(const op of ['i32.spelling','constructor','__proto__','toString']){
    for(const make of [binary,unary])
      assert.throws(()=>program(make(op)),{message:'unknown Wasm opcode: '+op});
  }
  assert.throws(()=>program({o:'opaque'}),/unknown Wasm expression: opaque/);
  assert.throws(()=>program(int(0),[{o:'mystery'}]),/unknown Wasm statement: mystery/);
});
test('ordinary and specially lowered operations remain executable',()=>{
  for(const [expr,value] of [[binary('i32.add'),10],[unary('i32.eqz'),0],
    [binary('i32.min'),3],[binary('i32.max'),7],
    [{o:'u',op:'i32.trunc_sat_f32_s',a:{o:'c',v:4.75,t:'f32'}},4]]){
    const m=new WebAssembly.Instance(new WebAssembly.Module(program(expr)));
    assert.equal(m.exports.value(),value);
  }
});
