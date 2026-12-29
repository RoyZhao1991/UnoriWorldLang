// CPU gate for positive proofs, conservative exclusions and fallback pages.
// Every shader, mesh buffer and Wasm program must be byte-identical.
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir=resolve(process.argv[2]);
const hash=s=>createHash('sha256').update(s).digest('hex');
// world.meta is itself a WASM custom section. Compare all remaining
// bytes and independently check that only the new certificate differs.
function canonical(wasm,enabled){
  const bytes=Buffer.from(wasm),keep=[bytes.subarray(0,8)];
  let pos=8,n=0;
  function integer(){
    let v=0,s=0,k;
    do{
      assert.ok(pos<bytes.length&&s<=28);
      k=bytes[pos++];v+=(k&127)*2**s;s+=7;
    }while(k&128);
    return v;
  }
  while(pos<bytes.length){
    const start=pos,id=bytes[pos++],size=integer(),end=pos+size;
    assert.ok(end<=bytes.length);
    if(id===0){
      const len=integer();
      if(bytes.subarray(pos,pos+len).toString()==='world.meta'){
        const {noShadowMap,...other}=JSON.parse(bytes.subarray(pos+len,end));
        assert.equal(!!noShadowMap,enabled);
        keep.push(Buffer.from(JSON.stringify(other)));pos=end;n++;continue;
      }
    }
    keep.push(bytes.subarray(start,end));pos=end;
  }
  assert.equal(n,1);
  return Buffer.concat(keep);
}
async function build(v){
  const load=f=>import(pathToFileURL(join(dir,v,f+'.mjs')));
  const {mem,src}=await load('tests/util');
  const {compile}=await load('src/compile');
  const {webPage}=await load('src/web');
  return (code,opts)=>{
    const c=compile(mem,{...src(code),portable:true,...opts});
    const page=webPage(c);
    const {noShadowMap,...meta}=c.meta;
    if(noShadowMap){
      assert.equal(meta.emptyDepth,undefined);
      assert.match(page,/shadowWidth=emptyDepth\|\|meta\.noShadowMap\?1:SHADOW/);
      assert.match(page,/!meta\.noShadowMap && dirtyShadows/);
    }else assert.doesNotMatch(page,/noShadowMap/);
    return {proof:!!noShadowMap,wasm:hash(canonical(c.wasm,!!noShadowMap)),shader:hash(c.wgsl),meta:hash(JSON.stringify(meta)),page:hash(page)};
  };
}
const reference=await build('ref'),test=await build('test');
const base=`universe {adaptive:false}
input toggle:f32=0.0
mesh Tile {vert(vec3(0.0));vert(vec3(1.0,0.0,0.0));vert(vec3(0.0,1.0,0.0));tri(0,1,2)}
material Color {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(1.0)}}}
world{place Tile with Color at Transform{}}
on view(t){
  camera{eye:vec3(0.0,2.0,5.0),look:vec3(0.0)}
  sun{dir:vec3(toggle,1.0,0.0),color:vec3(if t>0.5{1.0}else{0.0})}
}`;
const lit='Surface{normal:f.normal,albedo:vec3(0.5)}',self=lit.replace('0.5)','0.5),unlit:true');
const branch=early=>base.replace('return Surface','if f.uv.x>0.5{return '+early+'}\n return Surface');
const normal='material Other {surface(f){return '+lit+'}}';
const extra=(decl,draw=true)=>base.replace('world{',decl+'\nworld{').replace('  sun{',draw?'  if toggle>0.0 {draw Tile with Other at translate(vec3(t,0.0,0.0))}\n  sun{':'  sun{');
const insert=s=>base.replace('  sun{','  '+s+'\n  sun{');
const cases=[
  ['dynamicSun',base,true],
  ['allReturns',branch(self),true],
  ['blendAndDisplay',extra(normal.replace('Other {','Other display blend {')),true],
  ['ordinary',base.replace('unlit:true','unlit:false')],
  ['mixedReturns',branch(lit)],
  ['dynamicFlag',base.replace('unlit:true','unlit:f.uv.y>0.5')],
  ['particle',base.replace('material Color','material Color blend').replace('unlit:true','particle:true')],
  ['screen',base.replace('unlit:true','unlit:true,scene_reflection:0.5')],
  ['conditionalMirror',insert('if t>0.4{reflection{height:0.0}}')],
  ['mutation',base.replace('return Surface','var result=Surface').replace('1.0)}}}','1.0)};result.unlit=f.uv.x>0.0;return result}}')],
  ['helper','fn helper(n:vec3)->Surface{return Surface{normal:n,albedo:vec3(0.0),unlit:true}}\n'+base.replace(/return Surface\{[^}]+\}/,'return helper(f.normal)')],
  ['mixed',extra(normal)],
  ['unplaced',extra(normal,false)],
  ['mixedBlend',extra(normal.replace('Other {','Other blend {'))],
  ['deep',extra('material Other medium deep {surface(f){return Medium{normal:f.normal}}}')],
  ['thin',extra('material Other medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:0.2}}}')],
  ['shafts',insert('fog{color:vec3(0.9),density:0.2,falloff:t,base:t,shafts:t}')],
  ['volume','use mist from "std/volume"\n'+insert('if toggle>0.0{mist.render(mist.Region{center:vec3(0.0),size:vec3(8.0),density:0.65,edge:0.25,seed:12},t)}')],
  ['direct',base.replace('material Color {','material Color display {')],
  ['nonOutputCinema','cinema {reflection:0.4}\n'+base],
  ['adaptive',base.replace('adaptive:false','adaptive:true')],
  ['noOpt',base,false,{opt:false}],
  ['release',base,true,{release:true}]
];
for(const [name,code,ok=false,opts] of cases){
  try{
    const a=reference(code,opts),b=test(code,opts);
    assert.equal(a.proof,false);assert.equal(b.proof,ok);
    for(const k of ['wasm','shader','meta'])assert.equal(a[k],b[k],k);
    assert.equal(a.page!==b.page,ok);
    console.log(name,ok?'elided':'fallback',hash(code),a.page,b.page);
  }catch(e){
    console.error(name,e.diags?.json()??e.message);process.exitCode=1;
  }
}
