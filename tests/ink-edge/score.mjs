// Binary topology uses 8-connected foreground, 4-connected background.
// Exact no-coverage pixels are tracked separately from <50% coverage.
function components({width:w,height:h,rgba},regions){
  const size=w*h,labels=new Uint8Array(size),queue=new Int32Array(size)
  let count=0
  for(let i=0;i<size;i++)count+=(labels[i]=rgba[i*4]>=128?1:0)
  const holes=[],pieces=[]
  for(let i=0;i<size;i++){
    const label=labels[i]
    if(label===2)continue
    let head=0,n=0,outer=false,full=0,lowX=w,highX=0,lowY=h,highY=0
    queue[n++]=i;labels[i]=2
    function visit(j){if(labels[j]===label){queue[n++]=j;labels[j]=2}}
    while(head<n){
      const j=queue[head++],x=j%w,y=(j/w)|0
      if(rgba[4*j]===0)full++
      if(!x||!y||x===w-1||y===h-1)outer=true
      lowX=Math.min(lowX,x);highX=Math.max(highX,x);lowY=Math.min(lowY,y);highY=Math.max(highY,y)
      if(x>0)visit(j-1)
      if(x<w-1)visit(j+1)
      if(y>0)visit(j-w)
      if(y<h-1)visit(j+w)
      if(label){
        if(y>0&&x>0)visit(j-w-1)
        if(y>0&&x<w-1)visit(j-w+1)
        if(y<h-1&&x>0)visit(j+w-1)
        if(y<h-1&&x<w-1)visit(j+w+1)
      }
    }
    if(label)pieces.push(n)
    else if(!outer){
      holes.push({area:n,full,box:[lowX,lowY,highX+1-lowX,highY+1-lowY]})
      if(regions)for(let k=0;k<n;k++)regions[queue[k]]=holes.length
    }
  }
  pieces.sort((a,b)=>b-a)
  return {w,h,count,pieces,holes}
}

export function analyze(image){
  const {holes,...rest}=components(image)
  holes.sort((a,b)=>b.area-a.area)
  return {...rest,holes:holes.length,fullHoles:holes.filter(x=>x.full>0).length,
    holeArea:holes.reduce((s,x)=>s+x.area,0),empty:holes.reduce((s,x)=>s+x.full,0),biggest:holes.slice(0,5)}
}

export function topology(actual,reference){
  const n=actual.width*actual.height,left=new Uint32Array(n),right=new Uint32Array(n)
  const a=components(actual,left),b=components(reference,right)
  // Compare intersections, not the rank of areas. A multi-pixel defect
  // cannot be excused by the disappearance of a different real counter.
  const pairs=new Map(),stride=b.holes.length+1
  for(let i=0;i<n;i++)if(left[i]&&right[i]){
    const k=(left[i]-1)*stride+right[i]-1
    pairs.set(k,(pairs.get(k)??0)+1)
  }
  const matched=new Set(),counterIoU=[]
  for(const [key,intersection] of pairs){
    const i=Math.floor(key/stride),j=key%stride
    const iou=intersection/(a.holes[i].area+b.holes[j].area-intersection)
    // IoU > 1/2 implies a unique match in both directions.
    if(iou>.5){matched.add(i);counterIoU.push(iou)}
  }
  const extra=a.holes.filter((_,i)=>!matched.has(i)).sort((a,b)=>b.area-a.area)
  return {counters:b.holes.length,missingCounters:b.holes.length-matched.size,counterIoU,
    pieces:a.pieces.length,referencePieces:b.pieces.length,
    extra:extra.length,extraWithZero:extra.filter(h=>h.full>0).length,
    extraArea:extra.reduce((s,h)=>s+h.area,0),extraFull:extra.reduce((s,h)=>s+h.full,0),
    largestExtra:extra[0]??null}
}
