# Unori Matter V3 · 余烬与潮汐

本示例直接使用仓库的 WorldLang 编译器、渲染器和标准库。与水体实验共用引擎、几何工具和原始贴图。两个场景各自保留机位、对照基准及界面。

## 从仓库根目录构建

```sh
node examples/matter/build.mjs
node wl.mjs catalog matter --json
node wl.mjs catalog matter --find 树皮 --json
node wl.mjs matter "未上漆的松木" --with '{"wet":0.48,"film":0.05}'
node wl.mjs check examples/matter/examples/recipes.wl
node wl.mjs exec examples/matter/examples/patina.wl --ticks 1
node wl.mjs exec examples/matter/examples/response.wl --ticks 60
```

使用 Node.js 22 或更高版本。用开启 WebGPU 的桌面 Chrome 打开生成的 [余烬与潮汐](dist/inlet.html)、[编辑器](dist/atlas.html) 或 [周期表](dist/chart.html)。页面离线可用。浏览器回归需要本机 Chrome，设置 CHROME 可指定路径。加 --film 导出实机视频时需要带 libx264 的 FFmpeg。

- 铜灯实验中点「看细节」，依次切换裸铜、斑驳、干锈和锈上水膜。后两项的氧化参数同为 94%，局部覆盖率由斑驳场决定。完全覆盖时移除导体反射、旧涂层和拉丝方向，保留非金属界面和独立水膜。该模型模拟粉状锈层，未覆盖致密保护蜡、生物附着等情况。
- 点「校正」，选择基材再点「AI 校正」。灯架承载 54 种表面材质，灯罩承载 6 种透射介质。A、B 分别看误配及校正结果，D 拖动分界。选择「原景 · 裸木」可检查栈桥、舢板。退出实验，按 9 看船、7 看树林、6 看栈桥。空格暂停环境。
- 编辑器用输入的描述作为目标，光学滑杆是待检查值。校正保留颜色、结构、纹理坐标、环境历史和力学参数。底色、粗糙度和动态参数均为实时展示起点。热、受力和断裂响应都使用近似模型，不适用于工程验算。

## 语言接口

```text
use m from "std/matter"
use r from "std/response"
material Timber from "未上漆的松木" with { wet:0.48, film:0.05 }
material Lens from "磨砂玻璃" with { thickness:0.015 }
```

声明同时生成同名材质、Timber_spec 表面档案和 Timber_law 响应参数。pub 同时导出三者。显式参数优先于描述值，材质词和单位采用本地规则解析。用 wl catalog std/matter 和 wl catalog std/response 查询接口。参考 [配方](examples/recipes.wl)、[锈层](examples/patina.wl)、[热力与载荷](examples/response.wl)。

[视觉模块](../../src/vision.mjs) 按材质遮罩比较同机位、同光照下的当前帧与声明基准。依据 10 个图像特征和材质组的逻辑回归模型，先尝试局部校正，再搜索需要的调整幅度。目标和场景须已知，结果衡量参数误配，不代表主观美学评价。三组光照用于训练，第四组留作验证。查看 [样本统计](evidence/vision-fit.json) 和 [回归脚本](tools/vision-test.mjs)。

```sh
node --test 'tests/matter*.test.mjs'
node examples/matter/build.mjs --test
node examples/matter/build.mjs --film
```

第一条运行材质单元测试，第二条还会验证浏览器里的三套页面、两次全库校正和实时操作。重新生成光谱表、纤维覆盖贴图和常量可加 --regenerate。重训请先构建，再执行 node examples/matter/tools/train-vision.mjs，最后重新构建。光谱采样数据和逐项来源在 [optical-samples.json](../../src/optical-samples.json) 中。贴图来源见 [SOURCES.md](../shared/maps/SOURCES.md)。
