# D07　演示宿主协议 1

面向可信的同页播放器或由应用管理的 WebView 桥。发布版的入口为 `window.wl.io`。旧作品仍走 [输入输出端口](../TARGETS.md)。声明 presentation 后，通过命令分配控制权，旧的裸写入口不再暴露。直接打开 HTML 后，内置播放、交互和数据推演无需模型或网络。

沧循或其他宿主负责意图理解、授权界面、计划、素材和作品质量。播放器处理确定的动作。source 是宿主提供的角色字段。同页脚本可以模拟用户，故宿主必须隔离不可信内容，鉴别调用者，审查模型计划并控制哪些消息能进入用户通道。请勿将任意外部消息直接透传给播放器。测试宿主在本地代行授权，没有接入生产沧循服务。

## 最小接入

在 V02 的浏览器控制台可以运行以下代码。每次提交重新读取当前修订。真正异步的规划应把**发起规划那一刻**的版本与有效期一同保存，过期后把冲突交给规划端重判。禁止给迟到计划直接换新版本。

```js
const io = window.wl.io
function request(action, fields = {}, source = 'user') {
  const {generation, branch, revision} = io.state()
  return {...fields, id: crypto.randomUUID(), source, action, generation, branch,
    revision, expires: Date.now() + 15000}
}
function issue(...args) {
  const result = io.command(request(...args))
  if (result.status !== 'applied') throw Error(result.reason)
  return result
}
const schema = io.describe().capabilities
issue('jump', {key:'half', at:1})
issue('save', {key:'S1'})
issue('pause')
issue('grant', {key:'rise'})
issue('claim', {key:'rise'}, 'ai')
const estimate = issue('set', {changes:{rise:'20'}, units:{rise:'%'}}, 'ai')
console.assert(estimate.totals.profit === '380')
issue('release', {key:'rise'}, 'ai')
issue('fork', {key:'fullYear', from:'start'})
issue('set', {changes:{rise:'20'}, units:{rise:'%'}})
console.assert(io.state().compare.base.profit === '500' && io.state().totals.profit === '300')
issue('restore', {key:'S1'})
```

- `describe()` 返回公开状态与 capabilities。包括协议和作品版本、参数定义和单位、对象及父子层级、可直接修改的 writable 字段、三维对象的控制端口、动作、数据列和公式、授权前提、章节及保存点。没有对应的声明就不能发起该操作。可用性还取决于当前所有者、数据源、授权、分支与书签。
- `state()` 返回当前值、所有者、场景、焦点、选择、覆盖、时钟、轨道、数据版本、合计和比较。时间单位为秒，step 为模拟步。revision 用于命令与离散事件冲突检测，连续运动时读取 step、time 和 simulation。generation 在跨分支、恢复、交换组件和回退等边界更新。
- `command(m)` 在固定步之间同步校验并生效。id 为 1 至 128 字符的全局唯一请求号，source 为 user 或 ai，expires 为 Unix 毫秒。缺少版本、分支、有效期、适用单位等信息会拒绝。回执给出 status、id、branch、generation、revision、step 和 elapsedMs。applied 含值及可选合计、保存点。rejected 或 cancelled 含 code 和 reason。CONFLICT 标明占用者，STALE 要求重新规划，DENIED 需用户授权。已写入输入的命令可在下一模拟步才更新输出，显示还要等浏览器绘制。
- `result(id)` 查看最近 2048 个已处理的同步命令，`history()` 和 `events()` 各保留最多 512 条。重复号不会重复生效。长期去重和持久记录由宿主负责。扩展的接收与结果看异步 Promise 和 `extension()`，不进入同步回执表。
- `read(...names)` 只读输出，空参数读取全部输出。`chart(id)` 返回当前图表快照。`diagnose()` 报告受支持的排版问题。未启用高级排版时结果为空，仍需检查实际画面。

## 动作表

|动作|参数与限制|
|---|---|
|pause、resume、next、back、jump、speed|暂停叙事，恢复或通过等待点，前进、后退一章。jump 使用 key 和章内 at 秒，跳转执行目标入口，跳过的提示不补发。speed 的 value 为 0.05 至 8。实时输入和独立模拟继续。|
|grant、revoke|仅用户设置。key 为控制名、动作、data 或 *。推荐只授予本次计划需要的权限。用户可夺回占用。恢复、切换分支、组件交接时临时授权失效。|
|claim、release|key 为单个参数。用户优先于获准的 AI，其次是自动轨道。暂停轨道仍有归属。写入有轨道的参数前显式接管，归还后按轨道的保留游标采样。|
|set、update|changes 为同批键值，units 按字段声明，精确值使用十进制字符串。update 可附 data 的 patch、remove 或 rows，sourceVersion 为可选推送版本。批次非法则整批拒绝。disconnect 标记离线，保留最后快照。详见 [账本](../LEDGER.md)。|
|select、focus、object、filter|key 为选中键或焦点对象，可用 null 取消。select 可附 changes 原子投影。object 接收公开的样式与位置、普通文字内容或图表类型，三维运动通过命名输入。filter 的 value 为条件对象，空对象清空条件。|
|save、restore、forget、reset|key 是英文字母或下划线开头的标识，最长 64 字符。含 start 共 32 个保存点。初始点不能覆写或删除。restore 和 reset 清除暂存分支，保留书签。现场拖动在恢复时按取消处理。|
|fork、switch、drop|key 是分支名，可从 from 指定书签。最多 8 个非当前分支。含账本时 compare 提供创建时的基准、当前方案和差额。switch 保存当前状态，drop 仅删除非当前分支。|
|cancel、rollback|cancel 的 key 是尚未执行的请求号。rollback 卸下当前扩展并恢复上一可用版本。|

