import assert from 'node:assert/strict';
import {sizes} from './oracle.mjs';

function close(x,y,e=0.02){
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=e,x+' vs '+y);
}
function point(x,y,actual){
  close(actual[0],x);close(actual[1],y);
}
function reading(text,pattern,expected,places=3){
  const match=text.match(pattern);
  assert.ok(match,'missing '+pattern+' in '+text);
  assert.equal(match[1].split('.')[1]?.length,places,match[0]);
  close(Number(match[1]),expected,0.5*10**-places+2e-7);
}
const labels=(text,values)=>values.forEach(s=>assert.ok(text.includes(s),'missing '+s+' in '+text));

export function common(id,v,i,key){
  const [width,height]=id==='06'?sizes[Math.min(i,sizes.length-1)]:sizes[0];
  assert.deepEqual(v.errors,[]);
  assert.deepEqual(v.viewport,[width,height,1]);
  assert.equal(v.width,width);assert.equal(v.height,height);
  v.canvas.forEach((x,k)=>close(x,[0,0,width,height][k]));
  assert.deepEqual(v.scroll,[0,0]);
  if(id==='06'&&/^(Space|Arrow)/.test(key))assert.ok(v.prevented,'scroll key');
  assert.equal(v.samples,4);
  assert.equal(v.hdrFormat,'rg11b10ufloat');
  assert.equal(v.coverage,width*height);
  assert.ok(v.peak>1,'missing HDR highlights');
  assert.match(v.hdr,/^[a-f0-9]{64}$/);assert.match(v.rgba,/^[a-f0-9]{64}$/);
  assert.ok(v.runs.length);
  const reflow=id==='06',margin=reflow?8:0;
  const occupied=[];
  for(const {s,size,boxes,visible} of v.runs){
    assert.ok(visible&&boxes.length,'hidden '+s);
    if(reflow)assert.ok(size>=14-1e-5,'small '+s+' '+size);
    for(const [x,y,w,h] of boxes){
      assert.ok(w>0&&h>0&&x>=margin&&y>=margin&&x+w<=width-margin&&y+h<=height-margin,
        s+' outside '+[width,height]+' at '+[x,y,w,h]);
      for(const box of occupied)
        assert.ok(x+w<=box.x||x>=box.x1||y+h<=box.y||y>=box.y1,
          'overlapping text '+s+' and '+box.s);
      occupied.push({x,y,x1:x+w,y1:y+h,s});
      assert.ok(y+h<=height*.3||y>=height*.7||x+w<=width*.3||x>=width*.7,
        'text over centre '+s);
      if(reflow){
        assert.ok(y+h<=height*.3||y>=height*.7,'text obscures centre '+s);
        if(height>width&&s.includes('θ'))assert.ok(y+h<=height*.3,'reading must be above');
        if(height>width&&s.includes('空格'))assert.ok(y>=height*.7,'hint must be below');
      }
    }
  }
  if(reflow)for(const [,y,,h] of v.panels)assert.ok(y+h<=height*.3||y>=height*.7,'panel obscures centre');
  const [, , , ,live,,k,fifth,angle]=v.state;
  const text=v.runs.map(run=>run.s).join(' ');
  const joined=text.replace(/\s+/g,'');
  labels(joined,[fifth?'五次':'三次',live?'运行':'暂停','M','空格','0','rad']);
  reading(text,/k\s*=\s*([-+]?\d+\.\d+)/,k,id==='02'?4:3);
  reading(text,/θ\s*=\s*([-+]?\d+\.\d+)/,angle);
  if(id==='02'){
    assert.ok(/I[\s/／]*K/.test(text),text);
    assert.ok(!/[↑↓]/.test(text));
  }else labels(joined,['↑↓']);
}

export function extra(id,v,side,r){
  const world=side==='world';
  const text=v.runs.map(run=>run.s).join(' ');
  if(id==='01'){
    const [twist,peak,limit,alarm,count]=v.extra;
    labels(text,['Q','C',alarm?'超限':'正常']);
    assert.equal(Number(text.match(/报警\s*(\d+)\s*次/)?.[1]),count);
    reading(text,/δ\s*=\s*([-+]?\d+\.\d+)/,twist);
    reading(text,/峰值\s*([-+]?\d+\.\d+)/,peak);
    reading(text,/限值\s*([-+]?\d+\.\d+)/,limit);
    const [bar,fill,mark,color]=world?[v.panels[2],v.panels[3],v.panels[4],v.panels[3][4]]:v.gauge;
    assert.ok(bar[2]>100&&bar[3]>2&&mark[3]>bar[3]&&mark[2]>0);
    close(mark[0]+(world?mark[2]/2:0),bar[0]+limit*bar[2],.04);
    close(fill[0],bar[0]);close(fill[2],bar[2]*Math.min(Math.abs(twist),1),.04);
    const [red,,blue]=color.match(/\d+/g).map(Number);
    assert.ok(alarm?red>blue:blue>red,'wrong status colour');
  }
  if(id==='03')labels(text,['P',['靛蓝','青瓷','赤铜'][r.finish]]);
  if(id==='04'){
    const ratio=Math.fround((1+v.state[6])/v.state[9]);
    reading(text,/传动比\s*([-+]?\d+\.\d+)/,ratio);
    for(const n of [0,1,2])assert.ok(v.runs.some(t=>t.s===String(n)),'axis label '+n);
    const {lines,point:latest,points,axis}=v.chart;
    const history=r.history;
    if(world){
      assert.equal(lines.length,1+Math.max(0,history.length-1));
      assert.deepEqual(lines[0],[1020,630,1230,630]);
      for(let j=1;j<history.length;j++){
        const x=1230-14*(history.length-1-j);
        point(x-14,670-40*history[j-1],lines[j]);
        point(x,670-40*history[j],lines[j].slice(2));
      }
      if(history.length)point(1226,666-40*history.at(-1),latest);
      else assert.equal(latest,null);
    }else{
      assert.equal(axis,'M36 65H306');
      assert.equal(points.length,history.length);
      history.forEach((sample,j)=>point(306-18*(history.length-1-j),120-55*sample,points[j]));
      if(history.length){
        point(306,120-55*history.at(-1),latest);assert.ok(latest[2]>0);
      }else assert.equal(latest[2],0);
    }
  }
  if(id==='05'){
    labels(text,['B',r.b?'并联':'单簧']);
    reading(text,/力矩\s*=\s*([-+]?\d+\.\d+)/,v.extra[2]);
  }
}
