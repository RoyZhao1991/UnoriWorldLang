// Partial evaluation in an isolated packaging pass. The checked 'scene'
// values include all defaults inserted by the compiler. Only straight-line
// draw code with a single, immutable grade and default immersion qualifies.
function vector(e,n){
  const xs=e?.call?.k==='ctor'?e.args:[e];
  if(!xs.every(v=>v?.k==='float'&&Number.isFinite(Math.fround(v.v))))return;
  return (xs.length===1?Array(n).fill(xs[0]):xs).map(v=>Math.fround(v.v));
}
export function constants({prog,meta}){
  if(!meta.emptyDepth||!meta.sky||!meta.cinema||meta.presentation||meta.materials.length||meta.batches.length)return;
  const views=prog.fns.filter(f=>f.mod===prog.main&&f.name==='on_view');
  if(views.length!==1)return;
  const v=views[0],body=v.body.body;
  if(body.some(s=>s.k!=='scene'&&s.k!=='assign'&&s.k!=='let'))return;
  if(v.calls.some(c=>![prog.rt.syms.get('set_camera'),prog.rt.syms.get('set_grade')].includes(c.fn)))return;
  const scenes=body.filter(s=>s.k==='scene');
  const grade=scenes.find(s=>s.name==='grade'),camera=scenes.find(s=>s.name==='camera');
  if(!grade||!camera||scenes.length!==2||camera.fields.some(f=>f.name==='immersion'))return;
  const values=Object.fromEntries(grade.ty.fields.map((f,i)=>[f.name,vector(grade.vals[i],f.ty.words)]));
  const fields=['exposure','bloom','vignette','saturation','tint','fade'];
  if(fields.some(k=>!values[k]))return;
  const packed=fields.flatMap(k=>values[k]);
  if(packed.length!==8)return;
  return {grade:packed.slice(0,4),tintAndFade:packed.slice(4),dry:true};
}

export function fold(page,compiled){
  const plan=constants(compiled);
  if(!plan)return {html:page};
  // Specialize the unminified packed WGSL, never the renderer or its
  // generated mathematical formulas. Clamp, curve, gamut and dithering
  // remain in the exact original module and order.
  const tag='const embedded = ',end=', detail = ';
  const start=page.indexOf(tag)+tag.length,stop=page.indexOf(end,start);
  if(start<tag.length||stop<=start)return {html:page};
  const data=JSON.parse(page.slice(start,stop));
  const number=x=>(Number.isInteger(x)&&Math.abs(x)<1e20?x.toFixed(1):String(x))+'f';
  if(typeof data[1]!=='string'||!data[1].includes('fn encode_output('))return {html:page};
  const spec=new Map([[12,plan.grade],[13,plan.tintAndFade]]);
  const replacements=[];
  data[1]=data[1].replace(/\bF\[(\d+)\]\.(xyz|[xyzw])\b/g,(site,k,swz)=>{
    if(k==='26'&&swz==='w'&&plan.dry){replacements.push(site);return '0.0f';}
    const values=spec.get(+k);
    if(!values)return site;
    replacements.push(site);
    return swz==='xyz'?'vec3f('+values.slice(0,3).map(number).join(',')+')':number(values['xyzw'.indexOf(swz)]);
  });
  const payload=JSON.stringify(data).replaceAll('<','\\u003c');
  return {html:page.slice(0,start)+payload+page.slice(stop),plan:{...plan,replacements},wgsl:data[1]};
}
