# 动态实例容量推导

`on view` 期间直接绘制的实例、通过 `mount` 在部件中创建的实例共用动态表。编译器从调用点推导每次视图更新所需的实例数。原有默认容量是 4096 个实例。推导上界更大时，编译器只扩大实际需要的容量，无需给作品添加设置。

```wl
use kit from "std/stock"

part Pair(){
  mount kit.Neon(vec3(-0.2,0.0,0.0),vec3(0.04),vec3(1.0))
  mount kit.Neon(vec3(0.2,0.0,0.0),vec3(0.04),vec3(1.0))
}
on view(t){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
  for i in 0..2100 {
    let p=vec3(f32(i%60)*0.04-1.2,f32(i/60)*0.04-0.7,0.0)
    mount Pair() at transform(p,NO_ROTATION,vec3(0.2))
  }
}
```

这个例子需要 4200 个槽。多个实例可由同一个 GPU 批次绘出。`program.draws` 仍是绘制批次目标，三角形预算和采样设置不变。`world` 的静态实例独立烘焙，最终为静态区域和动态实例一同检查存储空间。

## 可推导范围

- [分析器](../src/dynamic-capacity.mjs)在类型检查后沿反向调用图定位可能发出实例的函数，再从视图入口逐个调用点计数。一个部件在同一帧被多次挂载会多次计数。普通函数参数、嵌套调用、求值时附带绘制的表达式也参与计算。
- 支持整数半开区间、不可变的整数或布尔局部变量和参数、整数常量算术、`len` 的静态数组长度及 `len(imprint)`。顺序语句相加，已知次数的循环相乘，未知分支取两侧最大值。提前退出或相互关联的条件有时会令估计偏大。
- 上界依赖运行时输入、递归绘制、无法确定次数的 `while`，或同一函数需要展开超过 256 组常量参数时，保留原容量和运行时越界检测。可在 `wl inspect` 的 `dynamicCapacity` 读取 `upper: null` 与 `reason`。这个兼容分支无法保证超过 4096 个实例的输入能运行。
- 扩容时按单个实例 64 字节、GPU 存储绑定 128 MiB 的可移植上限检查。超过时在分配前发出 E0256。显式 `universe.budgetMB` 仍生效。扩容预检包含完整实例、可见性、形态插值和已有计算存储计划，超预算发出 E0260。预检只覆盖这些显式数组，不代表驱动或整个作品的总内存。`wl check` 先按零个静态区域、单视图检查最低需求，编译时再按真实烘焙结果与管线复核。
- 上界良好且不超过默认容量时，保留原有编译布局与输出。只在扩大容量或无法证明上界时向构建报告添加 `dynamicCapacity`。在 [compile.mjs](../src/compile.mjs) 的最终检查之前生成常量覆盖，优化、保守回退和验证器使用同一容量。

## 实测与复核

[光路实例](../examples/optical-route/main.wl)在 24 段圆弧版本需要 4608 个印迹粒子与 172 个其他几何实例，视图上界 4780。向 Wasm 注入有效印迹边界、点和状态后实际 `n_dyn` 为 4780。关闭印迹后为零。此测试覆盖实例装配，文字采样和呈现仍需使用真实浏览器验证。

```sh
node wl.mjs inspect examples/optical-route/main.wl
node --test tests/dynamic-capacity.test.mjs
```

针对既有作品，使用 `compile(entry,{portable:true,verify:validate})` 和 `webPage` 分别检查本轮改动前后的原始字节。三者保留 4096 容量，验证器通过，SHA-256 摘要一致。

| 作品目录 | Wasm | 独立 HTML |
|---|---|---|
| equation-orbit | `61e93f9ec67e9f78729da0433aeb8c463852170126267e54c91e27f52f5e1757` | `c28c18e36771de2d8a3b156cc1d18741bc4e7d762f3cea8c202957af43f04056` |
| heat-paths | `0cc75c8ad49ff2852403ec541d2fa9d51d276a4fdd17a8cfc54f645147297dbd` | `49f882bb68f8eeb071b4a98f61475d8cef95f699f54d6222f24b4131cb878e0f` |
| photon-type | `81044439d31e12601a9043faced07a832120b9c3b111ac6c1bd93d2cb07638fc` | `eab8f6b784f77de955dc2ea4e8568c224f8e5cdbabccaf4d0bb74b964124411b` |
