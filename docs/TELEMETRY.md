# 在 WorldLang 中观察 GPU 计算时间

`observe` 绑定只读的 `FrameStats`。支持时间戳查询的设备可分别报告固定模拟步与视图阶段的 GPU 计算耗时。作者只需在源程序声明观察变量并读取字段。下面的程序可直接编译，两个输出值的单位都是毫秒。

```wl
observe perf
output duration:vec2=vec2(-1.0)
storage numbers:[i32;32768]
storage displayValues:[i32;32768]
compute seed(i) start -> numbers{return i}
compute advance(i) tick -> numbers{return numbers[i]+1}
compute double(i) frame -> displayValues{return numbers[i]*2}
on tick(_dt){
  duration=vec2(perf.tick_gpu_ms,perf.frame_gpu_ms)
}
on view(_alpha){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}
  text(vec2(20.0,30.0),18.0,vec4(1.0),LEFT,"tick {duration.x:.3} ms   frame {duration.y:.3} ms")
}
```

[10.01](../acceptance/10/10.01.wl) 通过输出端口提供模拟、绘制和内存信息。该程序只声明了 `tick` 计算，因此它的 `computeTimes.y` 始终为 −1。使用 `node wl.mjs run acceptance/10/10.01.wl` 后打开本机页面，等待连续播放产生帧报告。手动步进不会模拟真实播放间隔，也不会刷新帧报告。

## 如何读取

| 字段 | 测量区间 |
|---|---|
| `tick_gpu_ms` | 最近一次取得样本的 `compute … tick` 计算通道，从第一项任务开始到最后一项任务结束 |
| `frame_gpu_ms` | 最近一次取得样本的 `compute … frame` 计算通道，独立于模拟步 |
| `render_gpu_ms` | 绘制器单独收集的 GPU 渲染样本 |
| `compute_cpu_ms` | CPU 编码与提交计算工作的耗时 |
| `wait_ms` | 播放循环等待显式回读或检查点的时间 |

两个新字段均为 **−1 表示暂无样本，0 表示设备记录的时间差为零**。短任务可能小于时间戳分辨率。设备不支持 `timestamp-query`、程序没有对应阶段的任务或首个样本尚未返回时，均无可用数值。设备支持时，时间戳按整数纳秒相减再换算为毫秒。时间戳倒退的样本丢弃。

程序在模拟步读取上一次实时帧报告。报告采用各阶段最近一次成功返回的值。两个值可能来自不同时间，一帧内的多个模拟步也未求和。请勿将这些值直接相加推算整帧耗时。测量区间不含启动任务、手动任务、粒子系统自身的模拟、队列等待、上传或回读。不同设备及播放负载会影响结果。依赖实测耗时的程序分支也可能影响复演。

## 异步采样的开销和边界

只有程序声明了 `observe`、存在对应阶段任务且设备支持时间戳查询时，独立计算才分配计时资源。两个阶段共享一个查询对和 16 字节的解析缓冲。每个启用阶段另有两个 16 字节的异步回读槽。已有命令缓冲在同一次提交内完成时间戳解析及拷贝。槽位全部占用时继续提交计算，跳过本次采样。模拟和显示均不等待计时结果。

计算步序和步长共用一个 16 字节的常量缓冲。程序的全部内核只接收索引或只用内置排序参数时，编译器让运行时省去这块缓冲。其余程序按阶段的实际签名决定是否上传。该缓冲若存在就计入 `gpu_known_mib`，与 `storage_mib` 分列。此前统计遗漏了它。旧版使用步序的程序升级后观察值可能因此增加 16 字节。

计时缓冲共 48 或 80 字节，单列在已知 GPU 资源估算内。它们不计入 `storage_mib` 或业务数据回读字节数。设备驱动、对齐和查询集内部开销未纳入。异步采样仍会增加少量指令、传输和回调。未声明观察变量时，独立计算不会插入这些操作。渲染器自身有独立的计时策略。

快照恢复会清空计算计时器的已接受值，并使旧的在途回调失效。下一次有效报告才会覆盖恢复时的历史观察字段。设备销毁释放计时缓冲和查询集。重建后的计算计时器从 −1 开始。

## 检查

```sh
node --test tests/telemetry-wl.test.mjs
node --test --test-concurrency=1 tests/telemetry-wl.browser.test.mjs tests/exchange.browser.test.mjs
```

Node 测试使用可控的命令队列核对序号、纳秒换算、零值、延迟、取消和资源回收，不能据此判断真实硬件速度。浏览器测试在实际 WebGPU 上比较启用及关闭采样后的计算结果，检查同步步进行为、恢复后的数值和发布版 WorldLang 输出。设备不提供时间戳时单独检查缺失标记。

一次支持时间戳的 Chrome 实测中，关闭观察时两个值均为 −1。开启观察后双阶段发布程序读到约 `(0.328, 0)` 毫秒，单阶段的 10.01 读到约 `(0.066, −1)` 毫秒。这里记录的是功能验收样本，不能用作稳定的速度对比。
