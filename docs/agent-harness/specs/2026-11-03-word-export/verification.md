# 第二阶段验证记录

## 结果

| 项目 | 实际验证 | 结论 |
|---|---|---|
| AC1 下载 | 实际 artifactDownload/exportDocLocal，经 HTTP 适配读取子会话原稿及图片，解包下载 Blob；DOCX/PDF 原字节比较 | 离线通过，未访问远端 |
| AC2 公式 | 原生分数、根号、上下标、矩阵、可伸缩括号及公式编号；未知指令/未闭合数学块失败；真实 Word 识别 5 个 OMath | 通过功能样本；不猜测代码围栏中的公式 |
| AC3 图片 | PNG 字节及媒体关系、缓存与唯一绘图 ID、子会话路径、中文名、缺图/非法格式失败；真实 Word 识别 1 张图片 | 通过；目前支持 PNG/JPEG |
| AC4 模板 | 实际 Word 后台只读打开并导出 PDF；样本两页，题目/摘要/关键词在第一页，正文第二页；目视确认图/表/公式/列表 | 样本通过，不保证任意源稿摘要一页 |
| AC5 边界 | 原件 SHA256 对照第一阶段基线，SEM 保留 24 表；未修改 agent、后端、远端及原稿 | 通过，未重新核验数学结果 |
| 相关测试 | node --test tests/word-export.test.mjs tests/paper-sources.test.mjs | 13/13 通过 |
| 全量测试 | npm test | 315/316，唯一既有 CRLF 失败见下 |
| 构建 | npm run build，TEMP/TMP 指向项目 .artifacts/verify/word-export/temp | Python 检查、vue-tsc、Vite 通过；原有 Sass/大 chunk 提示仍在 |
| 差异 | git diff --check | 通过，仅换行提示 |

## Word 与 SEM 实测

scripts/verify/word-export.mjs 调用实际浏览器导出器，scripts/verify/render-word-export.ps1 用独立不可见 Word 实例只读打开测试文件并转 PDF，最后仅关闭自身文档/实例。首次沙箱 COM 启动失败，宿主权限下成功；没有接管用户 WPS，也没有修改原件。

SEM 转换稿 33 页：摘要标题第 1 页，关键词第 2 页，问题重述第 3 页，附录 A 第 29 页。1–2 页含题目、原有流程信息及摘要，3–28 页包含正文/声明/文献，29–33 页为附录。不能把 33 页说成全是正文，也不能宣称旧摘要已满足一页。源稿没有图片及显式数学块，转换后仍无图片/原生公式；新 agent 规则生成对应内容后才能利用这些能力。转换器不删除原稿数字、章节或状态标签来减少页数。

功能样本两页已目视检查；SEM 33 页经缩略总览，另详看首页及公式/表格相关页面，属于兼容性检查，不是逐页投稿排版验收。Poppler 有 Symbol/ArialUnicode display font 提示，抽查的中文与公式实际可见；不同设备字体仍可能影响分页。

实际发现矩阵括号未随高度拉伸，已增加 @xmldom/xmldom 0.9.12（MIT），在独立适配层将配对数学括号转换为 OMML delimiter，再次 Word 渲染确认修复。未修改转换库源码。Temml、mathml2omml、xmldom 的 notice/许可证位于 public/third-party/word-export。转换组件延迟加载，独立 chunk 约 417 kB，gzip 约 149 kB。

## 全量测试既有失败

“成果外壳生成保持幂等”失败不涉及本轮模块。未改 scripts/port/mine-library.mjs、src/views/PrototypeShell.vue。实测 HEAD 生成器对 HEAD 文本幂等为 true；工作区外壳统一换行后与 HEAD 相等；工作区 CRLF 时幂等 false，统一为 LF 后 true。未为本次任务修改用户要求回退的账户/成果模块，也没有把失败写成全量通过。

## 证据与未验证事项

证据位于 .artifacts/verify/word-export/：targeted-tests.log、tests.log、build.log，以及 samples/word-render.json、structure.json、DOCX/PDF/PNG。格式测试图明确标为 SYNTHETIC，不进入任何真实论文结果。

真实登录浏览器的下载与后端鉴权尚未联调，未部署。下一步以真实任务生成符合新规则的源稿，检查摘要压缩、解释图证据和下载；不能以静态测试、Word 样本或格式转换代替智能体运行和数学正确性验收。
