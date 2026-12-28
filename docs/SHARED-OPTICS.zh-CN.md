# 主视图与镜中光学的共享定义

[掠射角数值校正](GRAZING.zh-CN.md)记录共享界面函数的后续改动。下文原始字节对照在校正前采集，历史复核使用保存在测试目录中的原始界面函数。

同一组 `Medium` 字段决定折射、波面展宽、高光、吸收、散射和泡沫。主视图与反射射线各自提供几何足迹、入射方向和光源可见性。编译器据此生成专用 WGSL。作者只需定义一次材质。

```wl
material Water medium deep {
  surface(f){
    return Medium{normal:f.normal,ior:1.4,rough:0.26,
      scattering:vec3(0.12,0.27,0.33),absorption:vec3(0.8,0.34,0.1),
      phase:0.2,slope_variance:0.004,foam:0.1}
  }
}
```

完整示例见 [《岬灯》](../examples/breakwater/main.wl) 和 [镜中双层深介质](../acceptance/07/mirror-deep.wl)。使用深介质时，被覆盖的采样点始终遮住后景，包括消光系数为零的情况。开孔可继续追踪，受层数预算限制。[深介质说明](DEEP.zh-CN.md) 记录了具体边界。

## 编译器如何生成两条路径

[medium-optics.mjs](../src/medium-optics.mjs) 中的 `mediumOptics(view, options)` 只接受 `raster` 和 `ray` 两种视图。七个具名部分共同定义光学计算。运行时无需逐像素判断当前使用哪种视图。

| 共享部分 | 统一定义 | 视图提供的输入与输出 |
| --- | --- | --- |
| `rayType`、`shading` | 光学射线、掠射角法线修正 | 各自定向几何法线，提供视向量 |
| `travel` | 折射方向、波面和像素方差、粗糙度 | 显式非负 `pixel_variance` 优先。否则主视图使用片元导数，镜中使用射线足迹 |
| `glint` | 非偏振菲涅耳、有限光源展宽、GGX 与 Beckmann 混合 | 入射方向、光源角半径 |
| `incident` | 直射与环境散射、波峰背光、泡沫、微表面反射系数 | 主视图使用阴影图，镜中使用射线透射率。关闭镜中探针时仍保留直接光所需的 DFG 积分 |
| `scatter`、`lamp` | 灯光衰减、相函数、体散射和高光 | 主视图内联灯循环，镜中可再读取作者灯表并计算有色遮挡 |

主视图的 [medium.wgsl](../runtime/medium.wgsl) 使用显式插槽。编译器在加载时检查重复、缺失和条件段嵌套，随后按需展开灯光、平面反射、有限背景和显示层。雾与屏幕背景依赖主相机，留在这个适配器内。

镜中的 [ray-deep.mjs](../src/ray-deep.mjs) 分开返回局部辐亮度和环境镜向权重。后续命中可以替换探针贡献，避免亮环境的加减运算抹去微弱局部高光。镜向权重已经含有粗糙度对应的 DFG 响应、地平线可见性和泡沫占比。全局反射强度由追踪路径施加一次。

## 有签名的 WGSL 函数引用

[render-functions.mjs](../src/render-functions.mjs) 集中声明相函数、DFG、地平线可见性、探针坐标和滤波宽度的参数与返回类型。主视图和镜中材质读取同一份 [render.wgsl](../runtime/render.wgsl)。[云点反射](../src/ray-cloud.mjs) 从 [cloud.js](../runtime/cloud.js) 复用覆盖率和槽位采样函数。镜中只改入口符号与资源位置，例如把轨迹长度 `F[7].y` 绑定到 `cloudTree[1].y`。

[wgsl-functions.mjs](../src/wgsl-functions.mjs) 按函数声明、签名和成对花括号读取单个函数，略过行注释与可嵌套块注释。它不使用相邻函数名或散文注释作为结束标记。资源必须有实际引用，未声明的同根访问、局部遮蔽、缺失或重复的函数、签名变化都会给出错误。

## 如何复核

以下命令在仓库根目录运行，无需启动 GPU。

```sh
node --test tests/shared-optics.test.mjs
node tests/architecture-build.mjs
node tests/deep-optics-audit.mjs
node tests/deep-art-audit.mjs
```

- 专项测试按固定顺序比对 32 种主视图、16 种镜中介质和 96 种云点生成配置的完整源码摘要。基线为 `4660205`。这些组合用于测试生成器，也包括防御性分支。语言入口仍会检查可用配置。
- 完整程序审计按归档清单重建调试版和发布版，比较主视图、镜中和顶点着色器、Wasm 以及 HTML 的摘要与字节数。
- 光学和作品审计复算已有浏览器证据。独立的 [双精度光学参考](../tests/deep-optics.browser.test.mjs)、[展开相机对照](../tests/deep-environment.browser.test.mjs) 和 [独立 GGX 积分](../tests/deep-rebound.browser.test.mjs) 保留自己的计算。改动物理模型后需要重新运行对应的 GPU 测试，先审核差异，再更新摘要。

## 普通材质的共享计算

[surface-optics.mjs](../src/surface-optics.mjs) 为两种视图提供八个具名模块，包含光源、环境采样、微表面分布、分层响应、切线空间、凹凸法线、材质参数和间接照明。主视图按名字逐一导入，缺失、重复或额外的名字会使编译失败。反射路径直接取需要的模块。两个入口共享同一份几何和光学计算，主相机通过屏幕导数获得足迹，反射通过相邻射线取得。只有主视图发布屏幕追踪所用的权重。

辐照度场的资源组和纹理名也由编译器按阶段生成。两端使用相同的场采样、可见度和反弹权重。查看[模块与接口反例](../tests/surface-modules.test.mjs)。生成器仍保留部分代码生成标记与纹理采样调用重写。该改造尚未覆盖所有着色器阶段。

## 目前的边界

- 共享计算仍由 WGSL 模板和受检的函数引用生成。函数链接器只支持这里使用的简单具名参数类型和单一返回类型，不进行完整的 WGSL 类型推导或跨函数依赖求解。
- 云点的两个原始函数仍在 JavaScript 嵌入的 WGSL 中。链接器识别其中的 WGSL 声明，尚未解析 JavaScript 语法。模板中的动态拼接必须留在被引用函数之外。
- 几何足迹的获取、有限厚度介质的屏幕折射与空间边界追踪、场景加速结构和灯表遍历仍有各自的实现。新增共享光学规律应首先放入共享模块，并以独立的解析参考或对照场景验证。
- 本次兼容性核验只说明生成结果是否改变。它不证明新的 GPU 性能收益，也不替代新画面采样。
