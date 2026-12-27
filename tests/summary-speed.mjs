// The numbers below are derived directly from all six rounds. Include both
// 4K series, even if a repetition reverses an earlier tail regression.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const load=n=>JSON.parse(readFileSync(new URL('../evidence/packed-'+n+'.json',import.meta.url),'utf8'));
const series=[1,2,4,'rerun4'].map(load);
const fmt=(v,n=3)=>Number(v.toFixed(n)).toString();
const three=r=>[r.median,r.p95,r.p99].map(v=>fmt(v,5)).join(' / ');
const med=a=>{a.sort((x,y)=>x-y);return fmt((a[2]+a[3])/2,2)};
const labels=['960×540','1920×1080','3840×2160 A','3840×2160 B'];
const names={world:'WorldLang',babylon:'Babylon.js',three:'Three.js'};
console.log('# WorldLang 同画质性能对照\n');
console.log('**4K 静态放置加 GPU 动画，两组六轮连续绘制吞吐为 Babylon.js 的 1.54 和 1.56 倍。单帧延迟、尾部延迟、小场景及综合负载尚未达到 1.5 倍目标。** 三档均在同一 Apple M4 的 Metal 3 硬件适配器上测试。\n');
console.log('## 单帧延迟与持续吞吐\n');
console.log('每格按中位数、P95、P99 排列。单位为毫秒。单帧从更新输入计到 GPU 队列完成，不含显示器扫描。连续绘制每 16 帧等待一次，分位数取每批的平均帧耗时。提交列只计到 CPU 完成提交。\n');
console.log('| 负载 | 实现 | 单帧 | 连续每帧 | CPU 提交 |\n|---|---|---:|---:|---:|');
const ratios=[],starts=[];
for(const [i,d] of series.entries()){
  assert.ok(d.exactRGB&&d.rounds.length===6);
  for(const round of d.rounds){
    assert.ok(!round.gpu.fallback&&round.comparable);
    assert.ok(Object.values(round.quality).every(q=>q.frames.every(f=>f.max===0)));
  }
  for(const suffix of (i===0?['','GPU']:['GPU'])){
    const label=labels[i]+(suffix?' GPU 动画':' CPU 更新');
    for(const key of ['world','babylon','three']){
      const id=key+suffix,r=d.results[id];
      console.log('| '+[label,names[key],three(r.endToEnd),three(r.batched),three(r.submit)].join(' | ')+' |');
      const build=d.rounds[0].buildStats[id];
      starts.push([label,names[key],med(d.rounds.map(row=>row.setupMs[id])),build?med(d.rounds.map(row=>row.buildStats[id].compileMs)):'—',build?.wasmMemoryBytes??'—',build?.staticUploadBytes??'—']);
    }
    const ratio=d.speedupVsFastestPeer[suffix?'vertex':'cpu'];
    ratios.push([label,three(ratio.endToEnd),three(ratio.batched),three(ratio.submit)]);
  }
}
console.log('\n## 相对两个对照中该项更快者的倍数\n');
console.log('大于 1 表示 WorldLang 耗时更少，小于 1 表示落后。每项用对手较小的耗时除以 WorldLang 耗时，三个分位分别计算。\n');
console.log('| 负载 | 单帧 | 连续每帧 | CPU 提交 |\n|---|---:|---:|---:|');
for(const row of ratios)console.log('| '+row.join(' | ')+' |');
console.log('\n4K A 第六轮，WorldLang 的最后 25 次单帧等待连续超过 5 毫秒，当轮 CPU 提交峰值 0.225 毫秒。4K B 重复同一协议未再出现同样的尾部异常，不能据此排除问题。保留两次完整原始数据，尚不能将异常具体归因于浏览器调度、驱动或设备负载。\n');
console.log('## 首次装载和资源\n');
console.log('装载列为浏览器启动单个页面至测试入口可用的六轮中位毫秒。WorldLang 等待首帧完成，另两者等到库和场景初始化，可能延迟编译到首次绘制。这三个时点不同，不能据此计算启动领先倍数。WorldLang 编译指开发机将 .wl 构建成 Wasm 的耗时，不含计算对照库的构建。横线表示没有获取同口径的测量值。内存列是 Wasm 布局字节，上传列仅计静态变换记录，均非总内存。\n');
console.log('| 负载 | 实现 | 装载 ms | 编译 ms | Wasm 布局 B | 静态实例上传 B |\n|---|---|---:|---:|---:|---:|');
for(const row of starts)console.log('| '+row.join(' | ')+' |');
console.log('\n## 为什么会慢，改了什么\n');
console.log('旧版绘制很少的几何时，传输、计时回读和呈现的固定成本可能抵消 GPU 绘制的优势。此前对 CPU 更新的实例做了分列上传和可见性缓存。现在编译器还会检查所有静态记录的浮点位模式。常量嵌入着色器，完全相同的列只保留一份，仍通过原可见性表寻址。64 字节的实例在此场景只需要两个独立的 32 位值。4K 的首次变换上传从 3,932,160 降至 491,520 字节。三角形数、顺序、材质计算和精度不变。多级细节、混合用途或无法证明的记录继续采用通用路径。\n');
console.log('独立的 4K 计时查询中，WorldLang、Babylon.js、Three.js 的渲染通道中位耗时分别为 0.731、0.9833、1.867 毫秒。每帧队列写入分别为 4、80、80 字节。WorldLang 和 Babylon.js 均提交一次绘制。GPU 时间与等待队列完成的墙钟时间有不同含义，提交优势不能直接乘到整帧。\n');
console.log('## 画质约束和复现\n');
console.log('三个引擎均用同一 WebGPU 适配器、固定分辨率、白色盒体、黑底、单实例化绘制、无光照、无抗锯齿和后处理。每轮预热 60 帧，单帧每实现共 720 次，连续绘制每实现共 120 批。三档分别为 3,840、15,360、61,440 个实例，分别有 46,080、184,320、737,280 个三角形。每轮检查 0.123、1.9、3.87 秒完整图像，RGB 最大误差均为 0。三个抽查时刻不代表所有帧等价。\n');
console.log('1080p 复测中，关闭静态字段压缩时，3.87 秒位置 (1479, 722) 与两套对照差一个像素，开启后与对手一致。该采样点距轮廓约 0.00054 像素。新旧 WorldLang 之间仍有这个像素的差别，因此不能声称优化前后完全逐像素不变。未放宽判定阈值。\n');
console.log('测试使用 Babylon.js 8.30.0 和 Three.js 0.180.0，依赖放在项目之外。大型两档使用同一组可精确表示的网格参数。它们只能说明这种无光照实例负载，还不能证明复杂光照、粒子、交互、跨尺度场景及其他设备的整体表现。\n');
console.log('```sh\nDENSE=1 node tests/engine-series.mjs ../speed-ref/node_modules\nDENSE=2 node tests/engine-series.mjs ../speed-ref/node_modules\nDENSE=4 node tests/engine-series.mjs ../speed-ref/node_modules\nWL_PACK_STATIC=0 DENSE=2 node tests/compare-engines.mjs ../speed-ref/node_modules\nDENSE=4 PROFILE=1 node tests/compare-engines.mjs ../speed-ref/node_modules\n```\n');
console.log('第四条是重现旧边缘差异的负例，按严格门槛会返回非零。六轮命令加 `MIN_SPEEDUP=1.5` 可要求单帧与连续绘制在三个分位上分别达标。所有数据保存在源码包的 `evidence/packed-*.json` 和 `evidence/packing-edge.json`，早期分析见 [历史对照](DIRECT.zh-CN.md)。');
