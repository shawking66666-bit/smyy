# public/cases/ —— 案例内容根（DB 只存路径）

这里是**外包案例内容的唯一存储根**。数据库 `tjdc_outsourced_cases` 只保存**相对本目录的路径**，
正文（指导书 / 可视化演示 / 题目附件 / 代码 / 成果 / 复现）全部落在磁盘上，
由后端读取后按原字段形状回填给前端。

> ⚠ 部署时这个目录应该在**服务器**上（`TJDC_CASE_CONTENT_ROOT`），不要在本地和服务器各存一份：
> DB 里只有相对路径，谁写谁那边有，两份就会「公网传的本地看不到、本地传的覆盖公网」。

## 目录约定（2026-10-26 更新）

```
public/cases/<protoId>/
├── guide/           实训指导书（可多份，HTML/MD/TXT）
├── animation/       可视化演示，每段一个 HTML（global.html / problem1.html …）
├── attachments/     题目附件 —— 沙箱运行时的输入（数据表 / PDF 说明 / 压缩包）
├── code/            解答代码，按题分组
│   ├── global/      全局 / 数据预处理，可多份
│   ├── problem1/    问题一，可多份
│   ├── problem2/    问题二，可多份
│   └── …
├── sandbox/         服务器端运行工作区 —— 代码输出落这里，也可作为下一步的输入
├── result/          成果（多份，按分类再分子目录）
│   ├── paper/       论文（PDF / HTML / TXT / MD / DOCX）
│   ├── table/       表格成果（XLSX / XLS / CSV）
│   ├── code/        代码成果
│   ├── image/       图片成果
│   └── data/        数据文件
├── cover/           首页封面（cover.jpg，900×600 缩略图；管理员上传或生图模型生成的也落这里）
└── replay/          复现（单份 HTML）
```

DB 里存的相对路径示例：`p3/code/problem1/main.py`、`p3/attachments/附件1.xlsx`。

### 封面图约定（2026-10-26）

- **图跟着案例走**：每张封面落在 `<protoId>/cover/cover.jpg`，不再散放在 `public/hero-assets/`。
- 首页卡片（含轮播）直接按静态路径 `/cases/<protoId>/cover/cover.jpg` 取图，**不经过后端**，
  也不依赖任何生图接口，因此本地开发和生产表现一致。
- 尺寸统一 **900×600（3:2）JPEG q88 progressive**，单张约 40–100 KB。
  原图是 1536×1024 PNG（~1.6 MB/张），11 张共 17.8 MB，当 296 px 宽的卡片封面太重。
- 原始 PNG 仍留在 `public/hero-assets/*-cover-v1.png` 作再压缩 / 重新裁切的源，
  代码已不再引用它们，删掉不影响页面。
- 管理员上传的新封面走 `cover_image` 列（相对路径 `p8/cover/xxx.png` 或绝对 URL），
  优先级高于静态图；没有库封面时才回落到 `cover.jpg`。

**文件名一律保留上传时的原名**（2026-10-26 起取消自动重命名）。
以前每次保存都会把文件改成 `<protoId>_<slug>_<板块>_<序号>_v<版本>.ext`，
版本号一涨整批文件换名，目录里同时躺着 v13/v15/v16/v18 好几代，谁也认不出哪个是什么。
同名再次上传即覆盖（等于「替换」语义）。动画按段固定命名为 `global.html` / `problem1.html`。

## DB 列语义

| 列 | 存什么 |
|---|---|
| `guide_file_name` / `animation_file_name` / `code_file_name` / `result_file_name` / `replay_file_name` | 该板块**主文件**的相对路径（新数据多为 NULL，正文由下面的集合列承载） |
| `guide_files_json` / `code_files_json` / `result_files_json` | `[{"name":原名,"path":相对路径,"order","step","category","kind"}]` |
| `animation_segments_json` | `[{"key","label","fileName","path"}]` |
| `attachment_files_json` | `[{"name","path","url","size","kind"}]` — 题目附件（2026-10-26 新增） |
| `cover_image` | 封面：相对路径 `p8/cover/cover.png` 或站内绝对路径 `/cases/p8/cover/cover.jpg`（2026-10-26 新增） |
| `summary` | 首页卡片简介（500 字内，管理端必填；2026-10-26 起存量 11 条已回填） |
| `guide_html` / `animation_html` / `code_text` / `result_html` / `replay_html` | **废弃**，一律为 NULL（内容已落盘） |

> 2026-10-26 起，只要板块的文件集合有内容，就不再额外生成「重命名的主文件」——
> 同一个文件不会再在目录里出现两遍。渲染一律走 `*_files_json`。

## 后端与前端接线

- 后端 `TjdcCaseContentResolver` 按路径读文件，拼回 `guideHtml` / `animationSegmentsJson` 等
  **内容字段**，前端契约与改造前完全一致。
- 静态路由 `/case-files/**` → 本目录（`WebConfig.addResourceHandlers`，免 JWT）；
  Vite 侧同名代理转发。
- 管理端【案例管理】上传 / 替换板块时，后端把内容写到 `<protoId>/<板块>/`，DB 只更新路径。
- 新建案例时后端会铺一遍目录骨架（含 `attachments/` 与 `sandbox/`），
  即使某个板块暂时没文件，目录结构也是齐的。

## 新增一个案例

在管理端【案例管理】新建即可：后端会按 `p<编号>/<板块>/<文件名>` 落盘并写路径，
无需手工在本目录建文件。编号由后端按「现有最大编号 + 1」分配。

## 已废弃

`p1/anims/`、`p2/anims/`、`p5/anims/`、`p5/anim-shots/`、`p3/anims/`、`p3/anim-shots/`、
`p3/microgrid-replay.html` 是改造前的**内置兜底演示**，仅当库中**没有**该题记录时才会被
`core.ts` 的内置渲染分支使用。8 个案例现在都有库记录，兜底分支不可达，相关文件已删除。
`core.ts` 里指向它们的常量（`ANIM_SHOT` / `ANIM_SHOT_E` / `ANIM_PREFIX_CUR` 等）保留未动。
