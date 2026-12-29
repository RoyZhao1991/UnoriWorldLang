import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const root=process.env.WL_GLYPH_DIR,base=join(root,'next');
const target=process.argv[2];
const read=name=>readFileSync(join(base,name),'utf8');
const mark=code=>'/*inkorder:start*/'+code+'/*inkorder:end*/';
function change(s,a,b){
  assert.equal(s.split(a).length,2,a);
  return s.replace(a,()=>b);
}
function arena(m,t){
  t=change(t,'claimed:view(14).fill(0)','claimed:view(14).fill(0),\n      scratch:view(15),bins:new Uint32Array(buf,64*inkOrderLimit,256)');
  m=change(m,'const side=new Uint8Array(n),scratch=new Uint32Array(n),',
    'const side='+mark('native?null:')+'new Uint8Array(n),scratch='+mark('native?.scratch||')+'new Uint32Array(n),');
  m=change(m,'const bins=new Uint32Array(256);','const bins='+mark('native?.bins||')+'new Uint32Array(256);');
  return [m,t];
}
function ranks(s){
  const start=s.indexOf('    // Eleven bits'),end=s.indexOf('    sort.body.push',start);
  assert.ok(start>0&&end>start);
  const core=`    // Each ordering visits the same point IDs on all passes. Count all
    // digits together while their coordinates are hot. The split flags are
    // dead until both orderings are ready, so we borrow that storage.
    function rank(from,to,tmp,axis){
      const keys=slot=>({o:'ld',a:add(points,mul(slot,c(16))),t:'i32',off:axis*4});
      const bits=reg(),body=[range(i,zero,c(4608),[put(side,i,zero)])];
      const tally=[set(bits,keys(read(from,i)))],steps=[];
      for(const [shift,offset,size,a,b] of [
        [0,0,2048,from,to],[11,2048,2048,to,tmp],[22,4096,512,tmp,to]
      ]){
        const addr=add(side,c(offset*4));
        const digit=x=>and(shift?shr(x,c(shift)):x,c(size-1));
        tally.push(set(bucket,digit(bits)),put(addr,bucket,increment(read(addr,bucket))));
        steps.push(set(total,zero),
          range(i,zero,c(size),[set(ptr,read(addr,i)),put(addr,i,total),set(total,add(total,ptr))]),
          range(i,l,r,[set(id,read(a,i)),set(bucket,digit(keys(id))),set(ptr,read(addr,bucket)),
            put(b,add(l,ptr),id),put(addr,bucket,increment(ptr))]));
      }
      return [...body,range(i,l,r,tally),...steps];
    }
`;
  return (s.slice(0,start)+core+s.slice(end))
    .replace('side=pos(16),bins=pos(17);','side=pos(16);')
    .replace('4*(17*limit+2048)','4*(16*limit+Math.max(4608,limit))');
}
mkdirSync(target);
for(const id of ['reuse','wide','both']){
  const root=join(target,id,'next');
  const save=(file,text)=>writeFileSync(join(root,file),text,{flag:'wx'});
  mkdirSync(join(root,'src'),{recursive:true});
  mkdirSync(join(root,'runtime'));
  save('package.json','{"type":"module"}\n');
  let s=read('src/ink-order.mjs'),m=read('runtime/ink-match.js'),t=read('runtime/ink-assignment.js');
  if(id!=='wide')[m,t]=arena(m,t);
  if(id!=='reuse')s=ranks(s);
  save('src/ink-order.mjs',s);
  copyFileSync(join(base,'src/wasm.mjs'),join(root,'src/wasm.mjs'));
  save('runtime/ink-match.js',m);
  save('runtime/ink-assignment.js',t);
}
