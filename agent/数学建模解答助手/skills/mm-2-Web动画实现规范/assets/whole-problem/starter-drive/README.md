# starter-drive：带连续驱动的最小工程

`whole_demo.py init` 的默认骨架。它只解决**结构**问题：三层分离、单一驱动轴、每帧重算、模型可独立复算。**图形与数据全部是占位，必须整段替换。**

## 文件分工

| 文件 | 职责 | 改什么 |
|---|---|---|
| `model.js` | 纯函数 `derive(data, state) → 结果` | 换成本题公式与派生量。不碰 DOM、不读时间、不随机 |
| `scene.js` | `render` / `tick` / `dispose` | `render` 里换成本题主对象；`tick` 只改会动的属性 |
| `app.js` | 状态、控件、讲解 | 补阶段、读数、讲解文本 |
| `data.json` | 页面数据 | 换成本题派生数据 |
| `demo.json` | 协议与契约 | 填 `scene.*` 与 `driver.*`，写 `checks` |

## 三条不能破的规则

1. **`tick` 不重建**。每帧只 `setAttribute`，结构变化才走 `render`。`tick` 里出现 `innerHTML` 或 `S2Svg.update` 就说明分层错了。
2. **`driver.axis` 是题目里的量**。写 `progress` / `frame` / `t` 会被 `audit_scene.py` 拒；写作时刻、剂量、价格、权重、半径都可以。
3. **`model.js` 要能被 Node 跑**。照 `examples/solar-shading/verify-model.mjs` 的写法，另写一份 `verify-model.mjs` + `model-verification.json` 对照值。

## 必须替换的占位

- `page.html` 的 `<!--TODO_DEMO ...-->` 注释：不清掉构建会直接报错。
- `model.js` 的线性响应、`scene.js` 的曲线与点：换成本题主对象。
- `demo.json` 的 `scene.fingerprint`、`grammar`、`driver`：不填 `audit_scene.py` 不通过。

## 别做的事

- 不要拿 `examples/solar-shading` 或 `examples/routing` 的图形、配色、对象名来改标题交付。那两个工程只示范分层与驱动循环。
- 不要把 `driver` 做成"进度条"：它应该是一个学生能说出物理含义的量。
