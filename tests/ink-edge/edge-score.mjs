// Independent projection of each raw browser glyph into the camera. The
// original work bends the silhouette and bevels its rim. The new work uses
// the DOM aspect on a plane. Never estimate the transform from the result.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {png} from '../../src/image.mjs'
import {topology} from './score.mjs'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function projection(obs,actual,ref,plane){
  const t=obs.beat/60,[left,top,w,h]=obs.fit,a=obs.width/obs.height
  const right=a>1.1?Math.max(.95,left+w):left+w
  const scale=Math.min(a*(right-left),h)*1.02
  const ox=((left+right)*.5-.5)*a*10-.26*scale
  const oy=-(top+h*.5-.5)*10+scale*.083*Math.sin(t*2*Math.PI/4)
  const yaw=.19*Math.cos(t*2*Math.PI/8),c=Math.cos(yaw),s=Math.sin(yaw)
  const focal=obs.height*.5/Math.tan(28.072487*Math.PI/360)
  const {name,box}=obs.info,ratio=box[2]*a/box[3],size=name==='figure'?6:5
  const [wx,wy]=plane?[size,size/ratio]:name==='shape'?[5.5,6.2]:name==='order'?[5.24,6.32]:[6.02,6.35]
  const {width,height}=actual,out=new Uint8ClampedArray(width*height*4)
  function get(x,y){return x>=0&&x<ref.width&&y>=0&&y<ref.height?ref.rgba[(y*ref.width+x)*4]:0}
  for(let j=0,k=0;j<height;j++)for(let i=0;i<width;i++,k+=4){
    const u=(obs.x0+i+.5-obs.width*.5)/focal,v=(obs.height*.5-obs.y0-j-.5)/focal
    let x,y,z=0
    for(let iter=0;iter<(plane?1:4);iter++){
      x=(u*20-ox-(s+u*c)*scale*z)/(scale*(c-u*s))
      y=(v*(20+scale*(x*s-z*c))-oy)/scale
      if(!plane)z=.095*Math.sin(.9*x+.68*y)-.037
    }
    const px=(x/wx+.5)*ref.width-.5,py=(.5-y/wy)*ref.height-.5
    const ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy
    out[k]=(1-fy)*((1-fx)*get(ix,iy)+fx*get(ix+1,iy))+fy*((1-fx)*get(ix,iy+1)+fx*get(ix+1,iy+1))
    if(out[k]>0&&(i===0||j===0||i===width-1||j===height-1))throw Error('Projected contour exceeds probe margins')
  }
  return {width,height,rgba:out}
}

function stats(values){
  const a=values.map(Math.abs).sort((x,y)=>x-y)
  const mean=x=>x.reduce((a,b)=>a+b,0)/x.length
  return {n:a.length,mean:mean(a),rms:Math.sqrt(mean(a.map(x=>x*x))),p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}
}
// Match each smooth reference edge to the nearest equally directed crossing
// on the actual scanline. Report high-frequency residual after removing the
// same local linear trend from both masks. A missing boundary counts as a miss.
function edgeNoise(actual,ref){
  const {width:w,height:h}=actual,all=[],noise=[]
  let total=0,miss=0,missTriples=0
  for(let axis=0;axis<2;axis++){
    const m=axis?h:w,n=axis?w:h
    const lines=img=>Array.from({length:n},(_,j)=>{
        const crossings=[]
        let prev=0
        for(let i=0;i<m;i++){
            const u=img.rgba[(axis?i*w+j:j*w+i)*4]
            if((u>=128)!==(prev>=128))crossings.push({pos:i-.5+(127.5-prev)/(u-prev),rise:u>=128})
            prev=u
        }
        return crossings
    })
    const r=lines(ref),q=lines(actual)
    function nearest(line,p,radius){
        let choice
        for(const v of line){
            const d=Math.abs(v.pos-p.pos)
            if(v.rise===p.rise&&d<=radius){radius=d;choice=v}
        }
        return choice
    }
    const radius=3
    for(let j=radius;j<n-radius;j++)for(const p of r[j]){
        const a=nearest(r[j-radius],p,2.75),b=nearest(r[j+radius],p,2.75)
        if(!a||!b||Math.abs(a.pos+b.pos-2*p.pos)>.55)continue
        const delta=(b.pos-a.pos)/(2*radius),norm=1/Math.hypot(delta,1)
        total++
        const u=nearest(q[j],p,8)
        if(!u){miss++;continue}
        all.push((u.pos-p.pos)*norm)
        const f=nearest(q[j-radius],a,8),g=nearest(q[j+radius],b,8)
        if(!f||!g){missTriples++;continue}
        noise.push((u.pos-p.pos-.5*((f.pos-a.pos)+(g.pos-b.pos)))*norm)
    }
  }
  return {total,miss,missTriples,deviationPx:stats(all),roughnessPx:stats(noise)}
}
function countDiff(actual,ref){
  const w=actual.width,h=actual.height
  let a=0,b=0,over=0,under=0,deep=0,deepFull=0
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
      const refOn=ref.rgba[4*i]>=128,realOn=actual.rgba[4*i]>=128
      a+=refOn;b+=realOn;over+=!refOn&&realOn;under+=refOn&&!realOn
      if(!refOn||realOn||x<3||x>=w-3||y<3||y>=h-3)continue
      let d=true
      for(let u=-3;d&&u<=3;u++)for(let v=-3;v<=3;v++)if(u*u+v*v<=9&&ref.rgba[4*(i+u*w+v)]<128){d=false;break}
      if(d){deep++;deepFull+=actual.rgba[4*i]===0}
  }
  return {reference:a,rendered:b,over,under,deep,deepFull,iou:1-(over+under)/(a+over)}
}

assert.ok(process.argv.length>2,'node tests/ink-edge/edge-score.mjs /tmp/edge/base [/tmp/edge/after]')
for(const tag of process.argv.slice(2)){
  const get=f=>resolve(tag+'-'+f)
  const report=JSON.parse(readFileSync(get('probe.json'),'utf8')),rows=[]
  assert.deepEqual(report.rows.map(o=>o.beat),[72,584,1123])
  for(const o of report.rows){
    const actualBytes=readFileSync(get(o.beat+'.png')),referenceBytes=readFileSync(get(o.beat+'-ref.png'))
    assert.equal(o.geometry.sha,digest(actualBytes))
    assert.equal(o.reference.sha,digest(referenceBytes))
    const actual=png(actualBytes),raw=png(referenceBytes)
    const ref=projection(o,actual,raw,!!report.coverage)
    const result={beat:o.beat,text:o.info.text,points:o.info.points,
      ...topology(actual,ref),...countDiff(actual,ref),...edgeNoise(actual,ref)}
    assert.equal(result.counters,o.reference.holes,'Check the reference transform or source resolution')
    assert.ok(result.total>0&&result.roughnessPx.n>0,'No usable smooth edge')
    console.log(tag,JSON.stringify(result,(_,v)=>typeof v==='number'?+v.toFixed(4):v))
    rows.push(result)
  }
  writeFileSync(get('edge.json'),JSON.stringify(rows,null,2)+'\n')
}
