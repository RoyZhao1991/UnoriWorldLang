// Compact discovery for authors. Read signatures from the same parser as
// wl build. This index is a CLI feature and adds nothing to the player.
import {readFileSync} from 'node:fs';
import {parse} from './parser.mjs';
import {Diags} from './diag.mjs';

const modules = {
  optics: ['optic','Compute conductor reflectance, dielectric Fresnel and absorption. 折射率、金属、透射、吸收、清漆','pure / surface','examples/atelier/gt.wl'],
  light: ['field','Bake a diffuse light volume from static sources, walls and moving lights. 动态漫反射、间接光、色溢、体素、遮挡','world','examples/nightport/main.wl'],
  stock: ['stock','Mount ready parts or supply a custom finish. 现成零件、板材、灯条、立柱、支杆、屏幕、贴图 Panel texture','part / mesh / material','examples/nightport/main.wl'],
  parts: ['kit','Make open frames, shouldered hubs, curved beams and bent tubes. 边框、轮毂、弧梁、弯管','mesh','examples/fixture/main.wl'],
  joint: ['joint','Check rigid fits, secondary datums and repeated spacing. 装配约束、公差、孔轴、间距','build only','examples/fixture/main.wl'],
  profile: ['p','Shape a profile or match endpoint derivatives. 轮廓、波形、曲率、曲面连续性','pure','examples/nightport/main.wl'],
  form: ['form','Build indexed sections, caps, sweeps and bevels. 截面、封口、放样、倒角','mesh','examples/atelier/gt.wl'],
  space: ['space','Compose frames, attach anchors or draw axes. 坐标轴、挂点、变换','pure / HUD','examples/nightport/main.wl'],
  finish: ['finish','Shade wet ground, brush metal, place recesses and seams. 材质、湿地、拉丝、纵深、接缝、水膜、接触阴影、多层涂层、斜纹编织、橡胶、颗粒铺面 lacquer twill rubber pavement molded textile diffuseLayer 注塑颗粒、柔光织物、漫反射层','pure / surface','examples/nightport/main.wl'],
  noise: ['n','Generate repeatable spatial variation. 噪声、纹理','pure','examples/courtyard/main.wl'],
  random: ['rng','Advance a seeded random stream. 有状态随机数','simulation','lib/random.wl']
};

export function catalog(search='') {
  const query=search.trim().toLowerCase().replace(/^std\//,'');
  const rows=[];
  for (const [name,[alias,description,stage,example]] of Object.entries(modules)) {
    if(Object.hasOwn(modules,query) && name!==query)continue;
    const id='std/'+name;
    const item={id,description,stage,use:`use ${alias} from "${id}"`,example};
    if (!query) { rows.push(item); continue; }
    const text=readFileSync(new URL('../lib/'+name+'.wl',import.meta.url),'utf8');
    const diags=new Diags();
    const defs=parse(text,diags.addFile(id,text),diags);
    if(diags.errors.length)throw new Error(diags.render());
    const all=name===query || alias===query || description.toLowerCase().includes(query);
    const symbol=query.startsWith(alias+'.')?query.slice(alias.length+1):query;
    const exports=defs.filter(d=>d.pub && (all || (name+'.'+d.name).toLowerCase().includes(symbol))).map(d=>{
      const signature=text.slice(d.sp[1],d.sp[2]).split('{',1)[0].replace(/^pub /,'').trim();
      return {name:d.name,kind:d.part?'part':d.k,signature,line:diags.pos(d.nsp).line};
    });
    if(exports.length)rows.push({...item,exports});
  }
  return rows;
}

export function showCatalog(args) {
  const json=args.includes('--json');
  const search=args.filter(s=>s!=='--json').join(' ');
  const rows=catalog(search);
  if(json)console.log(JSON.stringify(rows,null,2));
  else if(!rows.length)console.error('No match. Run wl catalog to list modules.');
  else for(const m of rows){
    console.log(m.id+'  ['+m.stage+']  '+m.description);
    console.log('  '+m.use+'    '+m.example);
    for(const d of m.exports??[])console.log('  '+d.signature);
  }
  if(!rows.length)process.exitCode=1;
}
