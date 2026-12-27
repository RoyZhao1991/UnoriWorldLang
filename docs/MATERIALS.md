# 真实材质与贴图 · 给创作智能体的构建说明

先确定物体尺度、表面成分、受损范围和观察距离。用同一盏斜光看材料，转动镜头，再移动光源。模型轮廓、法线、粗糙度、遮蔽和反射分别解决不同的问题。引擎只提供通用输入，下面的数值是美术调节起点，均可修改。

## 最小作品

把有权使用的三张配套 PNG 和下列 `main.wl` 放在同一目录。运行 `node wl.mjs web main.wl -o sample.html`。编译时读取本地文件，图片嵌入 HTML。播放不需要联网或上传云端。

```text
use s from "std/stock"
texture Grain from "color.png" normal_gl "normal.png" orm "arm.png"
material Finish {
  surface(f) {
    let uv=f.uv*2.0
    var q=sample_pbr(Grain,f,uv,1.0)
    q.rough=clamp(q.rough*1.05,0.0,1.0)
    return q
  }
}
world {place s.Panel with Finish at translate(vec3(0.0))}
on view(a) {
  camera{eye:vec3(0.0,0.0,1.2),look:vec3(0.0),fov:55deg}
  sun{dir:vec3(-0.8,0.21,0.41),color:vec3(2.9),ambient:0.75}
  grade{bloom:0.0,vignette:0.0}
}
```

| 输入 | 选择方法 | 常见误差 |
| --- | --- | --- |
| `color.png` | 默认 sRGB，颜色图尽量去除拍摄灯光。已存储为线性值时显式加 `linear` | 固定反光或阴影会随模型转动 |
| `normal_gl` / `normal_dx` | 按文件的切线空间约定选一种。引擎转换绿色方向，线性采样 XY 并恢复朝外半球的 Z | 凹凸颠倒时，先核对约定和 V 轴，避免翻两次 |
| `orm` | R 为环境遮蔽，白色无遮挡。G 为粗糙度，白色最粗。B 为金属度，白色为金属。常见 ARM 文件同序 | 核对资源说明。光滑度图需先取反。法线、遮罩均在线性空间读取 |
| `uv` | 纹理左上角为原点。按实物覆盖宽高计算重复次数，例如 2 米表面铺 0.5 米样本时重复 4 次 | 沿用连续 UV，用 `repeat` 重复。手动 `fract` 容易在接缝产生错误导数 |
| 第四参数 | 法线强度从 1 开始。0 可校对原几何法线 | 轮廓缺口用几何，不能用极端法线代替 |

`sample_pbr` 返回可编辑的 `Surface`。推荐在返回值上修改字段，避免重建时丢失已有信息。可先改 UV 再采样，木纹、划痕、微结构可以各用独立方向。旋转、镜像和非均匀缩放时，法线依据最终 UV 和位置的局部导数变换。退化坐标退回几何法线。倒角、侧边和端面应展开合理的 UV，近看还需端面纹理。使用片元导数的采样应放在随像素变化的分支前。

## 镜头远近与材质检查

1. 先用实物尺寸确定 UV。让颜色、法线和 ORM 三张图对齐。底图完全不透明、三图宽高相同且使用默认 `mipmap` 时，编译器会自动标记组合贴图。无需手动给不同距离重做材质。
2. 在斜光下拉远相机。一个像素覆盖多个凹凸时，直接平均法线会使表面变平。引擎在创建各级纹理时保留粗糙度四次方的加权平均，再加上切线法线 XY 方差之和的一半，截到 1 后取四次方根。它近似描述高光变宽，基础级仍保留原图。设置法线强度只改变采样后的方向，不会重新生成这条滤波链。
3. 需要透明底图、各图尺寸不同、手工逐通道混合或使用 `nearest`、`smooth` 时，保留原有独立采样行为。用远景检查是否仍有高光闪烁。已经手动补偿过远景粗糙度时，先关闭重复补偿再比较。
4. 固定相机移动光源，再固定光源绕物体移动。高光应随角度移动，细缝里的间接漫反射会带一点周边底色。检查遮蔽图有没有把同一块阴影烘到颜色图里。轮廓、孔洞和透光仍需要几何或对应的材质参数。

## 材质起点

| 表面 | 金属度 | 粗糙度参考 | 空间变化 |
| --- | --- | --- | --- |
| 裸露钢材 | 1 | 0.18–0.45 | 拉丝方向、擦痕和磨光区分别调节。保证环境中有明暗可供反射 |
| 氧化层 | 0 | 0.65–0.96 | 用同一锈蚀遮罩混合底色、粗糙度、法线与裸钢。保留未锈部分的金属反光 |
| 新切木材 | 0 | 0.45–0.72 | 让细纤维影响法线和局部高光，保留年轮和节疤的尺度。上漆时再加漆层 |
| 风化、干腐 | 0 | 0.75–0.98 | 裂隙有遮蔽，破损和变色沿纤维聚集。大裂口、掉角和空洞直接建模 |
| 潮湿木材 | 0 | 液膜 0.06–0.25 | 保留底材，按渗水范围叠加 `finish.film`。苔藓与潮湿程度分别控制 |
| 粗制塑料 | 0 | 0.45–0.85 | 保留注塑粒纹、接缝与磨亮区。先调材质本身，避免给所有表面统一加清漆 |

