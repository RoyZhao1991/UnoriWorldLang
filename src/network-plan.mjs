// Structure only. Positive edge weights make an anchored scalar network
// nonsingular. A Dirichlet node supplies a value, never a coupling between
// unknowns, even when several components share the same boundary.
const maxNodes=128,maxLinks=512;

export function planNetwork({nodes,links,injections=[],queries=[]}){
  if(nodes.length>maxNodes||links.length>maxLinks)
    throw RangeError('network supports at most '+maxNodes+' nodes and '+maxLinks+' links');
  const index=new Map(nodes.map(({name},i)=>[name,i]));
  const at=name=>{
    const i=index.get(name);
    if(i===undefined)throw TypeError('unknown network node '+name);
    return i;
  };
  const names=nodes.map(n=>n.name);
  const fixed=nodes.map(n=>n.fixed);
  const adj=nodes.map(()=>new Set());
  for(const {a,b} of links){
    const i=at(a),j=at(b);
    if(i!==j){adj[i].add(j);adj[j].add(i);}
  }

  const groups=[],owner=new Map(),unanchored=[];
  function group(){
    const g={nodes:[],fixed:[],unknown:[],links:[],injections:[],outputs:[],steps:[],fill:0};
    groups.push(g);
    return g;
  }
  const seen=new Set();
  for(let i=0;i<nodes.length;i++){
    if(fixed[i]||seen.has(i))continue;
    const g=group(),members=new Set([i]),stack=[i];
    seen.add(i);
    while(stack.length){
      const v=stack.pop();
      for(const j of adj[v]){
        members.add(j);
        if(!fixed[j]&&!seen.has(j)){seen.add(j);stack.push(j);}
      }
    }
    for(let j=0;j<nodes.length;j++)if(members.has(j)){
      g.nodes.push(names[j]);
      if(fixed[j])g.fixed.push(names[j]);
      else{g.unknown.push(names[j]);owner.set(names[j],g);}
    }
    // A query never hides a floating component. Do not emit any pivot
    // schedule for it: the final diagonal would be zero.
    if(!g.fixed.length)unanchored.push(g.unknown);
  }

  // Keep original parallel links for individual flow queries. Fixed-only
  // links need no solve, and only share a group with their own endpoint pair.
  const pairs=new Map();
  for(const {name,a,b} of links){
    let g=owner.get(a)??owner.get(b);
    if(!g){
      const i=at(a),j=at(b),lo=Math.min(i,j),hi=Math.max(i,j),id=lo*maxNodes+hi;
      g=pairs.get(id);
      if(!g){
        g=group();pairs.set(id,g);
        g.nodes=lo===hi?[names[lo]]:[names[lo],names[hi]];
        g.fixed=g.nodes.slice();
      }
    }
    g.links.push(name);
    owner.set(name,g);
  }
  injections.forEach(({node},i)=>{
    if(!fixed[at(node)])owner.get(node).injections.push(i);
  });

  // A fixed potential is a direct lookup. Attach it once to an already
  // requested component, or return a singleton rather than solving any
  // adjoining component. Output order follows the requested order.
  const wanted=new Set(queries.length?queries:[...names,...links.map(l=>l.name)]);
  const selected=new Set();
  for(const key of wanted){
    const g=owner.get(key);
    if(g){if(g.fixed.length)selected.add(g);}
    else if(!index.has(key))throw TypeError('unknown network query '+key);
  }
  const components=groups.filter(g=>selected.has(g));
  for(const g of components)for(const key of g.fixed)if(!owner.has(key))owner.set(key,g);
  for(let i=0;i<nodes.length;i++)if(fixed[i]&&wanted.has(names[i])&&!owner.has(names[i])){
    const g=group();
    g.nodes.push(names[i]);g.fixed.push(names[i]);
    owner.set(names[i],g);components.push(g);
  }
  for(const key of wanted){
    const g=owner.get(key);
    if(g.fixed.length)g.outputs.push(key);
  }
  for(const g of components)triangulate(g,adj,fixed,names,at);
  return {components,unanchored};
}

// Eliminating a pivot couples its remaining neighbors. Count only new
// undirected adjacencies involving at least one unknown. Updates to a
// previously present pair, even via a second path, are not new fill.
function triangulate(g,adj,fixed,names,at){
  const active=new Set(g.unknown.map(at));
  function fill(list,commit=false,limit=Infinity){
    let count=0;
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],b=list[j];
      if((fixed[a]&&fixed[b])||adj[a].has(b))continue;
      if(++count>limit)return count;
      if(commit){adj[a].add(b);adj[b].add(a);}
    }
    return count;
  }
  while(active.size){
    let pivot,cost=Infinity,degree=Infinity;
    // Iteration is in declaration order, the final tie breaker.
    for(const v of active){
      const n=adj[v].size;
      if(cost===0&&n>=degree)continue;
      const candidate=fill([...adj[v]],false,cost);
      if(candidate<cost||(candidate===cost&&n<degree)){
        pivot=v;cost=candidate;degree=n;
      }
    }
    const list=[...adj[pivot]].sort((a,b)=>a-b);
    g.steps.push({pivot:names[pivot],neighbors:list.map(i=>names[i])});
    g.fill+=fill(list,true);
    for(const v of list)adj[v].delete(pivot);
    active.delete(pivot);
  }
}

// Knuth TwoSum compensation for independent source or balance terms.
export function sumTerms(terms,add,sub){
  if(terms.length<3)return terms.reduce(add,0);
  let total=terms[0],carry=0;
  for(const x of terms.slice(1)){
    const t=add(total,x),part=sub(t,total);
    carry=add(carry,add(sub(total,sub(t,part)),sub(x,part)));
    total=t;
  }
  return add(total,carry);
}
