// Optional instrumentation in the isolated benchmark page only. Worker
// profiles execute the same code without a global sink. No sample is retained.
import assert from 'node:assert/strict';
export function stages(html){
  function mark(where,name,meta='',after=false){
    assert.equal(html.split(where).length,2,where);
    const call='globalThis.__inkStep?.('+JSON.stringify(name)+meta+');';
    html=html.replace(where,()=>after?where+'\n'+call:call+'\n'+where);
  }
  mark('const ink=sample(el,b.count,b.field||b.profile?inkProfile:null,','begin',',el.textContent');
  mark('const mask=ctx.getImageData(0,0,w,h).data;','raster',',w,h',true);
  mark('const columns=new Uint32Array(w);','assign');
  mark('if(side)sampleBands(mask,w,h,columns,ink,out.points,total','bands');
  const profile=html.match(/const attributes=profile\(mask,w,h,out.points,out.grid[^;]*;/)[0];
  mark(profile,'contour');
  mark('const cursor=new Int32Array(limit),current=','crossings');
  const line='const row=sparse&&accelerated&&active.length&&accelerated.row(axis,active,n);';
  if(html.includes(line))mark(line,'module',',axis,!!row,accelerated?.field?.buffer.byteLength',true);
  mark('const m=axis?H:W,n=axis?W:H,along=axis?cols:rows,across=axis?rows:cols,blocks=axis?bw:bh;','axis',',axis');
  mark('const side=Math.sqrt(grid.length),dx=w/(side-1),dy=h/(side-1);','resample');
  mark(profile,'profiled','',true);
  mark('      publishField(s,ink);','expand');
  mark('      publishField(s,ink);','expanded','',true);
  mark('const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});','pair');
  mark('const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});','paired','',true);
  return html;
}
export function hooks(){
  globalThis.__steps=[];
  globalThis.__inkStep=(label,...args)=>__steps.push([label,performance.now(),...args]);
}
