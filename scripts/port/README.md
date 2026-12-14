# 原型生成与维护入口

两个入口均按脚本所在位置定位仓库，不按启动 cwd 或作者机器路径选择输出仓库。使用本项目已有 Node.js 环境，无新增依赖。

## 输入与分片

`source/数模演易原型v2.html` 是历史移植输入，2026-12-11 从工作区上级同名文件原样复制；上级原件保留。该输入不是当前站点全部业务逻辑的权威来源，不要用旧原型覆盖当前模块。

- 文件大小：1,936,549 字节。
- SHA256：`431825c32f4007ab0cd006eb19106d88b79e2e10157475e7fa0633e7b4c736f1`。
- source/.gitattributes 保留 HTML 原始字节，避免 Git 自动转换行尾。

从项目根执行：

```powershell
node scripts/port/split-prototype.mjs
```

默认读取仓库内快照，输出到本仓库 `.artifacts/port/split/`，不依赖系统临时目录或仓库上级文件。原有显式目录调用仍可用：

```powershell
node scripts/port/split-prototype.mjs .artifacts/port/custom-split
```

显式目录相对调用 cwd 解析；分片器只创建并写入自己的分片和索引，不递归清空目录。`index.json` 列出本轮有效分片，之前生成但未被索引引用的文件不会参与构建。应用脚本、动画分片仍执行原有拼回自检。

## 日常局部维护

下面参数均加在 `node scripts/port/build-port.mjs` 后。局部入口读取当前源码并应用对应变换，不需要先运行分片器；只执行本次功能对应的一项，不批量执行所有入口。

| 参数 | 维护源 | 修改的文件（相对 src/） |
|---|---|---|
| `--case-result-fallback-only` | case-result-fallback.mjs | legacy/prototype/detail/result.ts |
| `--conversation-recovery-only` | conversation-recovery.mjs | legacy/prototype/workbench/session.ts、chat.ts |
| `--task-lifecycle-only` | task-lifecycle.mjs | legacy/prototype/workbench/analysis.ts、session.ts、legacy/prototype/core.ts、views/PrototypeShell.vue |
| `--site-motion-only` | site-motion.mjs、detail-navigation.mjs | legacy/prototype/core.ts、home.ts、detail/index.ts |
| `--case-video-only` | case-video.mjs | views/PrototypeShell.vue、legacy/prototype/core.ts、detail/video.ts、detail/index.ts |
| `--case-original-only` | case-original.mjs | views/PrototypeShell.vue |
| `--home-case-sample-only` | home-case-sample.mjs | views/PrototypeShell.vue |
| `--member-payment-only` | member-payment.mjs | views/PrototypeShell.vue |
| `--home-invite-only` | home-invite.mjs | views/PrototypeShell.vue |
| `--animation-isolation-only` | animation-isolation.mjs | legacy/prototype/workbench/session.ts、channels.ts |
| `--task-switcher-only` | task-switcher.mjs | views/PrototypeShell.vue |
| `--workbench-status-only` | workbench-status.mjs | views/PrototypeShell.vue |
| `--artifact-workbench-only` | artifact-workbench.mjs | legacy/prototype/workbench/drawer.ts、analysis.ts |
| `--mine-library-only` | build-port.mjs 调用 mine-library.mjs | views/PrototypeShell.vue |
| `--navigation-only` | build-port.mjs 内的外壳组合变换、shell-startup.mjs、detail-navigation.mjs 等 | views/PrototypeShell.vue、legacy/prototype/core.ts |

表中省略路径前缀的文件与同一行前一个文件同目录，detail/ 文件位于 legacy/prototype/detail/。组件、样式和业务模块不在表中时，先检查它们的文件头、引用和当前功能规格，不能将整个 legacy 目录视为可再生成文件。

修改顺序：先修改对应维护源，再执行局部入口，检查实际 diff 与相关测试，最后重复执行并比对输出哈希确认幂等。若当前模块结构与变换锚点不符，应更新该功能的源变换，不用全量生成来绕过。

## 历史全量生成边界

全量入口消费 `.artifacts/port/split/`，也保留位置参数 `[splitDir]`。历史输出范围为：

| 输出 | 历史来源 | 当前边界 |
|---|---|---|
| src/styles/prototype.scss | style-0.css 与 build-port 内样式变换 | 当前样式含后续维护内容，不能保证完整再生 |
| src/legacy/prototype/core.ts | app 分片与 build-port 内桥接代码 | 当前是继续维护的运行模块，旧原型不能完整再生 |
| src/views/PrototypeShell.vue | region-shell.html 与 build-port 内模板和局部变换 | 日常通过上表局部入口更新 |
| public/cases/p3/anim-shots/*.png | app 中 ANIM_SHOT | 旧内置演示资源，不等于数据库案例正文 |
| public/cases/p3/anims/mod-*.html | anim 分片与 build-port 的页面包装 | 旧内置演示资源，不作为当前案例同步入口 |

保留现有“先收集、后比对、整体写入”的流程。存在差异时，全量入口会告警并跳过全部写入，退出码仍可能为 0；这不代表生成成功或当前站点可从旧原型完整重建。不将全量运行当日常验收，不执行 `--force`，不手改受局部生成器维护的输出。

路径回归：`node --test tests/port-paths.test.mjs`，通过真实子进程在隔离检出目录中验证路径定位、分片、重复执行和无关文件保留。