以上范围不作为编译约束。可用 `node wl.mjs catalog pbr --json` 读取起点，`node wl.mjs catalog Surface --json` 读取字段，`node wl.mjs catalog finish.film` 查看液膜调用方式。

## 自由组合

不齐全的贴图、独立分辨率、单独的遮罩或自定义数学纹理都可走普通 `texture` 和 `sample2d`。例如，把下列声明放入上述作品并改用 `Weather`。这里只需要一张线性锈迹分布图和一张 DX 法线。锈迹图白色代表完全覆盖，过渡像素代表面积混合。

```text
texture Coverage from "mask.png" linear mipmap repeat
texture Detail from "normal_dx.png" linear mipmap repeat
material Weather {
  surface(f) {
    let uv=f.uv
    let chart=vec2(uv.y,-uv.x)*3.0
    let rust=sample2d(Coverage,uv).x
    let detail=sample2d(Detail,chart)
    let n=tangent_normal(f,chart,detail.xy,0.28+rust*0.8)
    return Surface{normal:n,albedo:mix(#c1c3c5,#853e23,rust),
      metal:1.0-rust,rough:mix(0.27,0.89,rust)}
  }
}
```

`tangent_normal` 的 RG 是编码到 0–1 的切线 XY，正 Y 沿纹理 V 增大方向。外部动态帧、程序纹理、测量图像可一起使用。改变水膜或油漆时，先采样基材，再用 `std/finish` 的 `film` 或 `glaze`。遇到透明基色，材质还需声明 `blend` 才按透明方式绘制。

## 开销与边界

- 贴图组默认 `srgb mipmap repeat`。可选 `linear`、`smooth`、`nearest` 和 `clamp`。三图等大且基色完全不透明时，编译器合成 RGB 与 AO、法线 XY 与粗糙度及金属度两张图。否则保留三图和基色透明度。法线 Z 由 XY 恢复，因此手工依赖法线蓝通道的特殊数据应独立采样。
- 单图支持非交错灰度、RGB、RGBA PNG，8 或 16 位输入，运行时为 RGBA8。忽略 ICC，不自动转色域。单图解码预算为 64 Mi 像素。真实高度、位移、浮点数据须按所需精度另行处理。
- 相同过滤与寻址共用采样器。场景按材质引用分组，共享贴图只需声明一次。切换组复用纹理槽，**不等于自动释放已加载的图像**。静态纹理仍占文件和设备内存。完整 mip 链通常比基础层多约三分之一。
- WebGPU 默认每个着色阶段可同时采样 16 张纹理，着色、文字和镜面也可能占槽。单材质需要更多时，编译器发出 W0305，静态图片某一边超过 8192 时发出 W0306。运行时申请对应设备能力，不擅自缩图。目标设备不足时提示实际所需和设备上限。面向未知设备时先检查最复杂的单个材质。
- 验收时固定机位、照明、曝光和画布。依次切换纯色、仅颜色和完整材质，再用斜光、反向 UV 和近景检查。比较 GPU 帧耗时、上传字节和常驻纹理内存，分别说明差异。

参考 [Epic 物理材质](https://dev.epicgames.com/documentation/en-us/unreal-engine/physically-based-materials-in-unreal-engine)、[Epic 通道遮罩](https://dev.epicgames.com/documentation/unreal-engine/using-texture-masks-in-unreal-engine) 和 [WebGPU 设备限制](https://www.w3.org/TR/webgpu/#limits)。可在 [Poly Haven](https://polyhaven.com/license) 查找 CC0 资源，具体作品保留各自的素材来源与授权信息。

## 让材质跟随表面

在 `std/finish` 里，`pigmented(base,n,pigment,reference,contrast,relief)` 会保留原表面的遮蔽、金属度、粗糙度和涂层。用线性 RGB 表示基准色 `reference`，可通过代表性区域的均值估计。把颜色和凹凸分开调，粗糙度仍可独立修改。以下代码放在 `surface(f)` 中，先在文件开头加 `use m from "std/finish"` 并按上文声明 `Grain`。

```text
let axes=m.axes(f.uv,0.37)
let measured=sample_pbr(Grain,f,axes*vec2(1.0,2.0),0.86)
var s=m.pigmented(measured,f.normal,#845238,vec3(0.15,0.129,0.10),0.8,0.7)
s.coat_normal=f.normal
s.clearcoat=0.24
s.coat_rough=0.31
return s
```

- 先确定方向。传给 `sample_pbr` 的最终坐标同时决定法线方向。使用展开坐标时接缝两侧的重复次数应与图案周期吻合。用世界投影时注意物体移动会引起滑动。
- 圆管相接可用 `form.saddle`。第二个点位于横管中心线上，第三个参数是横管的轴向，轴向与支管垂直。连接基座使用 `form.flare`，两个函数共用接点、导向轴、半径和边数。U 轴沿支管，V 轴按支管圆周长度展开。允许不同组件的纤维取向独立变化。
- 薄片使用 `two_sided`，配合 `parts.pinnae` 的纵向 U 和横向有符号 V。将 V 映射到贴图时用 `0.5+0.5*f.uv.y`。叶脉起伏、叶缘色差可以烘焙，背光透射留到运行时。
- 高频图案可用 [离线工具](../toolkits/materials/README.md) 提前烘焙。以近景确认轮廓和纹理密度，再看运动时是否闪烁。打开作品时的传输量、首帧延迟和常驻纹理内存也要分别测量。
