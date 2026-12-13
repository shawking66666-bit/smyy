# 进度与证据

READY_TO_SHIP：2026-12-10 本地实现与检查完成，未部署。

| 验收 | 证据 | 结果 |
| --- | --- | --- |
| 1 单按钮、附件、键盘、手机与动画 | `node scripts/verify/chat-queue-reconnect-browser.mjs` | desktop 20、mobile 20、reduced 21 项通过 |
| 2 忙时不停止、长流未结束也可追加 | 同一脚本使用真实组件、桥接及队列实现，远端 HTTP 和模型响应在边界模拟 | 只 enqueue，原直发 Promise 保持未完成时追加消息仍提交成功 |
| 3 队列重新挂载、编辑取消、上传 | 同一浏览器脚本 | 重新读取服务端快照，编辑/取消命令、真实上传引用通过 |
| 4 修订、未知提交、作用域 | `node --test tests/server-input-queue.test.mjs` 及浏览器 | 3 项控制器测试；同 commandId 跨控制器重建核对、陈旧修订、拒绝与销毁检查通过 |
| 5 重连与既有行为 | `node --test tests/server-input-queue.test.mjs tests/message-outbox.test.mjs tests/chat-enter.test.mjs tests/conversation-recovery.test.mjs tests/session-probe.test.mjs tests/follow-policy.test.mjs` | 合计 52/52；浏览器重连成功/失败保留草稿、不发新命令 |
| 类型与构建 | `npm run build`，TEMP/TMP 使用项目 `.tmp` | Python 资源检查、vue-tsc 与 Vite 通过；现有 Sass legacy API 警告 |
| 改动边界 | `git diff --check`；外部平台 `git status --porcelain` | 差异检查通过，外部后端工作区无改动 |

证据位于 `.artifacts/verify/chat-queue-reconnect-20261210/`：`browser-production.log`、`regression-production.log`、`build-production.log` 及三种尺寸截图。

两轮复核：代码复核确认首次直发在受理后释放本地发送通道，避免整个流阻塞后续入队；需求复核确认只修改 SMYY，对齐忙时排队而不是即时注入。人工查看手机截图确认输入区按钮和重连入口可见、无横向溢出。

未联调真实登录的智能体长任务；未验证实际关页后的服务端自动排水，后端语义依据现有源码。未上传的文件与尚未发送文本仍按原页面生命周期管理。暂停调用原 interrupt 接口，不承诺原任务可原地继续；服务端原有自动队列策略保持不变。
