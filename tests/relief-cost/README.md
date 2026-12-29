# 频谱浮雕的整帧开销与实机舍入

**三端共用光照和视距合成时，本机 WorldLang 的 4K 吞吐比 Three.js 高 2.5%，1080p 低 0.4%。** 两档均超过 Babylon.js。4K 的 P95 和 1080p 两项尾部延迟仍落后 Three.js。

编译器根据不透明材质、后续效果和预算自动选择路径，作者无需改动 `.wl`。测试沿用 [六通道版本](../relief-pass/README.md) 的显式四样本视距合成和 [共用光照诊断](../relief-schedule/README.md)。原生材质对照仍有独立差异，**本组不能验收各引擎原生最佳方案，也未达到 1.5 倍综合目标**。

## 2026-12-28 独立复测

Apple M4（10 核）、16 GiB、Darwin 25.2.0、Node 22.22.2、Headless Chrome 159、WebGPU Metal 3、Babylon.js 8.30.0、Three.js r180。三轮交替，60 次独立浏览器访问。每端每档 288 个单帧等待，48 个八帧组，首个动态帧计入单帧统计。固定相机，每次绘制 72 个动态实例、147456 个主场景三角形、4× MSAA、rg11b10ufloat 线性 HDR 和 rg16float 视距，保留实际位移、光照、接触遮蔽、双边滤波、动态控制、非线性求解和显示映射。两档分别逐帧复核 112 次输入，线性 HDR、显示、11 项状态和历史归档完全一致。修正版新检查 672 帧。表中耗时为毫秒，首帧是每次访问的第一次动态输入到队列完成。启动指从创建页面到预备绘制完成，含本机模块加载，排除浏览器进程创建和离线构建。

|分辨率|实现|吞吐 帧/秒|中位|P95|P99|CPU 提交中位|启动中位|首帧中位|逻辑资源 MiB|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
|1080p|原 20 道|153.83|8.998|19.640|24.170|0.170|451.183|12.090|447.63|
|1080p|6 道|257.89|6.577|12.990|20.940|0.145|441.027|6.942|186.59|
|1080p|5 道修正版|426.34|3.530|10.050|15.605|0.115|440.528|4.595|170.77|
|1080p|Babylon.js|397.10|4.218|10.505|14.510|0.323|522.698|6.155|130.55|
|1080p|Three.js|427.94|3.192|9.930|15.035|0.218|384.886|4.407|122.64|
|4K|原 20 道|76.01|13.950|27.420|33.785|0.280|472.300|13.988|1639.39|
|4K|6 道|122.12|8.095|14.635|15.670|0.185|490.996|10.065|595.25|
|4K|5 道修正版|168.95|7.213|14.915|17.450|0.145|433.806|6.928|531.97|
|4K|Babylon.js|166.16|7.370|15.180|17.865|0.433|572.885|9.340|522.10|
|4K|Three.js|164.81|7.398|14.585|18.380|0.280|424.937|7.722|490.47|

WorldLang 修正版与 Three.js 比，1080p 吞吐为 0.996 倍，三轮分别为 0.945、1.009、1.034。4K 为 1.025 倍，三轮分别为 1.048、1.039、1.002。与 Babylon.js 比，两档分别为 1.074 和 1.017 倍。与同组原 20 道比，两档内部吞吐为 2.771 和 2.223 倍。CPU 总负荷 54% 至 83%，第三轮 4K 五端共同变慢，未剔除。4K 的中位和 P99 优于两端，P95 落后 Three.js。1080p 尾部仍有差距。不能由此声称稳定领先。

逻辑资源统计包括瞬态附件，排除隐式资源、管线与画布。所有原始样本、状态、逻辑资源、启动延迟和背景负载见 `evidence/relief-cost/repeat-*.json`。屏幕刷新和交互到光子的延迟不在本组测量范围内。

## 原生材质差异

