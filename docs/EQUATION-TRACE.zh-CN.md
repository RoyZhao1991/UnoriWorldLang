# 按对象、关系或读数查看生成的方程

在改动一条关系前，用 `--equations --focus` 查看它的定律、两端守恒式和需要联立求解的未知量。这个选项读取检查后的网络元数据。它只缩短检查结果，编译和执行仍按全部依赖进行。

## 从问题定位到表达式

在项目根目录运行以下命令。

```sh
node wl.mjs inspect examples/heat-contact/main.wl --equations --focus seam
node wl.mjs inspect examples/form-order/main.wl --equations --focus main.transfer.hot
node wl.mjs inspect tests/spatial-author/bare.wl --equations --focus cap,die
node wl.mjs inspect examples/optical-route/main.wl --equations --focus middle
```

| 要查的问题 | 选择方式 | 解释范围 |
| --- | --- | --- |
| 一个节点如何守恒 | `sink` | 节点平衡、相连关系、直接边界及其所属求解系统。 |
| 一处接触由谁控制 | `assembly.seam` | 局部策略优先级、定律、流向及两端平衡。 |
| 作者没有声明探针 | `cap,die` | 从推导出的空间候选中查找无序物体对。查询顺序不改变公式符号。 |
| 一个发布的读数来自哪里 | `main.transfer.hot` | 从 `publish` 追溯到节点。支持探针结果字段、补偿量和向量组合。 |
| 非线性响应依赖哪些量 | `route.middle` | 显示定律的定义域检查、导数、守恒式以及求解策略。 |

同名目标用 `网络名.目标` 或 `模块名.网络名.目标` 消歧。找不到或存在歧义时，命令返回非零退出码及候选提示。普通页面文本、任意变量赋值、尚未公开的运行时关系数值不在这个查询的解析范围内。网络级残差等没有单个来源的发布字段会标注局部依赖不可用。

### 例子

对三体传热网络查询 `seam`，实际输出为

```text
local main.assembly.seam
  candidates via field (activation at runtime)
  seam : spatial relation [override > inferred > default]
  seam = resolve(between(core, sink, jointProperties(room)), inherit(), localRule).gain * (core - sink)
  [core] intoPad + seam + direct = watts
  [sink] q(sink, room) - seam - q(pad, sink) = 0
  solver context sparse elimination [core, pad, sink]
```

`seam` 从热源指向散热片，因此在两个节点的守恒式中符号相反。中间的 `pad` 也必须参与求解。即使作者关闭局部传导，接触面积仍参与裸露面积扣除。查询 `direct` 可查看扣除来自哪些接触面。对象是否真正接触以及最后生效的策略还取决于运行时输入。

需要检查所有间接支路、读取参数、消元顺序或完整求导步骤时，去掉 `--focus`。局部视图保留被省略支路在守恒式中的名称。已知边界不会把两个独立系统合并，给定流量也不会引入这种耦合。

## 复核与测量

对同一个程序分别执行完整和局部命令，按 `o200k_base` 统计实际标准输出，包括末尾换行。前四例合计 1,822 → 495 个 Token，减少 72.8%。下表七例合计 2,860 → 821 个 Token，减少 71.3%。

| 程序 | 聚焦目标 | 完整 | 局部 |
| --- | --- | ---: | ---: |
| [空间传热](../examples/heat-contact/main.wl) | seam | 405 | 102 |
| [形态与秩序](../examples/form-order/main.wl) | hot | 422 | 165 |
| [动态导通](../examples/charge-relay/main.wl) | gain | 705 | 161 |
| [分层折射](../examples/optical-route/main.wl) | middle | 290 | 67 |
| [四体无探针](../tests/spatial-author/bare.wl) | cap,die | 653 | 139 |
| [双节点通风](../tests/network-blind/foyer.wl) | hall | 168 | 89 |
| [增加缓冲间](../tests/network-blind/buffer.wl) | hall | 217 | 98 |

这是给定目标时，定位局部公式需要读取的命令输出量。目标事先指定，未开展独立作者盲测。未测 AI 的实际输入、生成、工具调用和修复总量，也没有计入寻找目标或追看其他支路的成本。查询整个系统时，完整视图可能更短。

```sh
node --test tests/equation-trace.test.mjs tests/network.test.mjs tests/spatial-inference.test.mjs
WL_FOCUS_TOKENS=1 node --test tests/equation-trace.test.mjs
```

第二条命令需让 Node 能找到 `js-tiktoken`。默认测试不依赖分词器。局部视图与完整视图共用 [networkNotation](../src/network.mjs) 打印公式，按 [检查元数据](../src/equation-trace.mjs) 选择行。对照加入局部视图前的仓库版本，27 个网络原有的完整解释文本逐字节一致。
