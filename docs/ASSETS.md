# 资产与参数化造型

P0-02.01、P0-02.03 和 02-A4。示例是自制机械拨杆，底座有两个通孔，两片轴套共用一个网格。金属、珐琅和琥珀色表面分别用不同材质，手柄带两个关节、一个伸长形态键及颜色贴图。每四秒往返一次。按空格暂停，拖动转动视角，滚轮缩放，多个片段用右箭头切换。

## 从源文件到离线播放

```sh
# 已生成的作品可直接构建，和根目录的其他 .wl 示例一样
node wl.mjs web examples/imported/main.wl --verify --gpu-check -o hinge.html
node --test tests/assets*.test.mjs tests/visibility.test.mjs

# 只有作者重新转换资产时需要以下工具，Node 22+
npm ci --prefix toolkits/assets --ignore-scripts
node toolkits/assets/fixture.mjs hinge.glb
node toolkits/assets/import.mjs hinge.glb -o hinge-new
node wl.mjs web hinge-new/main.wl --verify --gpu-check -o new.html
node --test toolkits/assets/checks.mjs
```

输入应为本地可信资产，目标须是一个新目录。glTF 子资源限制在源文件所在目录树内。转换器先写临时目录，用现有编译器实际构建，成功后才改名，失败时清除临时文件。`manifest.json` 记录节点原名与 glTF 索引、层级、图元、材质、贴图、坐标范围、骨骼映射、动画通道、拓扑与降级警告。名称只作数据使用，源码标识符按源索引生成。源工具重新排序后应按清单重新核对映射。

## 运行时修改

`main.wl` 的 `input` 是可写端口。浏览器中可执行以下操作，自动播放模式会在下一个模拟步生效。使用手动测试模式时再调用 `wl.step(1)`。

```js
wl.io.write({seek:1, motion:false})                  // 直接定位第一秒
wl.io.write({offset3:[0.35,0,0], color1:[1,.2,.03,1], finish1:[.38,.6]})
wl.io.write({tint5:[1,.18,.07,1], visible4:false})    // 同一轴套网格的两个实例
wl.io.write({rotate2:[0,0,.4], morph2_0:-.3})        // 旋转弧度向量与形态权重增量
wl.io.write({seek:-1, motion:true, speed:.5})         // 从累计时间继续
```

| 修改对象 | 接口和单位 | 影响范围 |
| --- | --- | --- |
| 刚性节点 i | `offsetI` 局部位移、`rotateI` 轴向量乘弧度、`sizeI` 正比例、`visibleI`、`tintI` | 位置、方向、尺寸与可见性沿父子关系传播，染色只作用于本节点。I 为实际编号。 |
| 材质 i | `colorI` 线性 RGBA、`finishI` 粗糙度和金属度，各分量 0 到 1 | 所有引用该材质的图元。实例染色与基础色相乘。 |
| 蒙皮和动画 | `animation` 片段号、`seek` 秒、`speed` 倍速、`motion`、`rotateI`、`morphM_K` | 蒙皮按骨架世界姿态求值，按 glTF 约定忽略皮肤节点局部变换。另用 `partOffsetM`、`partRotateM` 改蒙皮后整体姿态。M 为网格号，K 为形态号。 |
| 顶点、纹理、拓扑 | OBJ、PNG、wlrig 文件，`mesh` 代码或 solid 配方 | 重新构建。导入目录不回写 glTF，不承诺逆向导出、保持原二进制顺序或跨版本选择状态。 |

骨骼轴向量在父节点的绑定坐标系中求差。蒙皮权重按骨骼重排后的编号写入 `wlrig-1`，重复关节合并，父关节排在子关节前。动画通道二分查找前一关键帧，旋转线性段用四元数球面插值，三次段按相邻时间差缩放切线并归一化旋转。保守形变边界按绑定距离与形态最大单次偏移估算，作者将权重扩大到单位范围以外时应同步调整 `pad`。静态对象复用现有法线、LOD 和裁剪，骨骼走已有 GPU 调色板。测试在 0、0.5、1 秒核对姿态和位移，另在断网 Chrome 比较独立编辑后及复原后的像素。

## 格式边界

