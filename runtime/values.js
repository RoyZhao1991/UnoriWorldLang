// Shared by checker and player. Decimal controls never pass through a floating-point cell.
export function checkValue(name,def,v){
  const fail=why=>{throw Object.assign(Error(name+' '+why),{code:'VALUE',path:name});};
  if(!def)fail('is not writable');
  const {type,min,max,choices}=def;
  if(type==='integer'){
    if(typeof v!=='string'||!/^[-+]?\d{1,80}$/.test(v))fail('expects integer text');
  }else if(type==='bool'){
    if(typeof v!=='boolean')fail('expects bool');
  }else if(type==='text'){
    if(typeof v!=='string'||v.length>65536)fail('expects text');
  }else if(type==='percent'||type==='decimal'){
    if(typeof v!=='string'||!/^[-+]?\d+(\.\d+)?$/.test(v)||v.length>80)fail('expects decimal text');
    // Scaled bounds and rounding are validated by the ledger.
  }else{
    const n=/^vec[234]$/.test(type)?+type.at(-1):1,vs=n===1?[v]:v;
    if(!['i32','f32'].includes(type)&&n===1)fail('has invalid type '+type);
    if(!Array.isArray(vs)||vs.length!==n)fail('expects '+type);
    for(const x of vs){
      if(!Number.isFinite(x)||!Number.isFinite(Math.fround(x))||(type==='i32'&&x!==(x|0)))fail('expects '+type);
      if(min!==undefined&&x<min||max!==undefined&&x>max)fail('outside ['+(min??'−∞')+', '+(max??'∞')+'] '+(def.unit??''));
    }
  }
  if(choices&&!choices.includes(v))fail('expected one of '+choices.join(', '));
}
