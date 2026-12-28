# 《弦环》Three.js 二次开发实录

日期为 2026-12-28，均为 UTC。开题前已阅读原有 Three.js 夹具及分离后的基线。开题后独立修改，未参照另一端改稿。作者使用本地终端与 apply_patch，未启动浏览器。

| 时间 | 步骤 | 结果 |
|---|---|---|
| 15:23:30 | 统一开始，读取 BRIEF.md | 基线为 `tests/orbit-edit/base/three`，开发目录为 `examples/orbit-edit/three` |
| 15:23:57 | 完整首稿写入并复制到 `tests/orbit-edit/first/three` | 调整 controls.mjs、drive.mjs、index.html。保留原画面、着色器、渲染材质和时钟。备份先于首次检查 |
| 15:24:17 | Node.js 22.22.2 首次本地检查 | 三个 JS 模块和内联模块均通过语法检查。按键、暂停、立即切换动力学、刚度双边限幅、复位保留其他状态、恢复反转、实际向绘制函数传入求解角均通过 CPU 断言 |
| 15:24:17 | 独立连续解 | 三次和五次、全部 8 档刚度、−600 到 600 的 60 Hz 时刻，共 19,216 组。双精度二分 60 步，最大角误差 1.73455116669885e−6 rad，最大导数误差 2.39327241668974e−6，最大绝对残差 4.991888999938965e−7，最多 5 步。无失败，无修复 |
| 15:24:17 至 15:31:28 | 等待统一浏览器验收 | 起点至本地就绪 47 秒，其中首稿 27 秒、到首验另 20 秒。等待外部夹具、设备及统一验收合计 7 分 11 秒。 |
| 15:31:28 | 主线程报告首次共同验收通过 | 27 帧 HDR、显示层、动态文字和控制均通过。起点至验收墙钟 7 分 58 秒。原始首稿未变更，修复 0 轮。 |

CPU 核验以替身绘制函数记录接收的姿态，不执行 GPU 绘制。下列复核命令从仓库根目录运行。

```sh
date -u '+%F %T UTC'
cd examples/orbit-edit/three && node --version
node --check controls.mjs && node --check drive.mjs && node --check three.mjs
sed -n '/<script type="module">/,/<\/script>/p' index.html | sed '1d;$d' | node --input-type=module --check
node --input-type=module <<'EOC'
import assert from 'node:assert/strict'
import {drive,connect} from './drive.mjs'
import {controls} from './controls.mjs'
const tick=controls(),f=Math.fround
let render
const scene=connect({draw:p=>{render=p.slice()}},drive)
function input(key) {
  const state=tick(key)
  scene.draw(state)
  assert.deepEqual(render,[scene.motion[0],state[1],state[2],state[3]])
  return state
}
const initial=input('')
assert.deepEqual(initial,[f(1/60),0,f(.48),1,1,1,.5,0])
const frozen=input('Space')
assert.deepEqual(frozen,[f(1/60),0,f(.48),1,0,1,.5,0])
const angle=scene.motion[0]
assert.equal(input('KeyM')[7],1)
assert.notEqual(scene.motion[0],angle)
for(let i=0;i<10;i++)assert.equal(input('ArrowUp')[6],Math.min(.625+i*.125,1))
for(let i=0;i<10;i++)assert.equal(input('ArrowDown')[6],Math.max(.875-i*.125,.125))
for(const key of ['ArrowLeft','KeyR','KeyL','KeyT'])input(key)
const switched=[f(1/60),-.25,f(f(1.42)-f(.48)),.25,0,-1,.125,1]
assert.deepEqual(input(''),switched)
assert.deepEqual(input('Digit0'),[...switched.slice(0,6),.5,0])
assert.equal(scene.motion[0],angle)
assert.equal(input('Space')[0],0)
let maxAngle=0,maxSlope=0,maxResidual=0,maxIterations=0,count=0
for (const fifth of [0,1])for (let k=.125;k<=1;k+=.125)for(let i=-600;i<=600;i++) {
  const phase=f(i*f(1/60))
  const [angle,slope,res,status,steps]=drive(phase,k,fifth)
  const n=fifth?5:3,turns=phase/Math.PI,u=turns-2*Math.floor((turns+1)*.5)
  let lo=-1,hi=1
  for(let j=0;j<60;j++){
    const x=(lo+hi)*.5
    if(x+k*x**n<(1+k)*u)lo=x
    else hi=x
  }
  const x=(lo+hi)*.5
  maxAngle=Math.max(maxAngle,Math.abs(phase+Math.PI*(x-u)-angle))
  maxSlope=Math.max(maxSlope,Math.abs(1+n*k*x**(n-1)-slope))
  maxResidual=Math.max(maxResidual,Math.abs(res))
  maxIterations=Math.max(maxIterations,steps)
  assert.equal(status,0)
  count++
}
console.log({count,maxAngle,maxSlope,maxResidual,maxIterations})
assert.ok(maxAngle<4e-6&&maxSlope<8e-6&&maxResidual<=5e-7&&maxIterations<=8)
EOC
date -u '+%F %T UTC'
```
