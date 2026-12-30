# WorldLang 渲染器诊断

在新引擎生成的本地页面地址后加 `?diagnostics=1`。已带查询参数时追加 `&diagnostics=1`。应用开发者可在页面脚本或浏览器控制台按需读取以下 JSON。

```js
JSON.stringify(window.wl.diagnostics(), null, 2)
```

诊断从启动时开始，失败后也可读。无开关的发布页面保持原有公开端口。引擎不主动发送报告，不修改浏览器原型，不替换设备对象，不强制逐帧完成通知或读回像素。采样、打开检查器、序列化和附加日志会产生开销。正式性能测量应关掉诊断另测。

## 字段与单位

| 字段 | 解释 |
|---|---|
| schema | 首版为 1 |
| browser、hardware | 浏览器提供的 UA、平台、逻辑核心数、粗略内存档位和适配器描述。浏览器可能隐藏实际系统版本和显卡型号 |
| document、resources | Navigation 与 Resource Timing 的主体字节、解码后字节、转移字节和获取时长。内联场景的获取包含 HTML，文件页、缓存和隐私限制可能使字节为零。资源项覆盖当前页面里能观测到的 fetch，未采集 URL |
| wasmBytes、hostStart | 解包后的程序字节和本次宿主启动相对当前页面时间原点的毫秒数 |
| timingsMs | assetWait 是宿主开始等待到取得程序的时间。提前预取和解压的工作可能已完成一部分。wasmCompile、wasmInstantiateAndInit、boot 分别覆盖编译、实例化与初始化、完整启动与布局。rendererAndMaps 覆盖设备等待、渲染器与首批贴图并行准备。区间可以重叠 |
| timingsMs.firstDraw、firstSubmit、firstComplete、ready | 相对页面时间原点的首帧 JS 调用开始、返回、队列完成通知和发布 ready 的时刻。向量页没有 GPU 提交。ready 仅表示宿主允许继续运行，实际输入至结果可见需另测，未测物理按键到屏幕发光 |
| startup | 发布 ready 时冻结。mode 为 gpu、vector 或 skipped，generation 对应 devices 中的 id。fromHostMs 是进入宿主至 ready 的时长。asyncToDrawMs 是最后异步返回到绘制开始的间隔，drawMs 是首帧 JS 时长，queueWaitMs 是 GPU 帧 JS 返回至队列完成通知的时长，completeToReadyMs 是完成后至 ready 的间隔。没有有效区间时返回 null |
| startup.async、startup.sync | 当代启动期间的异步和同步管线请求各自统计。first、last 是最早和最晚发起时刻，firstReturn、settled 是最早和最晚结束时刻，均与页面时钟同源。issueMs、returnSpreadMs 分别描述发起、返回时刻的跨度。elapsedMs 覆盖第一次发起到全部结束，tailMs 从最后一次发起到全部结束。无请求为 null |
| devices | 最近四代设备。capabilities 分开记录所需能力、适配器能力、实际授予能力、启动或恢复来源 |
| devices[].modules | 每次实际创建的 id、同源首个 id、源码 UTF-16 长度、同步创建耗时。已有 getCompilationInfo 调用附带请求到完成的 infoMs 和原始消息、类型、行列、偏移与长度。相同描述符的轮换件不额外发起查询 |
| devices[].pipelines、counts | 每条请求的入口、所用模块、候选材质 id、名称和角色、同步或异步、开始时刻和返回耗时。分组计数中的 totalMs 可重复覆盖同段墙钟。单代模块和管线各记录前 4096 条，超出记入 dropped，计数继续 |
| devices[].caches | 引擎已有阴影管线及纹理缩小管线缓存的查找次数、命中次数和比例。无查找不生成记录。驱动内部命中率和 Metal 编译器独占时间不可见 |
| programs | 当前设备的模块复用策略、上限、轮换次数、实际创建、在途峰值、失败和关闭状态 |
| textures、details | 每图的内联解码或读取、CPU 发出上传的字节与耗时，以及细节页请求、就绪、在途和失败计数。解码含异步等待，上传时间不含 GPU 完成。绘制生成、压缩和纹理缩小的 GPU 时间未独立拆分 |
| memory | Wasm 线性内存、几何后备、已知几何设备容量、目标与贴图的逻辑字节。世界程序复用已有细分账本。JS 堆快照仅在可用时单列。未涵盖驱动内存、暂存、全部宿主对象和系统峰值 |
| flow | 最近 2048 个正的自动帧间隔与 CPU 回调样本、最近最多 2000 个有效 GPU 样本。均值、最近秩 P50、P95、P99 为毫秒。fps 取帧间隔均值倒数，包含无需重绘的回调。手动步进没有自动帧率，空分布为 null |
| losses、failures、uncaptured | 设备丢失原始原因与消息、同步和异步失败、GPU 未捕获错误。最近 32 条丢失、失败及每代时钟异常保留原始信息。对外共享前应检查第三方驱动报错是否含私有数据 |

## 使用边界

