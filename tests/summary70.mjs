// Rebuild the review from original IDs and measurements. Keep editorial
// judgments in review.json. The portable and IR checks never set core=true.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const review=read('acceptance/review.json'),cpu=read('evidence/review70.json'),gpu=read('evidence/portable70.json');
const ids=xs=>xs.map(x=>x.id);
assert.equal(review.length,70);
assert.deepEqual(ids(cpu.records),ids(review));assert.deepEqual(ids(gpu.results),ids(review));
assert.ok(gpu.results.every(r=>r.ok));assert.equal(cpu.proofs,70);
const core=review.filter(r=>r.core).length;
assert.equal(core,cpu.core);
const open=review.filter(r=>!r.core);
const modules=['GPU 并行计算','粒子与实例','跨尺度空间','采样及形态转换','身份与溯源','相机与约束','材质与光照','光学与后处理','拾取与交互','预算和恢复'];
console.log('# WorldLang 原始 70 项复核进度\n');
console.log('在最初 70 项里，**'+core+' 项已有纯 WorldLang 入口和核心行为证据，'+open.length+' 项仍缺关键能力或验证**。相对历史的 '+cpu.baseline+' 项，净增 '+(core-cpu.baseline)+' 项。十组都保留原编号。\n');
console.log('70 份独立源程序都通过编译、优化验证、Wasm 初始化与单步检查。在本机 Chrome 中分别加载离线发布版，经过三个动画帧后截屏，均未检测到异常。运行检查只证明能启动和推进。功能判断还要看逐项的计算结果、交互、画面或反例。\n');
console.log('尚未完成最终验收。各项还需要适用范围内的完整画质与性能对照、复合负载和跨设备证据。纯计算程序可能没有可见图形。\n');
console.log('[核心竞争力专项实测](COMPETITION.zh-CN.md)保留上述验收口径。通用渲染优化已接入，六轮合并后两个作品的四组吞吐均低于 Three.js。首稿改动 Token 也高于 Three.js。另见[网络保存状态、提交与局部覆盖](RETAIN.zh-CN.md)和[条件文字](conditional-text.md)。纯 .wl 综合作品《形态与秩序》联动了字粒、材质、运动、温度和图表。\n');
console.log('[旋转接触与瞬态推导](EVOLUTION.zh-CN.md)以智能演示《余温》检验从几何和材料到联立方程、作者局部控制和动态标注。新增 `advance` 为热学和电学共用的隐式时间步进。保留三端独立材质反例，另对共用光照和显式视距合成的[整帧调度](../tests/relief-schedule/README.md)测量吞吐、延迟、启动与资源。当前未达到 1.5 倍。\n');
console.log('上一轮以[从空间推导方程与作者控制](SPATIAL-INFERENCE.zh-CN.md)为重点。环境类型确定物理假设，编译器根据几何和属性生成候选连接及守恒式。作者可对单条关系或属性指定、叠加、关闭和解除规则。以散热、滑动电刷和字粒演示验证。新增[三维数据标注](CALLOUTS.zh-CN.md)、双分量光路联立求解及[动态跨引擎画质对照](../tests/mesh-relief/README.md)。保持 68 项核心证据，07.03 与 10.05 继续单列。\n');
console.log('智能演示优先。通用性是语言架构和验收的硬要求。[从局部定律生成非线性方程](NONLINEAR.zh-CN.md)记录任意连接的适用条件、独立盲写、交互光学演示和两项未采用的渲染优化。[对象关系与稳态方程](NETWORK.zh-CN.md)，同一编译器只换 .wl 的介质顺序、数量、连接、边界和观测量即可重新列式。保留已有光学特化，其证据单列。以[散热交互演示、盲测与外部对照](FLOW-AND-TYPE.zh-CN.md)复核四条主线。已覆盖有参考边界的线性和正切线斜率的非线性标量网络。原有 68 项核心证据计数保持不变。\n');
console.log('上一轮的重点是[动态出射面自动推导](OPTICAL-EXIT.zh-CN.md)和[正文、三维几何、图表与自动避让](IMPRINT.zh-CN.md)。同步核对[三方 GPU 诊断](../tests/orbit-stages/README.md)和真实作品源码、Token、修复记录。详见[四线验收与反例](EXIT-AND-TYPE.zh-CN.md)。\n');
console.log('**07.03 仍待验。** 已暂停《三棱光》搜索初值、迭代次数、阈值和逐画面修补。保留旧实现、独立参考和全部反例。按[行业方案适用域](OPTICS-INDUSTRY.zh-CN.md)区分镜中可见性、折射光路与焦散能量。采用[整帧差分](../tests/exit-diff/README.md)及独立物理判读，已发现接收带外漏路和能量高估。旧证据和在途结果单列，不把候选直接切为默认。研发临时录像在验证完成、记录轻量证据后清理，保留作品源素材和交付件。\n');
console.log('继续推进[通用方程求解](EQUATION.zh-CN.md)，用 **07.03** 的[多光路反射和折射](FOLD-INVERSE.zh-CN.md)验证。性能以[同算法的 Babylon.js 和 Three.js 对照](EQUATION-BASELINES.zh-CN.md)为准，整帧和纯计算分别报告。[原生 GPU 批量求逆](INVERSE-GPU.zh-CN.md)已对《三棱光》十个姿态的双界面接收带核对光路。[实时参数和主流框架对照](LIVE-INVERSE.zh-CN.md)给出《弦环》整帧外部基线。[并行建表与光能核验](PARALLEL-INVERSE.zh-CN.md)覆盖六姿态、1080p 和 4K 钴蓝接收带。原九路作品存在光能偏差。[日光响应和行业基线](SOLAR-RESPONSE.zh-CN.md)已把方程接入完整作品中钴蓝玻璃的内部区域，两档共 72,714 个镜面 HDR 样点满足逐通道 1% 误差界。三方同画质计时仅覆盖钴蓝接收带。其他区域、有限光源、整帧跨引擎对照和稳定 4K 实时仍待验证。暂停《潮弦》跑分，保留[既有对照](KINETIC-COST.zh-CN.md)。**10.05 跨实体设备实测为发布前待验**。两项均保留未通过状态。\n');
console.log('| 模块 | 核心行为有证据 | 还缺关键证据的编号 |\n|---|---:|---|');
modules.forEach((label,i)=>{
 const prefix=String(i+1).padStart(2,'0'),rows=review.filter(x=>x.id.startsWith(prefix));
 console.log('| '+prefix+' '+label+' | '+rows.filter(r=>r.core).length+' / '+rows.length+' | '+(ids(rows.filter(r=>!r.core)).join('、')||'无')+' |');
});
console.log('\n## 仍有缺口的 '+open.length+' 项\n');
for(const row of open)console.log('- **'+row.id+' '+row.requirement+'**　'+row.reason);
console.log('\n## 逐项证据\n');
console.log('以下路径均相对于项目根目录。源码压缩包内的 docs 版本可以直接跳转到对应文件。「新增」沿用原复核的核心行为口径。\n');
console.log('| 程序 | 原始需求 | 作者入口 | 核心证据 | 实测范围和限制 |\n|---|---|---|---|---|');
for(const [i,row] of review.entries()){
 const c=cpu.records[i];
 assert.equal(row.core,c.core);
 const label=!row.core?'有缺口':c.previous?'已有':'新增';
 console.log('| ['+row.id+'](../'+c.prog+') | '+row.requirement+' | '+row.entry+' | ['+label+'](../'+row.evidence+') | '+row.reason+' |');
}
console.log('\n## 复验\n');
console.log('版本内保留 [历史复核](LANGUAGE70.zh-CN.md)、[本次人工判定](../acceptance/review.json)、[编译与优化验证](../evidence/review70.json)、[发布版启动检查](../evidence/portable70.json)、[同画质测速](PERFORMANCE.zh-CN.md) 及 [AI 开发试用](AI-TRIALS.zh-CN.md)。\n');
console.log('运行 `node tests/review70.mjs` 和 `node tests/portable70.mjs` 可以复查编译与浏览器启动。运行 `node tests/portable70.mjs --check` 可离线重编 70 份网页并比对浏览器采集时的 SHA-256。运行 `npm test` 执行回归。完整的本机数据和重跑方法见各模块说明。');
