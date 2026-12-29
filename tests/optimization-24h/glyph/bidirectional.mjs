// A reverse matching is generally NOT the inverse of the repaired
// correspondence. Test the paired solver against two original runs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const read=dir=>Function(readFileSync(dir+'/runtime/ink-match.js','utf8').replace(/^export /gm,'')+';return matchInk;')();
const reference=read(join(root,'base')),solve=read(join(root,'next'));
let seed=997,approved=0,rejected=0,noninverse=0,switched=0;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const shuffle=n=>{
  const ids=Uint32Array.from({length:n},(_,i)=>i);
  for(let i=n-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];
  }
  return ids;
};
const reorder=(points,ids)=>{
  const result=new Float32Array(points.length);
  for(let i=0;i<ids.length;i++)for(let k=0;k<4;k++)result[4*i+k]=points[4*ids[i]+k];
  return result;
};
const glyphs=['2','3','0','1','a','形','序','对','é','🫧'];
const text=n=>Array.from({length:n},()=>glyphs[Math.floor(rand()*glyphs.length)]).join('');
const strings=[
  ['4','3'],['122','221'],['32','33'],['1001','0100'],['同样','同样'],['ABCABC','ACBBCA'],
  ['形态','形态与秩序'],['家庭👨‍👩‍👦','👦👨‍👩‍👦'],['Aé','Ae\u0301'],['','']
];
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
let bad;
for(let t=0;t<2500;t++){
  const [a,b]=t%3===0?[text(1+Math.floor(rand()*7)),text(1+Math.floor(rand()*7))]:strings[t%strings.length];
  const count=t<8?[12288,2048,8191,8192,8193,1024,1023,2047][t]:2+Math.floor(rand()*115);
  const cloud=str=>{
    const n=Math.max(1,Array.from(segmenter.segment(str)).length);
    const p=new Float32Array(4*count);
    for(let i=0;i<count;i++){
      const steps=t%7===0?10:t%7===1?4:1e6;
      p[4*i]=Math.floor(rand()*steps)/steps-(t%11===5?.5:0);
      p[4*i+1]=Math.floor(rand()*steps)/steps;
      p[4*i+2]=rand();
      p[4*i+3]=Math.floor(rand()*n);
    }
    return p;
  };
  const x=cloud(a),y=t%13===0?reorder(x,shuffle(count)):cloud(b);
  const aspect=[.01,.78,1,2,1e37,1e-19,1e-200][t%7];
  const fwd={beforeText:a,afterText:b,aspect},back={beforeText:b,afterText:a,aspect},proof={};
  const map=solve(x,y,fwd,proof);
  assert.deepEqual(map,reference(x,y,fwd));
  if(!proof.stable){rejected++;continue;}
  approved++;
  const inverse=reference(y,x,back);
  assert.deepEqual(Uint32Array.from(proof.reverse),inverse,'reverse '+t);
  if(map.some((q,p)=>inverse[q]!==p)){noninverse++;bad??={t,a,b,count,aspect};}
  for(const [source,target,order,opts] of [[x,y,map,fwd],[y,x,inverse,back]]){
    const seq=shuffle(count);
    const raw=reference(reorder(source,seq),target,opts);
    assert.deepEqual(Uint32Array.from(seq,i=>order[i]),raw,'projected '+t);
    switched++;
  }
}
assert.ok(approved>100&&rejected>30&&noninverse>0);
console.log({approved,rejected,noninverse,switched,bad});

// Three unique samples suffice to refute inversion after local repairs.
// The common uncorrected median tree has pairs 00, 11, 22. Both directions
// swap 0 and 2. Only the reverse pass must subsequently swap 1 and 2.
const cloud=xy=>Float32Array.from(xy.flatMap(([x,y])=>[(x+.25)/4,(y+.25)/4,1,0]));
const a=cloud([[0,0],[0,1],[1,0]]),b=cloud([[2,0],[0,2],[1,3]]);
const left={beforeText:'1',afterText:'2',aspect:1},right={beforeText:'2',afterText:'1',aspect:1};
const proof={};
assert.deepEqual([...reference(a,b,left)],[2,1,0]);
assert.deepEqual([...reference(b,a,right)],[2,0,1]);
assert.deepEqual([...solve(a,b,left,proof)],[2,1,0]);
assert.equal(proof.stable,true);
assert.deepEqual([...proof.reverse],[2,0,1]);
