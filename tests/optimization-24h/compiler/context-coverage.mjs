// A real editor can alternate a general check with named and positional
// queries. Verify a representative symbol and its raw source in every example.
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {root,declarations} from '../language/source.mjs';
import {editSession} from '../../../src/edit-session.mjs';

const dir=join(root,'examples');
const files=readdirSync(dir,{recursive:true}).filter(s=>s.endsWith('/main.wl')).sort();
let hits=0,quoted=0,unbound=0;
for(const file of files){
  try{
    const full=join(dir,file);
    const ds=declarations(full,readFileSync(full,'utf8'));
    const focus=['state','fn','uniform','const','storage','struct','material','mesh']
      .map(k=>ds.find(d=>d.k===k&&d.nsp)).find(Boolean);
    const query={context:focus?'main.'+focus.name:'__missing__'};
    const run=editSession(full,{semantic:true});
    const d=run({});
    assert.deepEqual(d.errors,[],file);
    const check=run(query),result=check.context;
    assert.deepEqual(check.json(),d.json());
    assert.deepEqual(result,editSession(full)(query).context);
    if(!focus){
      assert.equal(result.reason,'unknown binding');unbound++;continue;
    }
    assert.ok(result.ok,JSON.stringify(result).slice(0,300));
    hits++;
    assert.ok(JSON.stringify(result).length<=2600);
    const at=result.focus[0].at;
    const pos=run({context:{at}}).context;
    assert.equal(pos.match,'definition');
    assert.deepEqual(pos.focus,result.focus);
    for(const s of result.sites){
      if(s.required)continue;
      const [path,line,col]=s.at;
      const raw=readFileSync(resolve(dirname(full),path),'utf8');
      const p=raw.split('\n').slice(0,line-1).reduce((sum,line)=>sum+line.length+1,col-1);
      assert.equal(raw.slice(p,p+s.text.length),s.text);
      assert.ok(s.repeated||raw.indexOf(s.text)===raw.lastIndexOf(s.text));
      quoted++;
    }
    assert.deepEqual(run({}).json(),d.json());
  }catch(e){
    console.error(file,e.stack.slice(0,360));process.exitCode=1;
  }
}
console.log({files:files.length,hits,unbound,quoted});
