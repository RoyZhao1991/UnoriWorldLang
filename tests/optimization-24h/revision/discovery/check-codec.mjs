import assert from 'node:assert/strict';
import {lineReferences} from './codec.mjs';
const send=lineReferences(true),receive=lineReferences(false);
const make=(rev,root,content)=>({ok:true,total:content.length,versions:{[root]:rev},sites:content.map((text,i)=>({at:[root,i+1,1],text}))});
const file='u', lines=['1'.repeat(20),'a\u0301','', '界','🔆'];
const first=make('v1',file,lines);
const exchange=x=>{
  const packet=JSON.parse(JSON.stringify(send(x)));
  assert.deepEqual(receive(packet),x);
  return packet;
};
exchange(first);
const repeat=exchange(first);
assert.deepEqual(repeat[2][2],[[1,5]]);
assert.throws(()=>lineReferences(false)(repeat));
const renamed=exchange(make('v1','other',lines));
assert.equal(renamed[2][2][0][1],lines.join('\n'));
const next=exchange(make('v2',file,['changed',...lines.slice(1)]));
assert.equal(next[2][2][0][1],['changed',...lines.slice(1)].join('\n'));
exchange({ok:true,total:4,versions:{u:'v2'},sites:[
  {at:['u',1,2],text:'changed'},
  {at:['u',5,1],text:'🔆'},
  {at:['u',9,1],required:5301},
  {at:['u',10,11],text:'里',from:11,length:33},
]});
console.log('codec boundaries ok');
