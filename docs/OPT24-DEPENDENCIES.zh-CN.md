# 从一个变化追到可见结果

原来的 `--impact` 保留声明、直接读写、调用和事件位置。`--through` 继续跟踪跨状态和模块的值与控制依赖。加上 `--to` 时只返回一条最短的可解释路径，每一步包含文件与行号。源符号可以用模块限定名。显示节点名为 `presentation.对象`，命名片段可再跟片段名，着色入口为 `shader.模块.函数`。

```sh
node wl.mjs inspect examples/form-order/main.wl --impact gap --through --to main.figure
node wl.mjs inspect examples/form-order/main.wl --impact gap --through --to presentation.trace
node wl.mjs inspect examples/signal-gain/main.wl --impact band --through --to presentation.bands
node wl.mjs inspect examples/orbit-domains/world/main.wl --impact k --through --to shader.main.sky
node wl.mjs inspect examples/continuum/main.wl --impact query --through --to main.hit
node wl.mjs inspect examples/orbits/main.wl --impact axis --through --to cloud.positions
```

例如《形态与秩序》从 `gap` 到字形内容的解释依次经过 `transfer` 发布的热源温度、取整后的 `degree`、正文的 `reading.value` 和三维 `figure`。同段的散热片温度会更新正文，不能据此推断它也改变这个字形的内容。版面上其他字宽变化造成的几何移动不在此项内容依赖之内。《弦环》的 k 经视图 uniform 到达天空着色入口。Continuum 的选择请求经 CPU 镜像上传、tick 计算和条件回读到达选中状态，查询会列出阶段。

## 机制和边界

[实现](../src/dependency-graph.mjs)读取已通过检查的符号、语句、绑定和计算作业元数据。按函数汇总返回值和带来源的写入，保留各自形式参数，按每个调用位置分别代入。对局部变量、循环回边、递归及事件投递取有限符号集上的不动点。数组索引、赋值、复合更新、分支和提前返回也会参与传播。公开端口继续接到文字、图表、图表历史和命名字形。声明中的键位提示属于静态来源，保留在直接查询中。

该分析仅在查询时构造，不进入发布文件。它描述源码中可能的影响，同一个复合值内的字段与多个局部赋值保守合并。每个目标最多一条路径。运行时分支可达性、所有外部宿主代码、任意资源别名、故障传播、动态重排位置和不透明内建行为没有完整建模。`found:false` 仅表示本图没有路径。不得单凭这个结果删除代码、缓存结果或跳过诊断。暂停、复位、事件顺序及有符号零仍须按原语义执行。

## 验证

```sh
node --test tests/dependency-graph.test.mjs tests/impact.test.mjs
node tests/optimization-24h/compiler/graph-coverage.mjs
```

[八项专门测试](../tests/dependency-graph.test.mjs)涵盖同函数异参、模块、提前退出、事件、递归、循环、索引、历史图表、富文本、三维字形、时间轨和 GPU 双向依赖。[覆盖记录](../evidence/optimization-24h/compiler/graph.json)按入口保存结构摘要。起始 75 个示例入口、1,387 个状态均能构图与查询。该检查验证完备执行和结构稳定性，不主张每条关系已有独立物理证明。集合变化时保留旧记录再更新样本。

## 增量覆盖

原有 75 个入口仍按基线检查节点、边和摘要。标准库 contact 增加五个辅助函数，使三个入口各多编译五个函数，单独记录变动。新增的[岸电接点](../examples/shore-power/main.wl)产生 50 个状态、87 个节点与 306 条边。合计 76 个入口、1437 个状态，详见[增量记录](../evidence/optimization-24h/compiler/graph-additions.json)。验证时使用默认命令，只有审核并接受新增程序和函数数目变化时才使用 `--record-additions`。
