import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {drainCommands} from '../runtime/vector.js';
import {validate} from '../verify/index.mjs';
import {ROOT,mem,src,diagnose} from './util.mjs';

const file=join(ROOT,'tests/conditional-text.wl');
function program(source,opt=true){
  const c=compile(source?mem:file,{...(source?src(source):{}),portable:true,opt,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(c.wasm)),[]);
  const p=instantiate(c);
  p.init();
  return {c,p};
}

for(const opt of [true,false]){
  test('format choices in print and HUD preserve scalar formatting, literal IDs and command shapes, opt='+opt,()=>{
    const {c,p}=program(null,opt);
    assert.equal(c.meta.strings.filter(s=>s==='五次').length,1);
    assert.equal(c.meta.strings.filter(s=>s==='三次').length,1);
    for(const [key,law,live] of [['','三次',true],['KeyM','五次',true],['Space','五次',false],['KeyM','三次',false]]){
      if(key){p.key(key,1);p.key(key,0);}
      p.tick();
      const before=p.hash();
      p.view();
      const {prints,hud}=p.drain();
      assert.equal(p.hash(),before);
      assert.deepEqual(prints,[live?law+' · k=0.500':'暂停 / Hold']);
      assert.deepEqual(hud,[{text:law+'  '+(live?'运行':'暂停')+'  k=0.500',at:[32,36,22,1,1,1,1,0]}]);
      p.view();
      const runs=[];
      drainCommands(p.i32,p.f32,c.meta.layout,c.meta.strings,{text:value=>runs.push(value),finish(){}});
      assert.deepEqual(runs,[hud[0].text]);
    }
    assert.match(webPage(c),/function drainCommands/);
  });

  test('predicate evaluated once, lazy string branches and nested commands keep source order, opt='+opt,()=>{
    const {p}=program(`
      state count:i32=0
      state xs:[i32;2]=[4,9]
      state bad:i32=8
      fn poll()->bool{
        count+=1
        print("poll {count}")
        return count==1
      }
      on tick(_dt){
        print("before {count} {poll()?yes:no} after {count}")
        print(if poll() {"{xs[bad]}"} else if count==2 {"{xs[1]}"} else {"{9/(bad-8)}"})
        print("{bad<2 && xs[bad]==0?invalid:short circuit}")
      }
      on view(a){}
    `,opt);
    p.tick();
    assert.equal(p.state('main.count'),2);
    assert.deepEqual(p.drain().prints,['poll 1','before 0 yes after 1','poll 2','9','short circuit']);
  });
}

test('literal labels preserve Unicode, spacing, empty branches, punctuation and existing braces',()=>{
  const {p}=program(String.raw`
    on tick(dt){
      print("{{live?A:B}} {true?🚲\? \: \{x\} \"北\" \\:B}{false?: C\nD}")
      print("A{true?:no}{false?no:}{true?:}Z")
      print("Legacy {1+2} {2.75:.1} {true} {dt>0.0 && dt<1.0? 正常 :bad}")
    }
    on view(a){}
  `);
  p.tick();
  assert.deepEqual(p.drain().prints,['{live?A:B} 🚲? : {x} "北" \\ C\nD','AZ','Legacy 3 2.8 1  正常 ']);
});

test('dynamic texture labels remain in CPU paint, outside WGSL and static GPU label tables',()=>{
  const {p,c}=program(`
    use s from "std/stock"
    input enabled:bool=true
    texture Gauge[256,32] nearest {
      text(vec2(8.0),16.0,vec4(1.0),LEFT,if enabled {"{enabled?活动:闲置}"} else {"OFF"})
    }
    material Panel {
      surface(f){return Surface{normal:f.normal,albedo:sample2d(Gauge,f.uv).xyz}}
    }
    world {place s.Panel with Panel at translate(vec3(0.0))}
    on view(a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
  `);
  const {api}=ports(p);
  assert.equal(c.meta.textures[0].kind,'paint');
  assert.ok(!c.meta.textures[0].constant);
  for(const enabled of [true,false]){
    api.write({enabled});
    p.X.paint_0();
    assert.equal(p.drain().hud[0].text,enabled?'活动':'OFF');
  }
  assert.doesNotMatch(c.wgsl,/活动|闲置|cmd_lit/);
  assert.match(c.wgsl,/texture_2d/);
});

test('invalid choices, non-boolean tests, branch types and disallowed contexts are diagnosed at compile time',()=>{
  for(const [literal,why] of [
    ['{1?x:y}',/expected bool/],['{1.0?x:y}',/expected bool/],['{unknown?x:y}',/unknown/],
    ['{?yes:no}',/expected an expression/],['{true?x}',/colon/],['{true?x:y:z}',/separator/],
    ['{true?x?y:z}',/separator/],['{true?{x}:y}',/brace/],['{false?x:y\\q}',/escape/],
    ['{false?x:y\\}',/unclosed/],['{true?left:right',/unclosed/],['{true?left:right:.3}',/separator/]
  ]){
    const errors=diagnose('on tick(dt){print("'+literal+'")}');
    assert.match(errors.map(d=>d.message).join(' '),why,literal);
  }
  for(const [body,reason] of [
    ['on tick(dt){print(if 0 {"x"} else {"y"})}',/expected bool/],
    ['on tick(dt){print(if true {"x"} else {0})}',/expected a string literal/],
    ['on tick(dt){print(if true {"x"} else {"{vec3(0.0)}"})}',/cannot format vec3/],
    ['on tick(dt){let s=if true {"x"} else {"y"}}',/strings can only/],
    ['on tick(dt){if key("{true?KeyA:KeyB}") {print("x")}}',/unknown key code/],
    ['sky(d){return vec3(label_mask("{true?A:B}",0,d.xy,0.0))}',/needs literal labels/],
    ['sky(d){print("{d.y>0.0?白:黑}");return d}',/GPU code.*prints/],
    ['sky(d){text(vec2(0.0),14.0,vec4(1.0),LEFT,if true {"x"} else {"y"});return d}',/GPU code.*draws text/],
    ['state x:bool=true\nfn pick()->bool{x=false;return x}\non view(t){print("{pick()?yes:no}")}',/cannot call/]
  ])assert.match(diagnose(body).map(e=>e.message).join(' '),reason,body);
});

test('existing command-line execution decodes conditional print literally',()=>{
  const out=execFileSync(process.execPath,[join(ROOT,'wl.mjs'),'exec',file,'--ticks','1'],{encoding:'utf8'});
  assert.match(out,/三次 · k=0\.500/);
});