| 输入 | 保留 | 降级 | 拒绝 |
| --- | --- | --- | --- |
| glTF 2.0、GLB | 默认场景、节点 TRS、共享网格、三角面及条带和扇形、UV0、法线、基色、金属粗糙度、法线贴图、AO、自发光、双面与透明、稀疏形态差、关节和 STEP / LINEAR / CUBICSPLINE 动画 | 额外场景与相机不导入，切线由导数重建，顶点色和附加通道记警告，遮罩用阈值透明混合近似，采样器折为 nearest / smooth / mipmap，缺失法线重建 | 必需扩展、压缩数据、点线、UV1 贴图、混合或镜像寻址、负缩放、可能产生剪切的父缩放、不相容的逆绑定矩阵、子骨骼平移或缩放动画、非均匀或三次缩放动画 |
| OBJ | 顶点、独立 vt / vn、负索引、UV 缝及硬边 | 多边形扇形三角化，建议预先处理凹多边形，材质库和分组展平 | 坏索引、无面、全部退化 |
| SVG | RGBA 预览、透明度轮廓 `outline.wl`，可选挤出 | 144 dpi 栅格化，轮廓按 alpha 128 取样，源文字与贝塞尔控制点不保留。挤出只使用剪影 | 解码失败、完全透明的挤出、非闭合实体 |
| PNG、JPEG、WebP、GIF、TIFF、AVIF | 宽高比、方向校正、颜色和可用的 alpha，输出 PNG | 转 sRGB、8 位通道，多帧仅第一帧。法线与 ORM 在采样时按线性值读取 | 损坏图片、单张解码超过 16777216 像素、超出编译器图片上限 |
| `.solid.json` | 闭合三角实体、面积、体积、拓扑报告 | 参数保留在配方源文件，生成 OBJ 与 .wl | 空或倒置结果、零尺寸、退化或开口、环点数不匹配、非平面端盖 |

`node toolkits/assets/import.mjs mark.svg --depth 0.08 -o logo` 将剪影沿局部 Z 挤出 0.08 个单位，图像全高为 1。省略深度生成带透明度的平面。`outline.wl` 复用 `src/outline.mjs` 的分配器和公共 `point`、`next` 接口，可用于路径和粒子采样。纯透明图片没有可用轮廓。

## 造型

原生 `std/geometry` 提供三次贝塞尔 `cubic`、`derivative`、变径圆管 `pipe` 与椭圆截面 `loft`。其他截面可用 `std/form` 的 `bridge`、`cap`、`section`、`bezel`、`turn` 及 `std/profile` 的参数曲面。需要运行时连续变化时，优先改变变换、形态或 `patch` 参数。静态开孔等拓扑变更由可选实体内核完成。例如保存为 `seat.solid.json` 并执行导入命令。

```json
{
  "type":"difference",
  "children":[
    {"type":"box","size":[2.35,0.31,0.9]},
    {"type":"array","count":2,"step":[1.9,0,0],
     "child":{"type":"cylinder","radius":0.075,"height":0.6,
              "rotate":[90,0,0],"translate":[-0.95,0,0]}}
  ]
}
```

尺寸沿用输入单位，建议全场以米统一。圆柱和挤出沿 Z，旋转为角度。变换顺序是 `scale`、`mirror` 法向、`rotate`、`translate`。`box` 用全长，`sphere` 用半径，`cylinder` 可指定上端半径 `top`。`union`、`difference`、`intersection` 按 `children` 操作。`extrude` 和 `revolve` 接受 `profile` 二维闭环或 `loops` 奇偶填充。挤出支持 `height`、`divisions`、`twist`、`topScale`。`loft` 连接点数一致、顺序一致的三维 `rings`，端环须逆时针朝路径终点。`sweep` 接受二维 `profile` 与三维折线 `path`，用平行移动保持截面方向。急转弯仍应检查自交。

`audit` 按编译器的 1e-5 坐标网格焊接位置，统计退化面、边界边、绕序冲突及多于两面共边。开放表面可作为普通模型导入，实体要求闭合。该检查不能证明不存在自交。实体对象在每次构建结束或抛错时释放。测试按解析体积核对布尔运算、旋转、阵列、扫掠、放样与孔洞挤出。

## 依赖与分发

| 作者工具 | 许可与选择依据 |
| --- | --- |
| [glTF Transform Core](https://gltf-transform.dev/modules/core/classes/NodeIO) 4.5.1 | MIT。统一读取二进制、文本、访问器和节点层级。依照 [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) 处理绑定、动画和材质。 |
| gl-matrix 3.4.4 | MIT。复用矩阵、四元数和法线变换。 |
| [sharp](https://sharp.pixelplumbing.com/api-constructor/) 0.35.6 | Apache-2.0。统一栅格解码，底层 libvips 等依赖各有许可。 |
| Manifold 3.3.2 | Apache-2.0。复用布尔和截面内核，补充路径移动、放样、轴向约束及拓扑报告。 |

这些库只在转换时加载。离线作品仍由原引擎打包，无需安装转换器。再分发作者工具或原生库时保留对应许可证与声明。原始资产使用权须另行核对。输入的 `asset.copyright` 和 `--notice FILE` 会存入清单、生成的 `NOTICE.txt` 及蒙皮文件。发布时带上 `node wl.mjs web OUT/main.wl --notice OUT/NOTICE.txt -o asset.html`，尤其是无蒙皮的资源。

### 高度图驱动的顶点位移

`node toolkits/assets/height.mjs source.png -o relief.wl 32` 将 PNG 红通道作为线性高度，分区平均到每轴最多 32 个样本，连同归一化坐标差分梯度写成独立的可编译 .wl。采样上限可选 2 至 64。默认方形地块沿局部 Y 位移，`amount` 为 −0.4 至 0.4 个场景单位，默认为 0.21。顶点以 `sample_field` 双线性读取高度，片段从同一网格重建法线。细于网格的纹理细节会丢失。普通贴图的颜色、切线法线和 ORM 通道使用单独的导入流程。
