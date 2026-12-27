# 用 WorldLang 控制模拟边界

## 只取需要的数据

```wl
input address:i32=0
state slot:i32=0
state requested:bool=false
output picked:i32=-1
storage ids:[i32;1024]
compute update(i,t) tick -> ids {return i+t}
on key "Space" down {requested=true}
on key "Space" up {requested=false}
on tick(dt){slot=min(1023,max(0,address))}
readback tick -> picked = ids[slot] when requested
on view(a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}}
```

`readback` 在同一阶段所有计算完成后执行。启动顺序是 CPU 初始化、GPU 启动计算、启动回读、首个视图。每个固定步先运行输入和 CPU 模拟，再上传发生变化的镜像区段、执行 GPU 计算并回读。结果对本步随后的视图和下一个模拟步可见。没有启用的回读时，模拟不会为了这个功能等待 GPU。频繁回读会造成同步成本，优先把中间结果留在 GPU。

- 源是存储数组，单个目标必须和数组元素同型。定长数组目标决定拷贝长度。输出端口也可作为单个目标。每阶段每个目标只能写一次。
- 下标可用非负字面量或 i32 状态。固定范围编译时检查，动态越界在任何写入之前报告错误。角标与可选的 bool 条件在本批回写前统一取值。省略 `when` 表示每次执行。未命中时保留原值。
- 仅允许 start 和 tick，禁止从 frame 或 manual 任务写入的缓冲区读回。E0263 会定位类型、阶段和范围错误。没有精度转换。GPU 浮点计算仍受设备实现影响。
- `storage table:[vec4;N] from points` 支持同型输入、状态或常量数组。不可变数组只上传一次，快照用空槽和版本标识保留兼容性。动态镜像提交首末变化字之间的连续区间。示例见 [01.04](../acceptance/01/01.04.wl) 和 [采样](SAMPLING.md)。

## 显式保存与回放

```wl
state capture:bool=false
state rewind:bool=false
state hasSave:bool=false
checkpoint when capture restore when rewind
on key "KeyS" down {capture=true;hasSave=true}
on key "KeyR" down {if hasSave {rewind=true}}
```

每个主模块可声明一个内存检查点。两个不同的本地 bool 状态是请求标志。保存会消费标志并在本步回读完毕后覆盖旧检查点。恢复请求在 CPU 处理输入和模拟后、提交本步 GPU 计算前执行，恢复保存时的模拟时钟、状态、输入队列、计算缓冲、粒子、拖尾、选中对象、记录及预算控制器。当前步的 CPU 变化随恢复一起撤回。未保存即恢复、同时保存和恢复都会停止并报告错误。暂停键由 `universe.pauseKey` 配置。暂停时仍可显示与接收按键，恢复模拟后才处理检查点。

示例见 [01.08](../acceptance/01/01.08.wl) 和 [10.04](../acceptance/10/10.04.wl)。检查点在本机内存中，会把动态 GPU 状态复制到 CPU，成本与数据量有关。同尺寸下保存时间抗锯齿的上一帧和运动所需的相机、刚体变换，尺寸改变则重建，见 [历史回放](TEMPORAL-REPLAY.md)。操作系统输入、外部视频、设备缓存、物理分区和驱动状态均不在快照中。并行原子操作和多设备浮点差异仍可能影响将来的轨迹。

## 观察帧成本

`observe perf` 在主模块绑定一个只读的 `FrameStats`。它反映上次实时帧报告，首次报告前保留默认值。精确字段与单位见 [核心库](../lib/core.wl) 及 [10.01](../acceptance/10/10.01.wl)。手动单步不生成真实播放间隔。性能数据依赖外部环境，让它参与分支会影响重放。

`cpu_ms` 记录 CPU 处理与提交经过的时间，另列 `wait_ms` 表示等待回读或检查点的时间。`render_gpu_ms` 是最近一次渲染通道的有效计时，独立计算由 `tick_gpu_ms` 和 `frame_gpu_ms` 分开报告，见 [计时方法和边界](TELEMETRY.md)。`gpu_known_mib` 只统计已知的几何、目标、电影、云和存储资源。堆和 GPU 时间不可用时返回 -1。没有实时显存总量或逐进程驱动内存的保证。

## 命令行步进与校验

```sh
node wl.mjs exec acceptance/01/01.04.wl --ticks 3
node wl.mjs exec acceptance/01/01.08.wl --ticks 2
node wl.mjs exec acceptance/01/01.07.wl --ticks 3 --gpu
```

`exec` 默认推进 600 个固定模拟步。`--ticks` 只接受一个非负十进制安全整数。传入 0 会完成初始化及启动回读。程序声明了 `readback` 或 `checkpoint` 时，命令自动用本机 Chrome 打开临时离线页面，以手动时钟分批等待 `wl.step(n)`。第一条命令的 `01.04.pair` 应为 `3, 9`。读回或检查点失败时命令会报告错误并以非零状态退出，不会改用纯 CPU 结果。

其余程序默认在 Node 中直接运行 Wasm，即使声明了独立计算内核也只执行 CPU 模拟。加上 `--gpu` 可显式走离线页面。页面先生成初始视图，随后按指定步数推进模拟，不会每步绘制或生成实时帧率数据。纯矢量页面可不创建设备。使用 WebGPU 的程序需本机 Chrome 能取得适配器，可用环境变量 `CHROME` 指定浏览器可执行文件。

输出保留 `print`、各状态预览及末尾的 `state hash`。长数组只显示前八个 32 位字及总字数。哈希仍覆盖整个 Wasm 模拟状态区，包括已回读的数据。只留在 GPU 的内容不计入哈希。发生检查点恢复时，末尾的步数表示请求推进的次数，内部模拟时钟可以回退。

`web --gpu-check` 等待第一步回读及检查点操作结束后才绘制验证画面。若该步读回的索引导致视图越界，预检会失败并保留原有输出文件。