此前原生方案的 112 帧累计不同像素见[逐帧差分](../relief-cold/README.md)。表中先列线性 HDR，再列显示。所有 11 项状态均一致。原生路径未通过画质要求，未将其纳入本次速度对比。

|对照方式|1080p Babylon.js|1080p Three.js|4K Babylon.js|4K Three.js|
|---|---:|---:|---:|---:|
|原生存档|133298 / 133607|69605 / 67670|11548 / 5574|11548 / 5574|
|共用光照|0 / 2|0 / 1|0 / 0|0 / 0|
|共用光照并显式合成视距|0 / 0|0 / 0|0 / 0|0 / 0|

## 第一轮归因与修复

同一窗口 72 次访问分解两项改动。六道版本保留设备原定的 GPU 遥测间隔 1。合并通道时在显示着色器复用主场景 HDR 与真实视距，仅在有消费者时写入半精度中间图。关闭中间图时也不再持久保存只供该几何通道使用的多样本硬件深度。条件遥测仅适用于固定预算且没有语言层 `observe` 的世界，沿用已有 64 帧周期。显式目标、动态预算、语言观测和手动逐帧分析保留原计时能力。几何、光学、精度和渲染采样全部不变。

|画幅|六道|仅合并|仅条件遥测|两项合并首稿|Babylon.js|Three.js|
|---|---:|---:|---:|---:|---:|---:|
|1080p|339.60|377.17|496.33|553.90|568.94|508.02|
|4K|156.45|164.99|169.45|192.64|191.43|191.15|

本组原始证据为 `joint-*.json` 及 `summary.json`。每个候选初测的 672 帧均与历史画面及状态一致。默认 GPU 计时读回每次访问 80 次，条件遥测 1 次。原始负载下可见，吞吐差距不仅来自中间附件，也来自频繁异步读取。

新增的极亮边界例发现了首稿遗漏。把 62000 写入本机 RGBA16F 颜色附件实得 61984，WGSL 的 `quantizeToF16`、`pack2x16float`、清屏和 CPU 最近偶数舍入都得到 62016。完整反例见 `limit.json`。一次修复后，设备初始化额外写入一个 8 字节像素，用实际附件转换结果限制上界。在无辉光的折叠路径复用空闲绑定，不回读 CPU。低于上界的打包值可精确转成 binary16，且打包格式在上界两侧的相邻值间不存在中间码。修正版为 `certified`，单独重新采集上表第一节的全部证据。

两个独立切换程序覆盖宿主与纯 WL 两类灯光、超亮背景、移动遮挡物、辉光开关、时间抗锯齿、快门、历史恢复及改变尺寸。19 和 18 帧的内部辐射、视距、遮蔽、显示、状态、历史全部与完整路径对齐，见 `transitions.ndjson`。首次开启时间效果前按需还原最近一次 HDR 和视距。存在透射、反射、额外灯光、时间效果、镜头效果、镜头景深多点采样或不适用格式时，恢复相应完整通道。

## GPU 时间戳

独立探针给每个通道写两个时间戳，按需请求 `timestamp-query`。诊断时暂停与之冲突的内部遥测，收集全部 112 帧后一次读回。该路径不参与正式计时。4K 六道样本三端每个相邻通道的时间区间都有交叠。下表列出从首道开始到末道完成的中位数，以及各道完成时间相对上一道完成时刻的中位增量。单位均为微秒，首道相对其开始时刻计算。不能把重叠区间长度相加，也不能把这些增量当成独占执行耗时。原始时间戳步长为 65.536 微秒。

|4K 组别|对象|整段|主场景|视距|额外传递|遮蔽|滤波|显示|
|---|---|---:|---:|---:|---:|---:|---:|---:|
|第一组|六道|8585|2556|721|721|1704|655|1769|
|第一组|Babylon.js|7176|2556|655|—|1442|590|1573|
|第一组|Three.js|7537|2621|754|—|1573|852|1376|
|复测组|修正版|5833|2490|655|—|1311|262|918|
|复测组|Babylon.js|5931|2490|655|—|1245|328|1180|
|复测组|Three.js|6193|2392|721|—|1442|393|918|

