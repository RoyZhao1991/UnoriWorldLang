import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const source=createHash('sha256').update(read('examples/continuum/main.wl')).digest('hex');
const sets=['','-rerun','-depth'].map(s=>JSON.parse(read('evidence/continuum'+s+'.json')));
const fmt=x=>Number(x.toFixed(4));
const cols=a=>[a.median,a.p95,a.p99].map(fmt).join(' / ');
const row=a=>console.log('| '+a.join(' | ')+' |');
console.log('# 连续形变实测\n');
console.log('同一份 [WorldLang 源程序](../examples/continuum/main.wl) 在 Apple M4 的 Chrome 硬件 WebGPU 上推动 98,304 个粒子，保留全部点和四倍抗锯齿、程序天空、辉光、暗角与调色，固定原生输出尺寸。常规帧包含指针移动、一个 60 Hz 模拟步、视图与绘制。每种配置计时 408 个单帧和 102 个四帧批次，分两轮交叉顺序，覆盖结形、运输过程、球面。以下都是 WorldLang 内部对照。\n');
console.log('## 编译器删除无贡献的工作\n');
console.log('仅在编译期能够确定没有深度写入网格、体积雾、光柱、反射与电影后处理等依赖时，使用已知的清屏距离。省去场景距离附件、遮蔽图、阴影级联与环境卷积，保留多重采样深度测试。对照双方均启用其他优化。在首帧、各区间首尾和点选结果检查全图 RGBA 摘要与输出端口。两档结果一致。\n');
row(['尺寸','清屏距离优化','单帧 ms','连续每帧 ms','已知 GPU 分配 MiB','首帧 ms，两轮']);
row(['---','---','---:','---:','---:','---:']);
for(const data of sets){
  assert.equal(data.sourceSha256,source);
  assert.ok(data.measurements.every(m=>m.gate.identical&&m.runs.every(r=>r.cloudDrawn===98304&&r.scale===1&&!r.adapter.fallback)));
}
for(const m of sets[2].measurements)for(const [name,r] of Object.entries(m.results)){
  const runs=m.runs.filter(a=>a.variant===name);
  assert.ok(sets[2].metadata[name].opt);
  row([m.width+'×'+m.height,sets[2].metadata[name].emptyDepth?'开':'关',cols(r.single.complete),cols(r.continuous.complete),fmt(runs[0].gpuKnownBytes/1048576),runs.map(x=>fmt(x.firstFrameMs)).join(' / ')]);
}
console.log('\n每个时间格依次为中位数、P95、P99。连续绘制每四帧等一次队列完成，按每批平均每帧计。时间包含 GPU 队列完成，不包含屏幕扫描和系统输入派发。资源列只计算已登记分配。\n');
for(const m of sets[2].measurements){
  const r=m.results.optimized;
  console.log('- '+m.height+'p 的单帧和持续吞吐分别为基线的 '+fmt(m.ratios.single.median)+' 和 '+fmt(m.ratios.continuous.median)+' 倍。另测 22 次点选、保存和恢复，其中位耗时分别为 '+[r.clicks,r.snapshots,r.restores].map(a=>fmt(a.median)).join('、')+' 毫秒。');
}
console.log('\n## 先前波动与限制\n');
console.log('在这项改动之前，两次分别切换整个编译器优化的结果如下。右侧速度比用关闭优化时的中位数除以开启优化时的中位数。\n');
row(['测试','尺寸','单帧关闭 / 开启 ms','连续关闭 / 开启 ms','单帧倍数','连续倍数']);
row(['---','---','---:','---:','---:','---:']);
for(const [i,set] of sets.slice(0,2).entries())for(const m of set.measurements){
  const timings=mode=>Object.values(m.results).map(r=>fmt(r[mode].complete.median)).join(' / ');
  row([i+1,m.height+'p',timings('single'),timings('continuous'),fmt(m.ratios.single.median),fmt(m.ratios.continuous.median)]);
}
console.log('\n首轮 4K 最后一个未优化测段在单页内出现明显提速。换序重测未复现相同幅度，原因未定。保留两轮原始数据。两次不能作为稳定加速的依据。删除无贡献工作的对照也只来自一台设备，未和其他引擎比较相同粒子作品。\n');
console.log('使用 `node tests/continuum-bench.mjs --depth-only` 隔离清屏距离优化，`node tests/continuum-bench.mjs` 在当前版本切换整个编译器优化。原始记录保存在 [首次](../evidence/continuum.json)、[复测](../evidence/continuum-rerun.json) 和 [独立开关](../evidence/continuum-depth.json)。');
