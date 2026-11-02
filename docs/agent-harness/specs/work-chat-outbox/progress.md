# Progress and Evidence

Status: READY_TO_SHIP (本地前端代码与夹具验证完成，未部署)

## 变更
主工作台 /work 的 Vue 输入组件、串行 outbox、既有 askAgent 的可选取消/受理回调、附件请求取消信号。
后端、数据库、智能体定义、沙箱工作台和用户已有 DemoBackupPanel/demoBackup/task-identity 改动未调整。

## Acceptance Trace
| AC | Evidence | Result |
|---|---|---|
| AC1 自由输入与键盘 | CDP 输入框可用、IME Enter 与 Shift+Enter 不发送 | pass |
| AC2 文件输入 | CDP 选择、拖拽、粘贴图片、仅附件控制器用例 | pass |
| AC3 上传及重试 | 控制器部分上传失败复用成功文件；CDP 失败不发正文与手动重试 | pass |
| AC4 FIFO 编辑取消 | 控制器串行/取消 readiness；CDP 忙时两条排队与编辑取消 | pass |
| AC5 停止 | CDP 停止失败不抢发、成功后优先发送、实际流未关闭时停止与手动续队列 | pass with fixture API |
| AC6 确认与受理 | 控制器 gate 排队、受理后失败不重发；入口读 live/registered pending IDs | pass |
| AC7 生命周期 | 控制器销毁后不发旧消息；CDP 切任务清队列；账号/路由监听接线复核 | pass |
| AC8 样式交互 | 桌面及 390px 手机截图已逐张检查；TransitionGroup、按钮反馈、reduce-motion | pass |

## Commands
- node --test tests/message-outbox.test.mjs: 11/11 pass
- npm test: 260/260 pass
- npm run build: pass (TEMP/TMP 使用项目内 outputs/.build-tmp)
- node scripts/port/probe-chat-outbox.mjs http://127.0.0.1:5197: 18 checks pass (浏览器 fetch 夹具，不访问真实后端/模型)
- git diff --check: pass

首轮 build 被 Windows 系统临时目录的 esbuild 清理权限错误打断；改用项目内临时目录后成功。Chrome 探针 Runtime.enable 超时，换为 Edge CDP 后通过。
截图与浏览器请求证据：outputs/work-chat-outbox/。构建和测试日志：outputs/work-chat-build.log、outputs/work-chat-tests.log。

## Review
1. 代码质量：复用现有网络与渲染入口；无新依赖；未手改生成 core.ts；不自动重发不确定请求；取消信号沿入口传递。
2. 需求覆盖：逐条核对 spec 的 AC1-AC8；本次主工作台入口已验证；待确认不代答；前端队列仅本页有效。

## Limits
- 未用真实账号/模型验证后端中断收敛、附件内容读取、真实 HITL 全链路。
- 本地队列和草稿文件切任务/账号/路由、刷新或关闭页面后不保留，界面已明确说明。
- 停止不撤销已经完成的工具动作。
- 手机输入区为既有本地演示浮钮保留左侧空间；未修改用户正在编辑的浮钮组件。