WorldLang 和 Babylon.js 各一次队列提交，Three.js 四次。1080p 两组的整段中位数按同一顺序分别为 2097 / 1868 / 1933 与 1638 / 1769 / 1769 微秒。组间负载不同，不能直接相减估算收益。

## 复核

旧页面使用 `evidence/relief-cost/90cd57d` 的六个发布前源文件，包含 `src/web.mjs`、`runtime/host.js`、`runtime/render.js`、`runtime/cinema.js`、`runtime/post.wgsl` 和 `runtime/world.js`。最后一份固定了当时的快照恢复代码，避免新版本的端口布局检查改写历史页面。还原到临时副本前后核对 SHA-256，结束后自动清理。离线运行需要 Node 22、Git 可执行文件和相应的依赖包，无需仓库元数据。

`current.mjs` 核对生产编译输出与独立复测候选的页面、Wasm 和帧记录。`history.mjs` 复核旧《频谱浮雕》、`sprint-orbit-base` 和 `orbit-edit/first`。`package-check.mjs` 在无 `.git` 的临时打包目录重复下列离线复核。`api.patch` 在临时测试副本导出同一计时函数，`gate.patch` 要求符合候选声明的精确通道序列和遥测间隔。新旧计时函数、输入及访问方法的摘要逐一比对，原有审计未放宽。

```sh
export WL_PEER_MODULES=../speed-ref/node_modules
node tests/relief-cost/current.mjs
node tests/relief-cost/browser.mjs audit
node tests/relief-cost/history.mjs
node tests/relief-cost/run.mjs stages base
node tests/relief-cost/run.mjs stages certified
node tests/relief-cost/joint.mjs audit
node tests/relief-cost/joint.mjs audit repeat
node --test tests/relief-pass/candidates.test.mjs
node tests/relief-cost/package-check.mjs
```

离线复核不启动浏览器。补丁按统一差异格式在临时副本中还原空白上下文行标记，用记录时的字节核验两份切换程序及其补丁。该步骤只核验编译产物和记录结构，实际画面与历史状态差分请运行 `node tests/relief-cost/run.mjs transition`。

要单独验证生产包的 GPU 计时行为，运行 `node tests/relief-cost/browser.mjs`。检查四种固定或动态预算、声明或未声明 `observe perf` 的组合，还覆盖显式目标读回、强制逐帧分析和发布包中的 WL 自定义指标。开发服务器模块依赖与旧版外部基线另以 `node --test tests/residency.test.mjs tests/orbit-peer.test.mjs` 验证。

开发服务器曾遗漏 `cinema.js` 导入的 `ray-cloud.js`，使浏览器预览停止加载。补全这一条映射后，`node --test tests/film.browser.test.mjs` 通过。位移用例保留没有太阳的三层空阴影，增加太阳照明下三层各有投影物的情况，逐一核对真实投影数量、遮蔽通道和重启前后的逐像素结果。

需要追加只读的历史验证时，可以指定所需的相对路径。

```js
import {withBaseline} from './tests/relief-cost/archive.mjs';
await withBaseline(({node}) => node('tests/mesh-relief/audit.mjs'), ['evidence/mesh-relief']);
```

需要重新实测时，使用空目录，先通过逐帧检查，计时期间保持同机其他实验暂停。

```sh
export WL_PEER_MODULES=../speed-ref/node_modules
out=$(mktemp -d ../cost.XXXXXX)
node tests/relief-cost/limit.mjs
node tests/relief-cost/run.mjs transition
for version in fused telemetry both certified
do
  node tests/relief-cost/run.mjs quality "$version" "$out" || exit 1
done
node tests/relief-cost/run.mjs probe base "$out"
node tests/relief-cost/run.mjs probe certified "$out"
node tests/relief-cost/joint.mjs record factorial "$out"
node tests/relief-cost/joint.mjs record repeat "$out"
```
