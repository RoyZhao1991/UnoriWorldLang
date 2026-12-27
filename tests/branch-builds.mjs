// Verify that six blank lines in the non-release WGSL metadata account
// for every differing byte between the first and final Solstice Wasm files.
// Rebuild both timed pages for every archived run without loading a browser.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
const sha=a=>createHash('sha256').update(a).digest('hex');
const data=(variant,name,h)=>JSON.parse(readFileSync(join(ROOT,'evidence/branch',variant,name+'-'+h+'.json')));
function length(n){
  const a=[];
  do{const b=n&127;n>>>=7;a.push(n?b|128:b);}while(n);
  return Buffer.from(a);
}
function compareSolstice(bytes){
  const module=new WebAssembly.Module(bytes),name='world.meta';
  const [payload]=WebAssembly.Module.customSections(module,name);
  const meta=JSON.parse(Buffer.from(payload));
  const shader=meta.rayShader;
  const lines=shader.split('\n');
  const trimmed=lines.filter((line,i)=>!(
    (line==='  '&&lines[i+1]?.trim().startsWith('var exitAt='))||
    (line==='      '&&lines[i+1]?.trim()==='scale*=1.-m.reflectance;')||
    (line==='    '&&lines[i+1]?.trim()==='fallback=a.radiance;')
  ));
  assert.equal(lines.length-trimmed.length,6);
  meta.rayShader=trimmed.join('\n');
  assert.equal(meta.rayShader.replace(/\s/g,''),shader.replace(/\s/g,''));
  function customSection(contents){
    const value=Buffer.concat([length(name.length),Buffer.from(name),contents]);
    return Buffer.concat([Buffer.of(0),length(value.length),value]);
  }
  const before=customSection(Buffer.from(payload));
  const end=bytes.indexOf(before);
  assert.ok(end>0&&end===bytes.lastIndexOf(before));
  const out=Buffer.concat([bytes.subarray(0,end),customSection(Buffer.from(JSON.stringify(meta))),bytes.subarray(end+before.length)]);
  assert.equal(out.length,bytes.length-36);
  assert.ok(WebAssembly.validate(out));
  return out;
}

// Preserve just the historical CPU split rules. The initial candidate
// measured face bounds and centroid spans in two separate passes.
const baselineAxis=`      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
      for(const tri of set)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],tri.lo[k]);hi[k]=Math.max(hi[k],tri.hi[k]);}
      const axis=[0,1,2].sort((a,b)=>(hi[b]-lo[b])-(hi[a]-lo[a]))[0];
`;
const initialAxis=baselineAxis.replace('const axis=', 'let axis=')+`      if(depth&&endpoints&&order){
        let score=-1;
        for(let i=0;i<3;i++){
          let min=Infinity,max=-Infinity;
          for(const f of set){
            const centre=f.lo[i]+f.hi[i];
            if(centre<min)min=centre;
            if(centre>max)max=centre;
          }
          if(max-min>score){axis=i;score=max-min;}
        }
      }
`;
const baselineSplit=`        const span=(hi[axis]-lo[axis])/16;
        const wide=[],small=[];
        for(const f of set){
          const a=f.lo,b=f.hi;
          (Math.max(b[0]-a[0],b[1]-a[1],b[2]-a[2])>=span?wide:small).push(f);
        }
        if(wide.length>=2&&wide.length*8<set.length){
          mid=wide.length;
          set=wide.concat(small);
        }
`;
function locate(html,marker){
  const pos=html.indexOf(marker);
  assert.ok(pos>0&&html.lastIndexOf(marker)===pos,'missing or ambiguous benchmark marker '+marker);
  return pos;
}
function edit(html,start,stop,text){
  const i=locate(html,start),j=locate(html,stop);
  assert.ok(j>i);
  return html.slice(0,i)+text+html.slice(j);
}
function pageHashes(c,wasm,initial){
  // Both timed pages include the same first-build probe. Resolution is a
  // URL parameter in mirror-partition.mjs, so each pair is built only once.
  let html=webPage({...c,wasm});
  const start=locate(html,'    const tris=[];\n    let faces=0;');
  html=html.slice(0,start)+'    const firstBuildStart=performance.now();\n'+html.slice(start);
  const publish='    publishGeometry(list,rows,corners);';
  const end=locate(html,publish)+publish.length;
  html=html.slice(0,end)+'\n    stats.firstBuildMs??=performance.now()-firstBuildStart;'+html.slice(end);
  const withAxis=text=>edit(html,'      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];',
    '      const separateSpans=true;',text);
  const candidate=initial?withAxis(initialAxis):html;
  let reference=edit(withAxis(baselineAxis),'        // If an array of long, narrow faces',
    '      }\n      if(mid===0){',baselineSplit);
  reference=edit(reference,'      if(!any(parallel)){','      if(any(parallel&((p<node.a.xyz)|(p>node.b.xyz))))','');
  return [sha(reference),sha(candidate)];
}
const report={};
for(const name of ['solstice','periscope']){
  const c=compile(join(ROOT,'examples',name,'main.wl'),{portable:true});
  const current=Buffer.from(c.wasm),previous=name==='solstice'?compareSolstice(current):current;
  for(const [version,wasm,heights] of [['initial',previous,[720,1080]],['final',current,[720,1080,2160]]]){
    const hashes=pageHashes(c,wasm,version==='initial');
    for(const h of heights){
      const row=data(version,name,h);
      assert.equal(sha(wasm),row.wasmSHA256);
      assert.deepEqual(hashes,row.html,`${version}/${name}-${h} reference and candidate HTML`);
    }
  }
  report[name]={initial:sha(previous),final:sha(current),byteDifference:current.length-previous.length};
}
const record=name=>JSON.parse(readFileSync(join(ROOT,'evidence/branch',name+'.json')));
const example=(file,release=false)=>{
  const c=compile(join(ROOT,file),{portable:true,verify:validate,release});
  assert.ok(c.proof.ok,file);
  return c;
};
// Check the timed development build, then independently build the five
// release targets. Their debug hooks and identifiers differ by design.
const art=example('examples/syzygy/main.wl');
for(const r of record('art-cost').runs){
  assert.equal(sha(art.wasm),r.wasmSHA256);
  assert.equal(sha(webPage(art)),r.htmlSHA256);
}
const exports=record('exports'),screens=record('release');
assert.equal(screens.length,5);
assert.equal(new Set(screens.map(s=>s.label)).size,5);
assert.equal(Object.keys(exports).length,2*screens.length);
for(const r of screens){
  const base='WorldLang_'+r.label;
  const {source}=exports[base+'.wl'];
  for(const [ext,buf] of [['wl',readFileSync(join(ROOT,source))],['html',Buffer.from(webPage(example(source,true)))]]){
    assert.deepEqual({source,bytes:buf.length,sha256:sha(buf)},exports[base+'.'+ext],base);
  }
  assert.ok(r.hidden&&r.release&&r.changed>100&&r.residual===0);
  assert.equal(r.before,r.restored);
  assert.notEqual(r.before,r.after);
}
const budget=compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true});
assert.equal(sha(webPage(budget)),record('soak').program);
console.log(JSON.stringify(report,null,2));
