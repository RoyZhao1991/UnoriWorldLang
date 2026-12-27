import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {SCENE} from '../src/scene.mjs';
import {diagnose,VIEW} from './util.mjs';

test('all scene statements expose required fields and compilable samples from their source types',()=>{
  const rows=catalog('view');
  assert.deepEqual(rows.map(r=>r.id),Object.keys(SCENE).map(n=>'view.'+n));
  for(const r of rows){
    assert.deepEqual(catalog(r.id),[r]);
    const code=VIEW.replace(' }\n','\n'+r.use+' }\n');
    const source=r.id==='view.camera'?'on view(_t){'+r.use+'}':code;
    assert.ok(source.includes(r.use));
    assert.deepEqual(diagnose(source).filter(d=>d.severity==='error'),[]);
    for(const field of Object.values(r.fields)){
      assert.ok(field.type);
      assert.notEqual(field.required===true,typeof field.default==='string');
    }
  }
  assert.equal(catalog('light')[0].id,'std/light');
  assert.equal(catalog('reflection')[0].id,'cinema.reflectionBounces');
  assert.deepEqual(catalog('sun'),catalog('view.sun'));
  assert.equal(catalog('view.sun')[0].fields.dir.required,true);
  assert.equal(catalog('view.sun')[0].fields.color.default,'vec3(1.0)');
});
test('a missing field in a scene statement points to the matching catalog entry',()=>{
  const code=readFileSync(new URL('../trials/glass/attempt1.wl',import.meta.url),'utf8');
  const [error]=diagnose(code).filter(d=>d.severity==='error');
  assert.equal(error.code,'E0219');
  assert.match(error.help,/wl catalog view.sun/);
  const [ordinary]=diagnose('struct Data{weight:f32}\nfn blank()->Data{return Data{}}'+VIEW);
  assert.equal(ordinary.code,'E0219');
  assert.ok(!ordinary.help?.includes('catalog view'));
});
