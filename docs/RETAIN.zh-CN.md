# 让网络保存上一步，按需更新正文和图表

`network` 由可复用的物理定律生成联立方程。`advance` 声明一个隐式时间步。过去作者需要把上一步的每个高位和补偿项传回网络，再逐项写回结果。现在可以在网络里用 `retain` 声明初值，用 `publish` 声明要同步更新的字段。

## 一个能运行的最小例子

把下段保存成 `single.wl`，运行 `node wl.mjs inspect single.wl --equations` 看方程。程序每秒推进两次，第一次把 1 F 的单元从 2 V 充到 3 V。这里没有额外漏电或接触通道。

```wl
use e from "std/circuit"
use g from "std/spatial"
program "单体充电" {tick_rate:2hz}
input amps:f32=2.0
output volts:f32=2.0
output status:i32=0

network charge(unit:e.Cell,room:e.Bath,current:f32){
  body unit
  environment room
  advance tick
  retain unit=2.0
  inject unit=current
  solve unit
  publish volts=unit
}
on tick(_dt){
  let a=e.Cell{box:g.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0}
  status=charge(a,e.Bath{potential:0.0},amps).status
}
on view(_a){}
```

## 作者选择的内容

- 作者声明物体、物理属性、环境、源项、初值、所求量以及推进的时机。环境的类型指定一组适用定律。`std/solid` 用温度、热容和热导，`std/circuit` 用电势、电容和电导。模型不依据颜色、物体名称或两物体中心距离选择。
- `advance tick` 使用程序时步。显式的 `tick:f32` 形参仍表示作者传入的秒数，优先于隐式时钟。也可用 `advance delta` 和 `delta:f32` 传入其他正步长。一次调用推进一步，同一帧调用两次会推进两步。暂停可以直接跳过调用。
- 所有 `body` 各有一个 `retain` 初值。初值遵守状态初始化规则。高位初值来自这条声明，低位从零开始。使用 `retain` 时，旧式物体接口传入的 `previous` 和 `carry` 不充当新初值。更新材料或容量时延续的是温度或电势。若要保留总热量或总电荷，作者须另算转换后的初值。
- `charge_reset()` 恢复私有状态和已绑定目标各自的声明初值。`charge_from(a,room,amps,initial)` 以候选初值计算一步，成功才替换。多体初值按 `retain` 声明次序传递。初值替换与重置均为主动调用。
- 每个配置后的模块实例独立持有一组状态。重复调用同一实例会共享这组状态。需要纯函数、GPU 计算或按数组下标管理的独立轨迹时，保留显式 `advance delta` 并由调用者传入上一状态。
- `publish` 将结果字段、探针子字段，或这些字段组成的 `vec2/vec3/vec4` 写入未被形参遮蔽的 `state` 或 `output`。同一个目标只允许一个发布者。失败时这些字段保持原值，调用者仍要读取 `status` 并决定如何提示。手写的其他赋值、重置、输入更改和记录动作不在这次提交内。

## 编译器建立的关系和方程

对每一对物体生成接触候选，同时生成每个物体到环境的候选。定律模块先检查几何和物性。热学支持旋转盒的共面接触，电学示例支持轴对齐盒的面接触。面积为零时不会仅凭靠近自动导通。环境作用于扣除接触面的外露表面。相交体积、包含关系等没有明确物理接口时会返回诊断。

令 `u_i` 是未知温度或电势，`C_i` 是容量，`Δt` 是秒数，`H_i + L_i` 是上次保存的高位加补偿。编译器组装的线性瞬态平衡为

```text
(C_i / Δt) (u_i − H_i − L_i) + Σ_j G_ij (u_i − u_j) + G_i0 (u_i − u_0) = P_i
```

`P_i` 是作者指定的注入。`G_ij` 来自接触面积、物性和局部选择，`G_i0` 来自环境和单体属性。`std/solid` 用两侧半厚度、导热率和接触热阻合成热导。`std/circuit` 用接触面积乘面电导密度，并允许外露面泄漏和单体并联电导。只有一个物体时，上式自动退化为单个平衡式。指定 `probe` 可观察一条关系，删掉探针不等于删除物理连接。

稀疏消元用同一份系数分别求高位增量和低位补偿。没有任何非零导通的储能节点直接保留原低位，避免先乘再除造成的溢出。求解结束后重构物理平衡，只有 `status == 0` 才提交所有状态与投影。接近均衡时仍可能因有限精度返回 4。不要把失败步当作已经到达稳态。

## 局部控制与重新推导

同一作用关系上，显式 `override` 优先于作者 `rule`，再到推导与默认值。`std/rules` 可以继承、关闭、替换、相加或缩放标量。相加和缩放明确使用下层结果。`_info.source` 为 3、2、1、0 时分别代表上述四层，`automatic` 保留原推导值，`gain` 给出最终值。双向写同一对物体的两条显式覆盖会产生带位置的编译诊断。移除覆盖时按当前几何和属性重新判定。几何本身无效时无法用显式电导掩盖错误。

`std/rules.resolve3` 可以给不同对象、不同属性或时间段选择不同的矢量来源。作品负责传入各层向量和激活条件。《形态与秩序》将升力、重力、回聚引导与材质分开。切换表面不修改物理属性。要让二者一起变化，需要在 `.wl` 显式关联。引擎尚不能为任意场景自动发现所有物理定律，或诊断所有独立函数之间的语义冲突。

当前空间网络限定标量未知量、一个环境，候选边总数不超过 512，另受稠密消元预算约束。非线性响应和这组空间定律需分开建网。`4` 表示平衡分辨率不足，`8` 表示重叠或包含没有明确界面，`9` 表示缺少接触参数，`12` 表示无效局部规则，`14` 表示步长或容量无效，`15` 表示上次状态或补偿非有限数。具体程序的状态含义见 `inspect`。

## 缓存和图表

关系缓存只比较属性投影，容量、初值或时步改变不必重算几何。整步结果缓存分别保存常规调用和候选替换的最后一组参数及返回值，按位比较所有实参和实际参与求解的两字状态。相同失败也可以复用，仍不会提交。缓存位于语义状态快照之外。恢复后仍须按位匹配才能复用。

图表内声明 `history:{record:"record",every:1s,count:9}` 后，编译器建立记录函数和所需环形存储。作者在接受一步后调用 `record()`。采样跨度按调用次数计，时间单位按程序频率换算，必须得到整数步。使用可变物理时步时，这个跨度不代表真实物理秒数。`count` 包含当前值，早期缺少的历史用初值填充。共用同一记录函数的图表可以共享历史。`history` 与直接供数的 `rows`、`dataset` 等入口互斥。每个程序最多 4096 个投影单元和 1048576 个标量采样字。

## 重现

```sh
node wl.mjs inspect examples/form-order/main.wl --equations
node wl.mjs inspect tests/retain-circuit/contact.wl --equations
node tests/sprint/relations.mjs
node tests/afterheat-active-proof.mjs
node tests/charge-relay.audit.mjs
node --test tests/retain-circuit.test.mjs tests/retained-scope.test.mjs tests/chart-history.test.mjs
```

完整样例在 `examples/form-order`、`examples/afterheat-active` 和 `examples/charge-relay`。阅读器的条件文字用法见 `docs/conditional-text.md`。
