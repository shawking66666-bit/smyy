# 路径修复与双环境部署核对

## Status

`DONE`

## Kind

`Bounded`

## Goal

修复上轮确认的失效路径，兼容 245 和 86 两个环境；提供可核对的上传和案例目录要求，不直接发布或修改服务器。

## In Scope

- 同步脚本使用当前仓库或显式内容根，清单作为明确输入，支持 dry-run。
- 环境模板补齐业务后端分流；后端内容根去掉固定 Windows 盘符，保留已有环境变量覆盖。
- 浏览器脚本共享可配置路径入口；探针输出留在项目 .artifacts。
- 退役依赖已删除源码的旧测试、删除无调用者且引用已删除文件的种子加载函数。
- 修正文档失效引用，补齐两种部署的路径要求。
- 真实本地下载/目录回归、浏览器启动、前后端相关测试、构建资源检查和远程只读探测。

## Out of Scope

不改接口、数据库、登录或页面交互；不覆盖环境密钥、远程案例目录或服务器配置，不部署，不运行删除会话或请求模型的探针。

## Acceptance Criteria

1. 案例同步从其他 cwd 执行仍写入当前检出目录；指定 root/source/refs 有效；无清单时给出用法，失败返回非零。
2. 浏览器路径可由环境变量覆盖，已有本机浏览器仍可用；Playwright 优先当前项目或显式配置，Codex 宿主作为可选兼容来源，不再固定用户名。
3. 旧失效脚本先备份再退役；六条文档引用保留历史说明，不补造不存在的任务文件。
4. 后端显式内容根优先级不变；缺省不含固定盘符，测试验证相对/绝对路径与配置绑定。
5. 245 与 86 的部署文档说明 dist、反向代理、持久案例内容根与环境变量作用；已有环境文件和部署不变。
6. 相关测试、全量前端回归和构建有真实记录；说明未验证或受环境阻碍之处。

## Plan

1. 记录两仓库当前改动和哈希，保留第二轮未提交内容。
2. 修复路径入口、环境模板与已确认的失效引用。
3. 编写部署说明并核对生产构建和代表性资源。
4. 回归和检查边界，记录结果后交付。

## Progress

- [x] 用户确认两个环境都要兼容。
- [x] 路径修复。
- [x] 双环境部署说明。
- [x] 验证与交付。

## Evidence

证据与退役脚本备份放 `.artifacts/path-portability-20261211/`，完成后补齐结果。

| 检查 | 命令或方式 | 结果 |
|---|---|---|
| 同步与目录回归 | node --test tests/path-portability.test.mjs | 2/2 通过，含真实本地 HTTP 下载、中文编码、指定目录、跳过/覆盖、dry-run 不写入、清单越界拒绝、HTTP 404 非零退出；paths-test.log |
| 前端全量回归 | pnpm test | 720 项：719 通过、1 跳过、0 失败；node-test.log |
| 前端构建 | pnpm build | Python 包检查、vue-tsc、Vite 通过；build.log |
| 后端相关测试 | mvn -B -Dtest=SmyyCaseContentPropertiesTest,SmyyCaseFileControllerTest test | Checkstyle、编译及 6 项相关测试通过，无失败/跳过；backend-test.log |
| 脚本语法 | node --check 对修改脚本及新入口 | 通过，覆盖 75 个脚本 |
| 浏览器工具入口 | loadPlaywright + browserExecutable，真实启动 Chrome 并打开 data 页面后关闭 | 通过；能解析现有宿主工具、找到浏览器并执行页面操作 |
| 完整首页样例探针 | node scripts/verify/home-case-sample-browser.mjs | 未通过：本地 Vite 页面 goto 在 30 秒加载期限内未完成。修正输出目录与 HTML URL 后，Chrome 和沙箱外 Edge 仍超时；诊断中多项 src 模块/样式请求未结束，不属于已证明的 404；browser.log、browser-edge-unrestricted.log。未延长时限或删除断言，不作为业务验收通过 |
| 本地发布资源 | node scripts/verify/deployment-paths.mjs | 新构建 dist 的 21 项必要资源及 index 本地引用通过 |
| 245 已部署站点 | node scripts/verify/deployment-paths.mjs http://192.168.1.245:8081/ | 案例 JSON/items、持久案例封面、品牌、Python worker/WASM、样例清单、PDF cmap 均通过；deploy-245.log |
| 86 已部署站点 | node scripts/verify/deployment-paths.mjs https://smyy.tipdm.cn/ | 同上，通过；deploy-86.log |
| 保护边界 | protected-files.json 对比当前 SHA256 | 1261 个 src/agent/public 文件中，仅删除 src/data/outsourcedCaseSeeds.ts 无调用者的旧种子加载函数；案例正文、智能体及其他业务源码不变 |
| 文档与差异 | 本地 Markdown 链接检查、git diff --check | 19 份稳定文档无失效本地链接；六条历史引用改为保留说明。差异检查通过 |

已有第二轮生成器改动保留，未覆盖。路径共用入口接入 68 个浏览器脚本，其中 14 个 Playwright 探针不再写死用户名，11 个仓外输出目录改为项目内对应探针目录；原 .tmpaudit 中的 5 个探针输出和访问 URL 同步改为 .artifacts/verify。原有 CHROME_PATH、SMYY_PROBE_BROWSER 和 SMYY_OUT_DIR 覆盖继续有效，新增统一的 SMYY_BROWSER_PATH、SMYY_PLAYWRIGHT_MODULE。

旧 test-builtin-code.mjs 已在移除前备份，SHA256：`7ceb4605caeaa636d135e6a5b3adc1153324ccfe45089a4de0c6bbed29da2814`。不再保留指向另一工程 TypeScript 依赖的候选路径，使用当前项目安装。

最终导入扫描还发现动画探针 --e-phase2 分支引用历史重构 09aaa4e 已删除的模块。保留非零失败语义，改为启动浏览器前明确提示旧 puzzle-v1 校验已退役，移除不存在的动态导入；不将该旧检查静默跳过或伪装为通过。新增断言验证该行为，其余现存动画检查不变。

后端只修改 application.yml 的缺省内容根和 README，并添加配置绑定回归，未改 Java 业务实现。显式配置根目录和现有远程服务均未调整。部署前必须确认每个环境实际内容根；此前依赖旧 D 盘默认的服务，需要先将该原路径显式配置再更新 JAR。

## Decisions

保留已使用的 Node、浏览器探针和 Maven 流程，不引入测试框架或部署平台。服务器的案例内容根使用本环境真实绝对路径并保持持久化，不能用开发电脑路径或前端 dist 替代。

## Follow-ups

服务器真实配置、服务重启与完整登录/智能体链路验收不在本次授权的本地修复内。

完整首页样例浏览器探针的本地 Vite 加载超时尚未解决，需单独核对开发服务首轮模块转换/请求完成情况。当前没有据此修改业务源码，也不把两个站点的只读静态探测等同于本次变更已部署或完整功能验收。
