// Diagnose differing pixel centres in the dense grid. This analysis never
// relaxes the comparison gate. Assumes square pixels and an axial camera.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {png} from '../src/image.mjs';
import assert from 'node:assert/strict';

const [report,folder,...peers]=process.argv.slice(2);
const {width,height,count,eye,grid}=JSON.parse(readFileSync(report,'utf8'));
assert.ok(width===1920||width===3840);
const [step,sx,sy,sz,amp,fx,fy]=grid;
const cols=width/12,rows=height/11.25;
assert.equal(rows*cols,count);
function ray(x,y,time){
  const focal=height/(2*Math.tan(.927295218/2));
  const dx=(x+.5-width/2)/focal,dy=(height/2-y-.5)/focal;
  let best;
  for(let i=0;i<count;i++){
    const cx=(i%cols-(cols-1)/2)*step,cy=(Math.floor(i/cols)-(rows-1)/2)*step;
    const h=sy*(1+amp*Math.sin(time+cx*fx+cy*fy));
    const x0=(cx-sx)/dx,x1=(cx+sx)/dx,y0=(cy-h)/dy,y1=(cy+h)/dy;
    const enter=Math.max(eye-sz,Math.min(x0,x1),Math.min(y0,y1));
    const exit=Math.min(eye+sz,Math.max(x0,x1),Math.max(y0,y1));
    const overlap=exit-enter;
    if(!best||overlap>best.overlap)best={i,cx,cy,h,enter,exit,overlap};
  }
  const {cy,h,enter,exit}=best;
  return {...best,centreHit:exit>=enter,topAtEntry:height/2-focal*(cy+h)/enter,
    bottomAtEntry:height/2-focal*(cy-h)/enter};
}
const rowsOut=[];
for(const time of [.123,1.9,3.87]){
  function get(dir,tag){
    const p=png(readFileSync(join(dir,tag+'GPU'+time+'.png')));
    assert.deepEqual([p.width,p.height],[width,height]);
    return Buffer.from(p.rgba);
  }
  const a=get(folder,'world'),b=get(folder,'babylon'),c=get(folder,'three');
  const changes=[];
  for(let j=0;j<a.length;j+=4){
    const rgb=u=>u.readUIntBE(j,3);
    if(rgb(a)===rgb(b)&&rgb(a)===rgb(c))continue;
    const x=j/4%width,y=Math.floor(j/4/width);
    if(changes.length<32)changes.push({x,y,world:rgb(a),babylon:rgb(b),three:rgb(c),ray:ray(x,y,time)});
    else throw Error('Too many differences for an edge diagnosis');
  }
  rowsOut.push({time,identicalRGBA:peers.map(dir=>a.equals(get(dir,'world'))),changes});
}
console.log(JSON.stringify(rowsOut,null,2));
