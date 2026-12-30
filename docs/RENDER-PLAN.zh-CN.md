# 从材质追踪到绘制管线

`wl inspect --render-plan` 返回 JSON，适合在没有 GPU 的构建机和编辑器中使用。先看规模，再查一个材质，只有做整个项目审查时才需要全部明细。

```sh
node wl.mjs inspect examples/nightport/main.wl --render-plan --viewport 1920x1080 --compact
node wl.mjs inspect examples/nightport/main.wl --render-plan --viewport 1920x1080 --focus Asphalt
node wl.mjs inspect examples/tides/main.wl --render-plan --focus 0
node wl.mjs inspect examples/cinema/main.wl --render-plan
```

## 从一处修改开始

1. `counts` 按阴影、平面镜像、主视图、直接索引和 Cinema 附加绘制统计材质管线。完整输出的 `batches` 将批次映射到网格和材质，`materials` 列出引用它的批次、所用纹理和管线。通过 `textures[].materials`、`pipelines[].materials` 反查共享影响。深度入口按实际共享规则只计一次。
2. `--focus` 接受区分大小写的材质名或本次编译的非负十进制编号。重名时诊断列出可用编号。局部结果保留原始 ID，包括与其他材质共享的入口和纹理。编号可能随源码变化。按项目名称持久化引用时需另外区分模块。
3. `--viewport` 在本地实例化程序，执行初始状态和零插值视图，读取实际 Wasm 的批次、细节层和实例计数。使用可信源码。范围与播放器固定尺寸一致，边长 4 至 4096，总面积至多 8,294,400 像素。省略尺寸只查询依赖。世界初始化、字体测量或宿主排版可能影响视图时返回 `requires-host`，请从带诊断的开发页验证。
4. `initial-wasm-counts` 表示各视图的非零槽位。候选经过后续深度、覆盖率、材质与运行时筛选才有可能写像素。阴影只列几何候选。镜像与主视图纹理按材质引用统计。不要以首视图未出现为理由删除材质或延迟首次交互需要的管线。

范围为 `material-raster`。天空、环境、计算、后处理、缩小纹理及独立光线任务等仍需运行时诊断。查询工具复用 [渲染器](../runtime/render.js)和 [Cinema](../runtime/cinema.js) 的材质选择条件，运行时无需加载查询工具。不会修改程序或调整 GPU 调度。
