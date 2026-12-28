import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {repair} from '../src/repair.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {diagnose,ROOT,VIEW,overlay} from './util.mjs';

const scene='reflection:"scene",reflectionLayers:2,rayMediumDepth:1,raySunPaths:';
const code=(value,opts=scene)=>'cinema {'+opts+value+'}'+VIEW;
function files(t){
  const dir=mkdtempSync(join(tmpdir(),'wl-exact-count-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {dir,entry:join(dir,'main.wl'),out:join(dir,'new.wl')};
}

test('E0260 compares decimal digits and scale before suggesting any count literal',()=>{
  for(const [spelling,n] of [['9.0',9],['09.00',9],['000.016e3',16],['1_6.00',16],['9.00E+00',9],['90e-1',9],['1e1',10],['100e-1',10],['1.2e1',12]]){
    const ds=diagnose(code(spelling));
    assert.equal(ds.length,1,spelling);
    assert.equal(ds[0].code,'E0260');
    assert.deepEqual(ds[0].suggestion,{kind:'exact-count',original:spelling,replacement:String(n)});
  }
  for(const bad of ['2.0000000000000001','1.99999999999999999','900000000000000001e-17',
      '1e999999999999999','1e-999999999999999','17.0','0.0','-2.0','1.05','1.0s','2000ms',
      '2hz','2m','2deg','"2"','null','true','[2]','{}']){
    const ds=diagnose(code(bad));
    assert.ok(ds.length&&ds.every(d=>!d.suggestion),bad);
  }
  assert.deepEqual(diagnose(code('0x10')),[]);
  assert.equal(diagnose(code('1.0','reflection:"scene",reflectionLayers:2,rayRoughSamples:'))[0].suggestion,undefined);
});

test('all typed reflection counts use the same rule and locate both ends of conflicts',()=>{
  const options={reflectionBounces:2,reflectionBranches:3,reflectionLayers:4,rayMediumDepth:2,
    rayScatterSteps:12,rayOriginSolids:4,raySunPaths:9,rayRoughSamples:8};
  const fields=Object.entries(options).map(([key,n])=>key+':'+n+'.0');
  const source='cinema {reflection:"scene",\n'+fields.join(',\n')+'}'+VIEW;
  const ds=diagnose(source);
  assert.equal(ds.length,fields.length);
  for(const d of ds){
    const [key,v]=fields[d.line-2].split(':');
    assert.ok(d.message.includes('cinema.'+key));
    assert.deepEqual(d.suggestion,{kind:'exact-count',original:v,replacement:String(options[key])});
  }
  for(const [o,cause,span] of [
    ['reflection:"scene",reflectionLayers:1,rayMediumDepth:2','raySunPaths:9','1'],
    ['reflection:"scene",reflectionLayers:2,rayMediumDepth:1','rayOverlap:true','1'],
    ['rayMaterials:true,reflectionLayers:2,rayMedia:false','rayMediumDepth:2','false'],
    ['rayMaterials:false','reflectionLayers:2','false']
  ]){
    const source='cinema {\n'+o+',\n'+cause+'}'+VIEW;
    const [d]=diagnose(source);
    assert.equal(d.line,3);assert.equal(d.suggestion,undefined);
    const [n]=d.notes;
    assert.equal(n.line,2);assert.equal(n.col,o.lastIndexOf(span)+1);
  }
});

test('wl fix previews and writes one adjacent checked copy without touching the source or imports',t=>{
  const {dir,entry,out}=files(t),lib=join(dir,'tone.wl');
  const good=('use tone from "./tone.wl"\n// 反射 🐚\n'+code('9')+'fn level()->f32{return tone.level()}\n').replaceAll('\n','\r\n');
  const bad=good.replace('Layers:2','Layers:2.0').replace('Paths:9','Paths:90e-1');
  const module='pub fn level()->f32{return 0.5}';
  writeFileSync(lib,module);writeFileSync(entry,bad);
  const call=(...args)=>spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'fix',entry,...args],{encoding:'utf8'});
  const preview=call('--json');
  assert.equal(preview.status,0,preview.stderr+preview.stdout);
  assert.equal(JSON.parse(preview.stdout).status,'preview');
  assert.equal(existsSync(out),false);
  const create=call('-o',out);
  assert.equal(create.status,0,create.stderr);
  const report=JSON.parse(create.stdout);
  assert.equal(report.status,'written');assert.equal(report.count,2);
  assert.deepEqual(report.recheck,[]);
  assert.equal(readFileSync(out,'utf8'),good);
  assert.equal(repair(out).status,'clean');
  assert.throws(()=>repair(entry,out),{code:'EEXIST'});
  assert.throws(()=>repair(entry,entry),/adjacent/);
  assert.throws(()=>repair(entry,join(dir,'nested','out.wl')),/adjacent/);
  assert.equal(call('--overwrite').status,1);
  assert.equal(readFileSync(entry,'utf8'),bad);
  assert.equal(readFileSync(lib,'utf8'),module);
});

test('wl fix never chooses missing limits, modifies another module or accepts ambiguous suggestions',t=>{
  const {dir,entry,out}=files(t);
  const lib=join(dir,'tone.wl');
  writeFileSync(lib,'pub fn shade()->vec3{return vec3(0.0)+1.0}');
  for(const bad of [
    code('5.0','raySunPaths:'),
    code('5.0',scene.replace('Layers:2','Layers:1.0')),
    code('5.0',scene.replace('Depth:1','Depth:2m')),
    code('5.0')+'fn shade()->vec3{return vec3(0.0)+1.0}',
    'use tone from "./tone.wl"\n'+code('5.0'),
    code('5.0').replace('raySunPaths:','raySunPaths:5.0,raySunPaths:'),
    code('5.0').replace(VIEW,'')
  ]){
    writeFileSync(entry,bad);
    const r=repair(entry,out);
    assert.equal(r.status,'manual',bad);
    assert.equal(existsSync(out),false);
    assert.equal(readFileSync(entry,'utf8'),bad);
    if(bad===code('5.0','raySunPaths:'))assert.match(r.recheck[0].message,/requires rayMediumDepth.*reflectionLayers/);
  }
  assert.equal(readFileSync(lib,'utf8'),'pub fn shade()->vec3{return vec3(0.0)+1.0}');
});

test('single-pass repairs on three real WL inputs restore exact source and verified release pages',t=>{
  const {dir,entry}=files(t);
  for(const [name,count] of [['examples/focusing/main.wl',2],['acceptance/07/mirror-fold.wl',3],['acceptance/07/mirror-scatter.wl',3]]){
    const good=readFileSync(join(ROOT,name),'utf8');
    const bad=good.replace(/(reflectionLayers|rayMediumDepth|raySunPaths|rayScatterSteps):(\d+)\b/g,'$1:$2.0');
    writeFileSync(entry,bad);
    const out=join(dir,'repaired-'+name.split('/').at(-1));
    const r=repair(entry,out);
    assert.equal(r.status,'written');assert.equal(r.count,count);
    assert.equal(readFileSync(out,'utf8'),good);
    function page(readFile){
      const c=compile(out,{portable:true,release:true,verify:validate,readFile});
      assert.equal(c.proof.ok,true);
      return createHash('sha256').update(webPage(c)).digest('hex');
    }
    const hash=page();
    assert.equal(hash,page(overlay({[out]:good})));
    t.diagnostic(name+' '+r.count+' edits '+hash);
  }
});