- 发布包已去除的材质名保持 null，仍能用入口和索引定位。共享顶点或阴影入口可能属于多个材质，应联合片元入口和失败阶段判断。不要把入口名猜成作品内名称。
- `getCompilationInfo`、原生管线构造和设备队列可能并行，返回时长不宜相加。图形准备时长和 GPU 帧时长属于不同阶段。
- 启动记录中的 complete 表示已记录全部请求。达到管线记录上限时只保留请求数和 complete=false。尚有 pending 时 settled 及依赖它的区间返回 null。失败计入 failed。设备恢复后原记录仍保留首次就绪时的设备编号。重新加载页面才会新建统计。
- 浏览器可能集中交付大量异步结果。很小的 returnSpreadMs 只能说明 JS 观察到的返回时刻接近。queueWaitMs 也包含此前入队的资源工作、驱动的首次使用成本、绘制及回调调度。各字段都不能直接当作 Metal 的独占用时。
- [WebGPU 时间戳规范](https://www.w3.org/TR/webgpu/#timestamp)要求应用处理异常查询值。读取无符号 64 位纳秒对。倒退或超过页面已存在时长的跨度不写入观察值、画质反馈及百分位数，开启诊断时可见 rejectedTimestamps 和 discontinuities，原始端点按十进制字符串记录。没有固定的慢帧剔除阈值。
- 典型故障核对顺序为浏览器能力、失败原文、WGSL 校验、管线角色与资源绑定、设备丢失与恢复。保留真实失败。不得降低原有精度、分辨率或工作量来让诊断变绿。

## 多场景资源、输入与移动端

公开接口沿用 `?diagnostics=1` 与 `wl.diagnostics()`。不开启时没有新查询、队列围栏、纹理读取或调度。不使用关联程序的发布页会剔除多场景观察作用域的 JS。异常、移动端状态及输入里程碑随宿主打包，关闭诊断仍增加部分源码和低频空值判断。没有按性能测试证明这些成本为零。

1. 将资源池、错误和切换状态接入已有接口。保留程序计数原字段，在 `memory.scenePool` 仅保留一份设备池账，`memory.wasm` 表示可见程序，`stagingWasm` 在后台程序未完成初始化时为 null、无候选时为 0。只有两部分都已知才给出 `linkedWasm`。这不含已退役对象、宿主堆和离线页。设备池字节和可见程序计数存在重叠，切勿相加。预算属于软件限制，硬件可用显存保持 null。错误带阶段、原文、已有行列或目标程序编号，最多再追两层原因。循环引用会被标记，共享前要检查原始报错中的隐私信息。
2. 让同一物理设备共享模块轮换、失败计数与关闭状态。每个渲染器的闭包固定 `generation`、`scene`、`visit`。模块号仅在设备代内有意义，材质号和贴图号归属于对应程序。后台渲染与前台更新、迟到失败和同场重建使用各自记录。无法证明归属的设备级请求保留空场景。保留最近 4 个设备代、每代最近 64 次进入的缓存明细。单代模块和管线各保留 4096 条，超额继续累积计数。单页纹理记录最多 4096 个进入与局部编号组合，超额观察次数见 `scenes.droppedTextures`。池的 `hits` 可能包含尚未完成的共享工作，不能直接推导 Metal 编译缓存命中率。
3. 单列 `viewport`、浏览器提供的 `mobile`、`maxTouchPoints` 及最近 32 次页面生命周期通知。没有标识时返回 null。只使用浏览器明确提供的数据，不按平台名或触点数分类。见下表。
4. 将关联程序的不可变图像和逐级缩小管线归到创建者。固定创建时的诊断对象。命中时记录 `reuse.bytes`，单位为含所有层级的逻辑存储字节。没有独立测量的 `reuse.ms` 保持 null。命中不计入解码、上传或驱动缓存命中。

## interaction 字段与时间边界

时刻为宿主的 monotonic clock 毫秒值。启动里程碑只冻结一次。

|字段|可核实的含义|
|---|---|
|`readyAt`|宿主首次发布 ready 的时刻|
|`startupSubmitReturnedAt`、`startupQueueDoneAt`|仅 GPU 启动且确实提交时记录首帧宿主绘制函数返回、已有队列完成通知到达。向量页和跳过绘制均返回 null|
|`firstBatch`|第一次无错误地交付到 Wasm 的输入批次，可包含测试脚本或悬停事件|
|`firstAccepted.at`|首个通过宿主路由并入队的可信按键按下、指针按下或独立触点按下。滚轮、悬停、合成事件、暂停快捷键和重复处理前被拦截的事件均排除|
|`firstAccepted.deliveryStartedAt`、`deliveredAt`|原事件仍在队列且整批调用均成功时的交付边界。不存储按键值、坐标、原始 DOM 事件。交付前丢弃、主动回滚或陷阱时保留 null|
|`afterBatchSubmitReturnedAt`|首次可信事件交付后，相同 Wasm 内存、同一代设备的宿主绘制第一次返回已提交的时间。只说明时间先后，无法证明输入引起了像素变化|
|`afterBatchQueueDoneAt`、`firstPresentedAt`、`ttiMs`|没有无扰动的现成完成或呈现观测，统一为 null|

关联程序和模拟输入的定向复核命令如下。记录设备与可信标记采用隔离 VM 夹具。

```sh
node --test --test-concurrency=1 tests/runtime-diagnostics-linked.test.mjs tests/scene-routing.test.mjs
```
