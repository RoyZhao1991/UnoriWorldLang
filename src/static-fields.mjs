// The actual finite set of baked instance records is known at compile time.
// Use the IEEE words, not approximate equality, including +/-0 and NaN bits.
// All visible indices still refer to the original BVH order.
export function staticFields(words,withTint){
  if(!(words instanceof Int32Array)||words.length%16||words.length<2*16)return;
  const lanes=[],fields=[];
  function same(i,j){
    for(let row=16;row<words.length;row+=16)
      if(words[row+i]!==words[row+j])return false;
    return words[i]===words[j];
  }
  for(const i of [0,1,2,4,5,6,7,8,9,10,...(withTint?[12,13,14,15]:[])]){
    let fixed=true;
    for(let row=16;row<words.length;row+=16){
      if(words[row+i]!==words[i]){fixed=false;break;}
    }
    if(fixed)fields.push({bits:words[i]>>>0});
    else{
      const j=lanes.findIndex(col=>same(i,col));
      if(j<0&&lanes.length===4)return;
      fields.push({lane:j<0?lanes.push(i)-1:j});
    }
  }
  if(!lanes.length)return;
  return {lanes,fields};
}

export function staticVertex({lanes,fields},index='visible[id]'){
  const values=fields.map(f=>f.lane===undefined?'bitcast<f32>('+f.bits+'u)':'morph[base+'+f.lane+'u]');
  const vec=(i,n)=>'vec'+n+'f('+values.slice(i,i+n).join(',')+')';
  return 'let base='+index+'*'+lanes.length+'u;\n  '+
    (values.length===14?'let instanceTint='+vec(10,4)+';\n  ':'')+
    'var p='+vec(0,3)+'+rot('+vec(3,4)+',local*'+vec(7,3)+');';
}
