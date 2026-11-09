# 实施与验收记录 · 2026-11-05

以下保留首轮 P0–P1a 历史记录。**当前状态及 P1b–P2 的实际证据以 [后续阶段验收记录](verification-p1b-p2.md) 为准**。

整体状态 IMPLEMENTING。当前交付 P0、P1a 与只读目录入口；M1/M2/M3/M4 均未宣称整体通过。

## 本轮实际变更

- 实现 Skill 内新增 explanation-v1 基础 schema（公共、全局、小问、全景内容、参数内容）、两项 planned 注册元数据、四个有效教学配置、一个无效焦点样例、两份来源 Markdown。
- 新增 explanation_catalog.py 与 modules/explanation_contract.py：精确筛选、精确版本详情、JSON 返回、离线 schema bundle、入口结构与引用预检。仅依赖标准库；schema 解释器只支持随包契约使用的关键字，不作为通用 JSON Schema 服务。
- render_animation.py 在题面/facts/清洗/补齐之前检查显式协议；新版尚未实现时明确拒绝，未知协议也不回退。保留旧生成流程与自测规则。
- check_animation.py 识别显式新协议质量报告并 FAIL，不套旧规则放行。同步总控、子智能体与三份 Skill 的阶段状态说明。

未改数据库、后端、Vue 页面、旧 HTML/motion 源码、C 题成品或运行态。任务执行期间另有 `src/utils/analysis/artifact/render.ts`、`src/utils/analysis/documentPreview.ts` 和文档预览任务文件出现修改，非本轮变更，已保留。

## 证据

本地解释器为 Codex runtime 的 dependencies/python/python.exe；平台调用仍沿用 `<RUN>`，不把该本机绝对路径写入 Skill。

| 条件 | 实际验证 | 结果 |
|---|---|---|
| AC1 两 schema/注册版本与详情 | Python 测试直接读取全部注册样例、调用 template_detail、检查 schema bundle，未知 latest 拒绝 | 通过 |
| AC2 跨内容与入口错误 | 两领域四样例；完整/单幕分开；来源、焦点、对象关系、容量、重复 ID、数值范围、未知计算、代码字段、结果缺证据的实际 validator 用例 | 通过 |
| AC3 查询详情 CLI | 子进程运行真实 explanation_catalog.py，检查 JSON、空候选、未知 ID、缺文件 INPUT_ACCESS_ERROR 与退出码 | 通过 |
| AC4 新旧分流 | 新/未知协议 × 正常/自测，给不可读题面，确认 JSON 非零且无输出目录，证明先于旧题面解析；新版质量报告不得借 deterministic 放行 | 通过 |
| AC4 旧链路回归 | `-m unittest discover -s tests -p '*_test.py'`（使用上述本地解释器） | 22/22 通过，含原动画回归与新增14项 |
| 前端相关回归 | `node --test tests/animation-task-isolation.test.mjs tests/animation-slider-labels.test.mjs` | 12/12 通过 |
| 全量 Node | `npm test`；随后 `node --test --test-reporter=spec tests/*.test.mjs` 保存详细输出 | 388项，376通过、12失败，未宣称全量绿灯 |
| AC5 调用说明一致性 | 人工复核 S2、子智能体、三个 Skills 与库 README；均写 planned、不启用默认生成与未部署 | 通过文档复核，真实执行未测 |
| 静态差异 | `git diff --check` | 通过；仅有 Git 提示未来 LF→CRLF，不是错误 |

全量失败位置：achievement-library.test.mjs 9项（例如82行 6≠4、91行 main-a≠题名，以及保存/删除断言），gate-resume-follow.test.mjs 2项（312行提示文案断言、382行闸门守望），word-export.test.mjs 1项（123行分段函数大括号）。没有运行改前基线，不能据此断言全是既有失败；这些实现不在本轮修改范围，不顺手修复。完整日志为同目录 node-test.log（本地测试输出，受仓库日志忽略规则管理）。

本轮没有修改 Vue 或构建资源，没有运行前端构建；没有生成新版 HTML，不做浏览器截图或交互通过声明。

## 两轮审阅

代码质量：目录/预检不引入依赖；资源定位与 cwd 无关；入口校验后内部消费确定类型；不抽取旧播放器形成空平台；显式协议失败不产生部分生成物。修正 JSON Schema 数字常量 0 与 0.0 的等价处理并补实际回归。

需求覆盖：区分 full 与 scene-demo、planned 与可渲染、结构预检与实际来源审核、目录运行与真实智能体闭环。完整动作/状态/外部数组绑定仍留 P1b，不提前勾选 M1；没有实现渲染，M2 不通过。

## 后续接续点

先完成 P1b（动作、状态绑定、动态反馈与 inputs schema），再 P2b。按照计划，P3 两模板真实智能体闭环通过后才能扩目录。实际平台注入、资源可见、离线页面、1440/768/390视觉、键盘、低动效、预览下载和交接、用户理解测试均未测；运行态未同步/部署。
