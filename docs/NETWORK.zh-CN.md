# 从对象关系生成稳态方程

同一份编译器可以接受不同数量的物体、不同的连接方式和不同的所求量。在给定边界和物理假设下，`network` 把局部关系组装成一组联立方程。作者需要知道每一条连接服从什么定律，无需列出节点平衡式、矩阵或消元步骤。

本页说明线性连接。局部凸势、自动求两阶导、非线性响应与参数约束见[从局部定律生成方程](NONLINEAR.zh-CN.md)。两类连接可以在同一份网络中使用。

## 最小可运行程序

```wl
use p from "std/transport"
struct Layer { index:f32, depth:f32 }

network ray(glass:Layer,water:Layer,end:f32) {
  fixed source=0.0
  fixed screen=end
  node joint
  link front(source,joint)=p.paraxial(glass.index,glass.depth)
  link rear(joint,screen)=p.paraxial(water.index,water.depth)
  solve joint,front
}

output hit:f32=0.0
output code:i32=0
on tick(_dt){
  let g=Layer{index:1.5,depth:2.0}
  let w=Layer{index:1.33,depth:1.0}
  let r=ray(g,w,0.015625)
  code=r.status
  if code==0 {hit=r.joint}
}
```

把上面程序存为 `ray.wl`，执行 `node wl.mjs exec ray.wl --ticks 1`，交点约为 0.009990986。纯计算入口可以在 `on start` 或 `on tick` 直接或经函数调用写入主模块 `output`。无须相机。没有可观察结果、视图或演示的入口仍报 E0239。

这里假设折射率为常数、界面互相平行、投影只沿一个横向坐标变化且倾角很小。每段近轴光程中随横坐标变化的项为 n(x₁−x₂)²/(2d)，导数给出局部权重 n/d。对每个自由界面要求光程驻定，就得到相邻两条边的带符号量相等。`front` 以起点减终点为正，等于沿传播方向定义的近轴横向动量的相反数，没有能量或光通量的含义。

## 声明和生成规则

| 声明 | 作者提供 | 编译器建立的约束 |
|---|---|---|
| `fixed a=v` | 已知势或位置 | uₐ = v。边界可以吸收或提供反力及通量 |
| `node b,c` | 需要守恒的对象 | 把各节点的势列为未知量，依次生成平衡式 |
| `inject b=q` | 正值流入，负值抽出 | 同一节点的多项外部输入相加 |
| `link k(a,b)=g` | 正导纳、刚度或其他线性权重 | qₖ = g(uₐ−uᵦ) |
| `resistance r(a,b)=s offset e` | 正阻力和定向偏差 | qᵣ = (uₐ−uᵦ−e)/s。`link` 同样允许 `offset`，省略时为零 |
| `flow pump(a,b)=q` | 理想定向输送 | 从 a 流向 b。产生等量反号的源项，不约束两端势差 |
| `solve b,k,pump` | 需要读取的节点或连接 | 函数返回同名字段，带 `status:i32` 和 `residual:f32` |

每个未知节点自动满足出边之和减入边之和等于外部注入之和。每条普通连接正向定义一次，流量可以为负。定量输送不提供参考势。`solve` 选择观测量，可以只读边流量，仍会计算它依赖的内部未知量。当前不能把任意材料常数指定为反演目标。

参数接受 `f32` 和普通结构体。可用标量常量、参数、对象字段、四则运算和返回 `f32` 的纯函数。辅助函数参数按普通 WorldLang 类型检查。动态输入显式传参，禁止辅助函数捕获状态、执行副作用或递归求值。`pub network` 可供其他模块导入。结果结构名为 `Network_` 加声明名。编译器生成普通类型化函数，可从 Wasm 或 WebGPU 的计算入口调用。

