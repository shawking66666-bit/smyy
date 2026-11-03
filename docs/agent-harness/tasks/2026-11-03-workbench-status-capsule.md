# 顶部状态胶囊替换长进度条

Kind: Bounded

Status: IMPLEMENTED_WITH_VERIFICATION_LIMITS

用户已确认效果图并要求适配主题。复用现有 AgentStateBadge、workbenchAgent 实时状态机及 assistant-ui Tool Group 的折叠交互思路（https://www.assistant-ui.com/elements/tool-group）。不新增依赖、网络轮询或后端接口。

## 范围与验收

1. 顶部删除可见长步骤条，保留内部 step 索引供动画和会话恢复；局部生成器可重复生成外壳，不能手改生成物。
2. 胶囊显示当前活动/阶段与真实状态，展开显示当前任务、最近活动；不显示虚构百分比，不从文件存在推断审核通过。
3. 等待确认提供直达现有闸门的入口；保留原有取消操作、失败反馈；无数据如实显示待同步，切任务关闭弹层及清理旧活动记录。
4. 全部新样式引用项目主题令牌，青绿为主、暖金待办、错误色失败；支持键盘、点击外部关闭、Escape、移动窄屏、减少动态效果偏好。
5. 运行现有状态回归与生成幂等检查、全量测试和构建；使用实际 Vue 组件进行浏览器验证，记录通过与未通过项，不把静态验证算作联调。

## 实施

先核对真实数据与主题，再升级既有徽标、局部生成顶部模板，最后验证并记录。后端协议、计费、智能体定义和其余工作台布局不变。

## Evidence

| 验收项 | 实际证据 | 结果 |
| --- | --- | --- |
| 顶部替换与生成 | node scripts/port/build-port.mjs --workbench-status-only；tests/artifact-workbench-generation.test.mjs | 通过；PrototypeShell 仅删除 w-steps 容器，保留 AgentStateBadge；state.step 与动画映射未修改 |
| 真实状态 | tests/status-capsule.test.mjs 使用 compiler-sfc 编译实际 Vue 组件并执行 SSR，使用真实工作台状态机和台账 | 3/3 通过；无数据待同步、S5a 框架阶段、运行事件、确认停止旋转、异任务台账隔离、失败文案 |
| 状态机与生成回归 | node --test tests/artifact-workbench-generation.test.mjs tests/workbench-agent-state.test.mjs | 13/13 通过 |
| 主题与交互 | 检查组件全部新配色通过 c-* 令牌；确认入口调用现有右栏按钮；切任务关闭弹层、清理旧活动；保留取消处理器；Escape/焦点恢复/外部关闭/窄屏/减少动态效果均已实现 | 静态核查通过；浏览器交互未实测 |
| 构建 | npm run build，TEMP/TMP 指向项目 outputs/build-temp；outputs/status-capsule-build.log | vue-tsc 与 Vite 生产构建通过；系统默认临时目录首次报 Access denied，使用项目临时目录后通过 |
| 全量 | npm test；outputs/status-capsule-tests.log | 326/328 通过；两项与本轮前相同的失败为成果外壳幂等、Word 分段函数大括号，未扩大范围修复 |
| 浏览器 | scripts/port/probe-status-capsule.mjs；outputs/status-capsule-browser.log | Chrome/Edge 的 CDP Runtime.enable 超时，绕过该初始化后 Page.enable 同样超时；没有进入页面验证，未取得截图，不宣称视觉验收通过 |

新增浏览器探针会挂载实际组件，检查折叠/展开、主题色、确认直达、关闭焦点、Escape、390px 宽度和切任务，并输出截图；环境可用后可重跑。SSR 不能替代浏览器视觉与真实后端联调。

两轮自查：保留内部步骤与既有动画/会话恢复契约；去掉活动时长和技术计数的默认展示，将运行详情收进折叠区。无新增依赖、后端 API、计费与智能体定义改动；保留工作区其他并行改动，未推送或部署。