输入先在命令边界做全批校验，再推进故事与轨道、按队列派发输入、执行固定步和绘制。章节提示遇到现场数据造成的非法求值时停住叙事，保留已验证的值，在 issue、events 和提示条中报告失败。可更正后跳回提示之前重试，或继续越过失败提示。空间组件拆合时保留声明的零件 id。替换、删除数据时以主键处理，分裂与合并应在宿主业务层指定新旧键映射，播放器不猜测跨数据集身份。恢复使用内存快照，跨版本持久化需要宿主保存源码、数据与操作序列。

同一构建、同一桥接格式的实例可以用受信内存快照对齐进度。宿主创建演示控制器时通过 `buildIdentity` 传入与世界相同的[构建标识](../../src/build-identity.mjs)。恢复之前检查书签、模拟内存、端口布局和版本。无头验证器使用 `headless-v1`，没有页面的输入队列、指针捕获和播放器时钟，不能与浏览器直接交换私有快照。未提供标识的旧宿主仅与同样未提供标识的旧入口保留原结构检查，需自行保证同一构建。跨作品迁移沿用公开字段映射，详见[世界快照兼容性](../UNIVERSE.md#compatibility-across-instances)。

`query({op,key,where,sort,desc})` 支持 totals、rows、groups、trace，未给 where 使用当前筛选，分组或追踪需 key。媒体选项下的 `media()` 返回状态、游标、漂移、字幕与事件，`mute(bool)` 静音。`feedback({generation,branch,revision,id,text,src,duration})` 接受现场字幕或音频 data URI，时长大于 0 且不超过 180 秒。每次替换上一条临时反馈，恢复后清除。浏览器负责解码，用户手势限制见 [媒体说明](../MEDIA.md)。

## L3 新内容的边界

执行以下命令可单独复现 V06。最后一个参数是独立 AI 会话产生的计划。回放程序只进行权限、单位、版本和结果校验，离线 HTML 不包含语音识别或自然语言服务。

```sh
node wl.mjs web examples/live/main.wl --release --verify --gpu-check -o examples/live/index.html
node toolkits/host/replay.mjs examples/live/index.html replay-images toolkits/host/timed-plan.json
node --test tests/extension.browser.test.mjs
```

1. 仅在 extension 为 true 的作品中可用。示例宿主由 `toolkits/host/component.mjs` 按节点、数值路径和关系生成独立 .wl，在 Node Worker 中编译、验证。该生成器供测试宿主使用，可替换为其他受信创作器。主作不含关系图的生成逻辑。
2. `await io.extend({...ticket, name, module, bindings, tests, labels})` 使用快照版本和时限，module 为 Base64 Wasm，最长 5,600,000 个字符。bindings 从公开状态路径按类型投影，tests 为输出断言，labels 可绑定原精确字符串。货币值仅在几何层投影成浮点。扩展实例在隔离 Worker 中核对导入、接口、状态映射、首帧指令与断言。
3. 支持无外部资源的自含矢量逻辑。内存预算 96 MiB，首帧 5 秒，更新 1.5 秒，最多 4096 条绘制指令。原场景和时钟继续，首帧通过才在绘制边界切换。保留当前和一个回退实例，验证期间可另有一个候选。取消、过期、映射不兼容或缺资源时拒绝候选。运行时失败自动回退，替换时终止旧 Worker 并回收对象网址。恢复作品书签会卸载临时扩展。
4. 迁移范围限于公开状态的兼容映射，不迁移任意私有内存、网格或纹理。宿主应只交付经过审核与本机工具链验证的组件。网络断开后原作仍可独立播放，未预置的新内容需要创作宿主。

## 变化通知

`const stop = io.subscribe(['outputs.captured','values.explode'], onChange)` 在 V03 订阅实际拖动和轨道输入。传入 1 至 64 个当前可用的公开状态路径。每次成功命令和画面提交时比较订阅值，仅变化后用微任务发送 {origin,id,step,branch,generation,revision,previous,current}，无订阅时不取样。帧内多次物理变化以最后一次为准，模拟步级复现请用行为回放。调用 `stop()` 退订。跨代次丢弃过期通知。