`std/transport` 的 `layer(k,area,thickness)` 返回 kA/d，`film(h,area)` 返回 hA，`paraxial(index,depth)` 返回 n/d。材料单位和适用域由作者确定。非正几何参数使这些辅助函数返回 0。编译器验证每条连接的**最终**系数。需要分别拒绝无效并联层时应分别声明两条边。自行把多个辅助函数的值相加，可能使失效分量被另一正值掩盖。

## 可追溯的生成过程

```sh
node wl.mjs catalog network
node wl.mjs catalog transport
node wl.mjs inspect tests/network-media/stack.wl --equations
node wl.mjs inspect examples/heat-paths/main.wl
node wl.mjs verify examples/heat-paths/main.wl
```

四层程序生成的三条方程如下。中间交点 b 不在输出列表里，仍需参与联立求解。

```text
[a] gap - first = 0
[b] pane - gap = 0
[c] exit - pane = 0
solve a, c, gap, exit
reads start, end, water, air, glass, film
sparse elimination [a, c, gap, exit] via a -> b -> c
```

`inspect` 的 JSON 字段 `networks` 记录边界、局部定律、完整平衡式、实际读取的参数、输出、消元顺序和失效含义。`--equations` 只解释 `network`。已有 `optics slab` 和 `exit_field` 保持兼容，其专用语义单独验收。

1. 对所有节点、边、源、引用和所求量做结构检查。已知节点分隔独立的未知量集合。即使有分量不会执行，也检查缺失边界、端点、类型和函数纯度。
2. 只生成所求量需要的分量。固定势、固定端之间的连接及定量输送可以直接读出。常量算术按 f32 折叠，相同标量运算可复用。动态无效输入只在使用它的分量触发保护。
3. 单未知量直接平衡。多未知量按预计新增连接数、度数和声明顺序选择消元顺序。设支路导纳 gᵢ，总导纳 S，消元时给剩余邻点 i、j 添加 gᵢgⱼ/S，源项按导纳比分配。保持正导纳可避免相近的大数相减形成主元。
4. 多个独立源项采用补偿求和。向两个未知邻点分配时先求较小分量，余量给另一支。逆序回代以相邻节点为参考，保留已得势差用于支路读数。用返回精度的绝对势重新核算守恒，避免只用内部差值自证。
5. 在演示的 `@on_change` 函数中调用时，只有读取的输入变化才重新执行该函数。调用者传入的表达式仍按普通函数规则求值。当前不会对变化分量做跨帧矩阵更新。连接拓扑改变需要重编译。

## 诊断与精度

| 结果 | 处理 |
|---|---|
| E0471 等编译诊断 | 根据错误位置纠正重复定义、缺失端点、无锚分量、已能证明的封闭分量净源冲突、非法静态系数或递归依赖。动态源不明的悬空分量仍要求提供边界 |
| 0 | 有有限结果。按具体物理单位检查 `residual`，它给出求解分量中最大绝对节点不平衡量 |
| 1 | 非有限输入或直接读取的非有限标量属性 |
| 2 | 非正导纳、非正阻力或网络表达式除数为零 |
| 3 | 数值超出可支持范围，例如非有限中间结果、不可表示的主元或偏差与导纳的乘积下溢 |
| 4 | 节点绝对不平衡量达到或超过非零等效源的幅值。保留残差，建议缩小共同基准偏移或重新选单位 |

非零状态时所求字段清零，不得把这些零当作观测结果。残差不等同于解的误差上界。当前没有量纲推断、任意非线性材料自动辨识、瞬态积分或所有病态矩阵的误差证明。一个声明上限为 128 个参数、128 个节点、512 条连接、512 个显式源、128 个观测量，另有 16,384 的消元展开预算。超限会在编译阶段诊断。

更多证据见[五份程序与同一套生成规则](../evidence/network-proof.json)、[通风盲测](../tests/network-blind/README.md)、[介质重排](../tests/network-media/README.md)和[交互演示复核](FLOW-AND-TYPE.zh-CN.md)。
