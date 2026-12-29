from pathlib import Path
import shutil,sys
src=Path('../cohort-portable-proof/main-roles')
witness='--witness' in sys.argv
dest=Path('witness' if witness else 'candidate')
if not dest.exists():shutil.copytree(src,dest)
def rewrite(file,replacements):
 p=Path('src')/(file+'.mjs')
 t=(src/p).read_text()
 for old,new in replacements:
  assert t.count(old)==1,(file,old,t.count(old))
  t=t.replace(old,new)
 (dest/p).write_text(t)
shutil.copy2('forest.mjs',dest/'src/forest.mjs')
rewrite('network',[
 ('export function lowerNetworks(', "import {startForest} from './forest.mjs';\nexport function lowerNetworks("),
 ('if(factored)stage={start:program.length,roots:[...gains.values()].filter(v=>!num(v))};',"""if(factored){
      stage={start:program.length,roots:[...gains.values()].filter(v=>!num(v))};
      stage.forest=startForest(steps,group.fixed,gains,directed);
    }"""),
 ('const incident=neighbors.map(n=>gains.get(directed(pivot,n)));',"""const incident=neighbors.map(n=>gains.get(directed(pivot,n)));
      const section=factored&&stage.forest?.sections.get(pivot);"""),
 ('const ga=incident[i],gb=incident[j];',"""const ga=incident[i],gb=incident[j];
          const omit=section&&internal.has(a)&&internal.has(b);
          if(omit)section.from??=program.length;"""),
 ('join(a,b,combined,factored);',"""join(a,b,combined,factored);
          if(omit){
            section.end=program.length;
            if(section.next===a||section.next===b)
              section.copy.set(gains.get(directed(a,b)),stage.forest.inputs.get(directed(a,b)));
          }""")])
rewrite('network-factors',[
 ('export function factorProgram(', "import {forestPlan} from './forest.mjs';\nexport function factorProgram("),
 ('  let guards=0;',"""  const sections=stage.forest?[...stage.forest.sections.values()]:[];
  const jointly=[];
  let section=0,omitted=0;
  function merge(xs,i=0,j=xs.length){
    if(j===i+1)return xs[i];
    const m=(i+j)>>1;
    return bin('||',merge(xs,i,m),merge(xs,m,j));
  }
  let guards=0;"""),
 ('    const s=program[i];',"""    const s=program[i],field=sections[section];
    if(field?.from===i)field.first=body.length;"""),
 ('      // Merge equal-sized guard groups as soon as their inputs exist.',"""      if(field&&i>=field.from&&i<field.end){
        field.tests.push(s.c);
        omitted++;
        continue;
      }
      // Merge equal-sized guard groups as soon as their inputs exist."""),
 ('  }\n  const outputs=references',"""    if(field?.end===i+1){
      const tag='$checkStar'+section++;
      if(!field.tests.length)return;
      body.push(letValue(tag,merge(field.tests)));
      jointly.push(id(tag));
      field.last=body.length-1;
    }
  }
  if(jointly.length)pending.push(merge(jointly));
  guards+=omitted;
  const outputs=references"""),
 ("  const reject={k:'if'", """  if(stage.forest)call.forest=forestPlan(stage.forest,inputs,body,references);
  const reject={k:'if'"""),
 ('operations:defs.size,guards,',"""operations:defs.size,guards,
    ...(call.forest?{forest:{blocks:section,updates:omitted}}:{}),""")])
rewrite('lower',[
 ('import { T, scalars',"""import {emitForest} from './forest.mjs';
import { T, scalars"""),
 ('      for(let i=0;i<list.length-1;i++)stmt(list[i]);',"""      if(e.forest){
        emitForest(e.forest,callee,list,{L,B,U,I,cmp,iadd,into,emit,stmt,newLocal});
        record.guarded=e.forest.groups.length;
      }else for(let i=0;i<list.length-1;i++)stmt(list[i]);""")])

if witness:
 p=dest/'src/forest.mjs'
 s=p.read_text().replace('stmt,newLocal}', 'stmt,newLocal,probe}').replace('let i=0;\n  for(const {first,last,exports}', 'probe(L(dense));\n  let i=0;\n  for(const {first,last,exports}')
 assert s.count('probe(L(dense))')==1
 p.write_text(s)
 p=dest/'src/lower.mjs'
 p.write_text(p.read_text().replace('stmt,newLocal});', "stmt,newLocal,probe(e){record.marker=alloc(1,4);emit({o:'st',t:'i32',a:I(0),off:record.marker,e});}});"))
