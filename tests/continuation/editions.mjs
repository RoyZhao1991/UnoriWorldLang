import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {stage} from '../edge-optics/stage.mjs';
import {build} from '../fold-flux/build.mjs';
import {focus} from '../focus.mjs';
import {webPage} from '../../src/web.mjs';
import {digest} from '../scatter-beam.mjs';

export const archive=join(ROOT,'evidence/continuation');
export function editions(ids,callback){
  return stage(async (edition,patch)=>{
    const pages={},compileMs={},info={};
    const original=edition('original');
    for(const id of ids){
      let item;
      if(id==='original')item=original;
      else if(id==='trial')item=edition(id);
      else if(id==='full'){
        const t=performance.now();
        const c=focus(original.source,{entry:join(ROOT,'acceptance/07/functions/triptych/main.wl')});
        const ms=performance.now()-t;
        assert.deepEqual(c.diags.json(),[]);
        assert.ok(c.proof.ok&&c.meta.rayLeafGroups&&c.meta.rayForkArea);
        const page=webPage(c,null,{foldBounds:false});
        item={page,compileMs:ms,info:{...original.info,wasm:digest(c.wasm),page:digest(page),
          size:Buffer.byteLength(page),bytes:c.wasm.length}};
      }else item=build('triptych',9,id);
      assert.equal(item.info.source,original.info.source);
      pages[id]=item.page;
      info[id]=item.info;
      compileMs[id]=item.compileMs;
    }
    if(info.full&&info.guided)assert.equal(info.full.wasm,info.guided.wasm);
    return callback({pages,compileMs,info:{...info,patch,previous:digest(readFileSync(join(archive,'previous.patch')))}});
  });
}
