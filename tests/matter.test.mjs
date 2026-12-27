import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {library,groups,limits,resolveMatter as choose,pack,declaration,searchMatter} from '../src/matter.mjs'
import {checkOnly,defaultRead,compile} from '../src/compile.mjs'
const filename=resolve('examples/matter/examples/virtual.wl')
const readCode=s=>file=>file===filename?s:defaultRead(file)
const view='\non view(_a){camera{eye:vec3(0.0,0.0,2.1),look:vec3(0.0)}}\n'
const check=s=>checkOnly(filename,{readFile:readCode(s+view)})
test('unique profiles, multilingual lookup, finite packet and limits',()=>{
 assert.equal(library.length,60)
 assert.equal(groups.length,10)
 assert.equal(new Set(library.map(x=>x.id.toLowerCase())).size,60)
 for(const m of library){
  for(const term of [m.id,m.name,...m.aliases]){
    assert.equal(choose(term).profile.id,m.id)
    assert.equal(searchMatter(term)[0].id,m.id)
  }
  const p=choose(m.id).profile
  const values=Object.values(pack(p)).flat()
  assert.equal(values.length,32)
  assert(values.every(Number.isFinite))
  assert.equal(choose('轻微风化的'+m.name).profile.id,m.id)
  for(const [k,[lo,hi]] of Object.entries(limits))assert(p[k]>=lo&&p[k]<=hi,m.id+' '+k)
 }
})
test('substances and structures, explicit state, no object directory',()=>{
 assert.throws(()=>choose('舢板'),/基材/)
 assert.throws(()=>choose('铜和铝'),/多个基材/)
 assert.equal(choose('未上漆的潮湿松木').profile.coat,0)
 assert.equal(choose('潮湿但无水膜的橡木').profile.film,0)
 assert.equal(choose('潮湿但无水膜的橡木').profile.wet,.67)
 assert.equal(choose('水膜覆盖率20%的木材').profile.wet,0)
 assert.equal(choose('不锈钢').profile.oxideAmount,0)
 assert.equal(choose('拉丝不锈钢').profile.oxideAmount,0)
 assert.equal(choose('潮湿树干').profile.wet,.67)
 assert.equal(choose('unvarnished pine').profile.coat,0)
 assert.equal(choose('wet wood').profile.film,.72)
 assert.equal(choose('轻微氧化的拉丝铜').profile.oxideAmount,.2368)
 assert.equal(choose('抛光银').profile.id,'Ag')
 assert.equal(choose('corroded cast iron').profile.id,'Ci')
 assert.equal(choose('拉丝铜，氧化 44.5%，划痕 27%，风化 13%').profile.scratch,.27)
 assert.equal(choose('积水的混凝土').profile.id,'Co')
 assert.equal(choose('water film over oak').profile.film,.72)
 assert.equal(choose('树皮 #abcdef').profile.color,'#abcdef')
 assert.equal(choose('干燥的上漆松木').profile.coat,.81)
})
test('trace, units, overrides and actionable diagnostics',()=>{
 const r=choose('潮湿的胡桃木，水膜10%，粗糙度0.75，纹理间距24毫米，角度-10度',{roughness:.69})
 assert.equal(r.profile.film,.1)
 assert.equal(r.profile.scale,.024)
 assert.equal(r.profile.angle,-10)
 assert.equal(r.profile.rough,.69)
 assert.equal(r.trace.rough,'explicit')
 assert.equal(choose('木材',{clearcoat:.8,rough:.15}).warnings.length,2)
 for(const x of ['松木 含水率110%','磨砂玻璃 清漆80%','树皮 氧化','铁 角度20毫米'])assert.throws(()=>choose(x),undefined,x)
 for(const bad of [{foo:.2},{rough:0},{ior:NaN},{color:'#fff'},{roughness:.5,rough:.7},{wet:-.8},{thickness:.1}])assert.throws(()=>choose('Pi',bad))
})
test('all profiles and supported keywords compile through WL, including export',()=>{
 const lines=library.map(m=>declaration(choose(m.id).profile,'M_'+m.id))
 lines.push(declaration(choose('潮湿的胡桃木，水膜10%，角度-10度',{color:'#ad7b32'}).profile,'Walnut'))
 lines.push(declaration(choose('自发光橡木',{emit:1.9,angle:12}).profile,'LuminousWood'))
 lines.push(declaration(choose('Cu',{...Object.fromEntries(Object.entries(limits).filter(([k])=>k!=='thickness').map(([k,[a,b]])=>[k,(a+b)*.5])),color:'#df5323'}).profile,'AllOptions'))
 const diag=check(lines.join('\n'))
 assert.equal(diag.errors.length,0,diag.render())
 const module=compile(resolve('examples/matter/examples/recipes.wl'))
 assert(!module.diags.errors.length)
})
test('invalid fields and ambiguity fail at original WL location, wood warnings remain advisory',()=>{
 for(const s of ['"铜和铁"','"松木" with {rough:1.8}','"松木" with {rough:0.4,rough:0.8}','"松木" with {wet:sin(1.0)}','"叶肉" with {coat: -0.1}']){
  const diag=check('material Test from '+s)
  assert.equal(diag.errors[0]?.code,'E0451',diag.render())
  assert.equal(diag.json()[0].line,1)
 }
 const diag=check('material Test from "木纤维" with {coat:0.8}')
 assert.equal(diag.list[0]?.code,'W0452')
 assert.equal(diag.errors.length,0)
})
test('public material and typed profile are visible from a dependent WL module',()=>{
 const child=resolve('examples/matter/examples/profiles.wl')
 const diag=checkOnly(filename,{readFile:path=>path===filename?'use t from "profiles.wl"\nconst density:f32=t.Timber_spec.bulk.x\n'+view:path===child?'pub material Timber from "松木"':defaultRead(path)})
 assert.equal(diag.errors.length,0,diag.render())
})
