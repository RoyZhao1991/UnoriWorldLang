// Small linker for individual, non-recursive WGSL library functions. Input
// can also be WGSL embedded in the cloud runtime. Never execute that module
// to discover declarations. Keep the original spelling, including comments.
function* scan(source,start,pattern){
  pattern.lastIndex=start;
  const comment=/\/\*|\*\//g;
  for(let m;(m=pattern.exec(source));){
    const word=m[0];
    if(word.startsWith('//'))continue;
    if(word==='/*'){
      // WGSL block comments nest. A line marker inside one is ordinary
      // text. Conversely, a line comment can contain unmatched delimiters.
      comment.lastIndex=pattern.lastIndex;
      let depth=1;
      while(depth){
        const marker=comment.exec(source);
        if(!marker)throw Error('Unclosed WGSL comment');
        depth+=marker[0]==='/*'?1:-1;
      }
      pattern.lastIndex=comment.lastIndex;
    }else yield {word,start:m.index,end:pattern.lastIndex};
  }
}
const tokens=(s,start=0)=>scan(s,start,/\/\/[^\r\n]*|\/\*|[a-zA-Z_]\w*|\d+|->|[^\s]/g);

// The ABI is a flat argument type list and a single return type. Bind
// external names or an exact resource projection (e.g. F[7].y). Every
// declared resource must be present. Unexpected uses of its root fail.
export function wgslFunctions(source){
  // Index declarations once. Only tokenise bodies that were requested.
  const declarations=new Map();
  for(const fn of scan(source,0,/\/\/[^\r\n]*|\/\*|\bfn\b/g)){
    const id=tokens(source,fn.end).next().value?.word;
    if(!declarations.has(id))declarations.set(id,[]);
    declarations.get(id).push(fn.start);
  }
  return (name,params,result,{as=name,bind={}}={})=>{
    const found=declarations.get(name)??[];
    if(found.length!==1)throw Error('Expected one WGSL function '+name+', found '+found.length);
    const ts=[],word=i=>ts[i]?.word;
    let braces=0;
    for(const token of tokens(source,found[0])){
      ts.push(token);
      if(token.word==='{')braces++;
      if(token.word==='}'&&--braces===0)break;
    }
    let i=0;
    const need=expected=>{
      if(word(i++)!==expected)throw Error('WGSL signature mismatch for '+name+': expected '+expected);
    };
    const from=ts[i].start,decl=ts[i+1];
    i+=2;
    const locals=new Set();
    need('(');
    for(const [n,type] of params.entries()){
      if(n)need(',');
      if(!/^[a-zA-Z_]\w*$/.test(word(i)??''))throw Error('Missing WGSL parameter in '+name);
      locals.add(word(i++));need(':');need(type);
    }
    if(params.length&&word(i)===',')i++;
    need(')');need('->');need(result);need('{');
    if(braces)throw Error('Unclosed WGSL function '+name);
    const imports=new Map();
    for(const [path,value] of Object.entries(bind)){
      const parts=Array.from(tokens(path),t=>t.word);
      if(!parts.length||imports.has(parts[0]))throw Error('Ambiguous WGSL binding '+path);
      const target=tokens(value).next().value?.word;
      imports.set(parts[0],{parts,value,target,used:false});
    }
    let out=source.slice(from,decl.start)+as,last=decl.end;
    for(;i<ts.length;i++){
      const token=ts[i];
      if(['let','var','const'].includes(token.word)){
        let id=i+1;
        // WGSL permits an explicit address space before the local name.
        // Check both the imported root and its new name against it.
        if(token.word==='var'&&word(id)==='<'){
          while(id<ts.length&&word(id)!=='>')id++;
          if(id===ts.length)throw Error('Unclosed WGSL variable qualifier in '+name);
          id++;
        }
        locals.add(word(id));
      }
      const ref=imports.get(token.word);
      if(ref&&word(i-1)!=='.'){
        if(locals.has(token.word)||locals.has(ref.target))
          throw Error('Shadowed resource '+token.word+' in '+name);
        if(!ref.parts.every((part,n)=>word(i+n)===part))
          throw Error('Unexpected use of '+token.word+' in '+name);
        out+=source.slice(last,token.start)+ref.value;
        i+=ref.parts.length-1;
        last=ts[i].end;
        ref.used=true;
      }
    }
    for(const {parts,used} of imports.values())if(!used)
      throw Error('Missing resource '+parts.join('')+' in '+name);
    return out+source.slice(last,ts[i-1].end)+'\n';
  };
}
