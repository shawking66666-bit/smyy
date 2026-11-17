# p12 马赛克瓷砖选色问题 · 案例说明

一句话：用 CIELAB 色差把两幅图的 416 种真实颜色映射到 22 种瓷砖编号，再用最远点贪心给出新增 1–10 种颜色的方案，并按边际收益定出「补 4 种」的建议档位。

- 赛题：2021 国赛 A 题（案例库编号 `p12`）
- 数据：附件 1 的 22 色瓷砖表；附件 2 的 216 种颜色；附件 3 的 200 种颜色
- 依赖：Python 标准库，不需要 numpy / pandas

## 一、目录与文件

| 文件 | 作用 | 表单板块 |
|---|---|---|
| `guide/guide.html` | 实训指导书（五章骨架） | 实训指导书 |
| `animation/global.html` | 演示 01 · 全局分析 | 可视化演示 · 第 1 段 |
| `animation/problem1.html` | 演示 02 · 最近色匹配 | 可视化演示 · 第 2 段 |
| `animation/problem2.html` | 演示 03 · 贪心逐轮 | 可视化演示 · 第 3 段 |
| `animation/problem3.html` | 演示 04 · 边际收益 | 可视化演示 · 第 4 段 |
| `animation/conclusion.html` | 演示 05 · 结论 | 可视化演示 · 第 5 段 |
| `code/color_match.py` | 一键跑完三问的单文件版（数据库当前指向它） | 代码 · 全局 |
| `code/color_common.py` | 三问共享层：Lab 转换、ΔE、附件读取 | 代码 · 全局 |
| `code/01_数据与问题一_最近色匹配.py` | 数据核对 + 问题一 | 代码 · 问题一 |
| `code/02_问题二_贪心新增.py` | 贪心 1–10 轮 + 三种需求口径对照 | 代码 · 问题二 |
| `code/03_问题三_边际收益定档.py` | 边际下降、累计占比、建议档位 | 代码 · 问题三 |
| `result/result.html` | 成果页（摘要 / 对照 / 灵敏度 / 结论 / 附件） | 成果 · 论文 |
| `replay/p12_case-p12_replay_v2.html` | 复现页（5 步复盘、无输入区） | 复现 |

数据库字段对应：`guide_files_json`、`animation_segments_json`、`code_files_json`、`result_html`、`replay_file_name`。

## 二、方法与关键结果

| 项 | 结果 |
|---|---|
| 问题一 · 图像 1（216 色） | 平均 ΔE 25.73，最大 76.26（RGB 0,20,254） |
| 问题一 · 图像 2（200 色） | 平均 ΔE 23.73，最大 71.99（RGB 113,2,253） |
| 命中最多 | 11 号 (92,59,144)：51 次 / 38 次 |
| 问题二 · 前 4 轮新增 | (0,20,254)、(240,0,249)、(172,20,39)、(0,106,254) |
| 问题二 · 10 轮后 | 最大 ΔE 32.25，平均 17.16 |
| 问题三 · 建议 | 补 4 种，最大 ΔE 从 76.26 降到 39.18，累计降幅 37.08（占 84.2%） |

判定口径：问题三用「单轮下降 < 1.0 视为低收益，连续两轮低收益取前一轮」，阈值写在 `03` 的 `--low-gain` 参数里，可改。

## 三、怎么跑代码

三种运行方式（任选其一）：

1. **双击 `code\run_all.bat`** —— 自动按 01 → 02 → 03 顺序跑完，产物落 `code\output\`。默认读 `..\attachments`，也可以 `run_all.bat <附件目录>` 传入其他位置。
2. **VSCode 按 F5** —— `.vscode/launch.json` 里已配好四个入口（01 / 02 / 03 / 一键全流程），参数已带好，选一个直接跑。这份配置是本机开发用的，commit 时建议排除。
3. **命令行**（`--data-dir` 必填）：

```bat
cd smyy\public\cases\p12\code

python 01_数据与问题一_最近色匹配.py --data-dir ..\attachments --write-results --out-dir output
python 02_问题二_贪心新增.py --data-dir ..\attachments --write-results --out-dir output
python 03_问题三_边际收益定档.py --rounds output\problem2_rounds.csv --write-results --out-dir output

:: 或单文件一键跑三问
python color_match.py --data-dir ..\attachments --write-results --out-dir output
```

注意直接在编辑器里点「运行」按钮是不带参数的，`--data-dir` 必填所以会报错——这是预期行为，不是 bug。

**附件**：附件 2 / 附件 3 的 txt 已放在 `p12\attachments\`，来源是赛题包 `华中杯历届赛题和优秀作品\十三届\A题 马赛克瓷砖选色问题\A题附件`。`--data-dir` 必填，指向附件目录即可：

```bat
python 01_数据与问题一_最近色匹配.py --data-dir ..\attachments --write-results --out-dir output
```

脚本先按文件名找附件 2/3，找不到再按行数（216 / 200）兜底。平台「题目附件」板块上传同样的 txt 后，沙箱运行代码时会从 `<编号>\attachments\` 读到它们。

产物：

| 文件 | 内容 |
|---|---|
| `result1.txt` / `result2.txt` | 两列「序号,瓷砖颜色编号」，行序与附件一致 |
| `problem1_detail.csv` | 逐色明细：图像、序号、RGB、编号、色差 |
| `problem2_rounds.csv` | 逐轮：新增 RGB、最大 ΔE、平均 ΔE、本轮下降 |
| `problem2_compare.csv` | 三种需求口径（合并 / 图像 1 / 图像 2）的对照 |
| `problem3_decision.csv` | 边际下降、累计占比、建议档位 |

## 四、提交到案例库（表单）

1. 案例管理 → 找到 `p12` → **编辑**。别点「新建」，新建会自动分配 `p15`。
2. 可视化演示：点 4 次「＋ 添加问题章节」，凑满 5 段，标题依次填「全局分析 / 问题一 / 问题二 / 问题三 / 结论」，文件选上表对应的 5 个 HTML。
3. 代码：按 4 组上传——全局放 `color_common.py` + `color_match.py`，问题一/二/三各放对应脚本。
4. 成果选 `result.html`，复现选 `p12_case-p12_replay_v2.html`。
5. 保存后刷新，详情页应出现 5 个演示 tab。

命名规则：表单保存时会把每段文件重命名为 `<key>.html`，即 `global.html`、`problem1.html`、`problem2.html`、`problem3.html`、`problem4.html`。所以第 5 段「结论」在服务器上叫 `problem4.html`，和本目录的 `conclusion.html` 内容相同，属于正常现象。

## 五、边界与已知问题

- 色差用 CIE76，不是 CIEDE2000。换公式后少数边界颜色编号会变，本案例没有做逐条定量对照，只能作为灵敏度讨论。
- 贪心是 k-center 的近似解，不保证全局最优；每轮结果可追溯，但不是「最优方案」。
- 结论只针对两幅图实际出现的 416 种颜色，不代表对全部 1677 万种真彩色最优。
- 附件 2 / 附件 3 的原始 txt 不在本目录，需要从赛题包取。

## 六、Git 说明

`public/cases/p12/` 是**新增目录**，在 `git status` 里显示为 `??`，上游 `pull` 不会冲突，除非公司仓库也新增了同名的 `p12/` 文件。

真正需要留意的是已经被跟踪、且本地有改动（`M`）的文件，例如 `public/cases/p1/...`、`p8/...`、`p10/...`、`p11/...`。这些文件如果上游也改了，`git pull` 会冲突；建议提交前先 `git pull --rebase`，或只把本目录推到个人 `github` 远端。
