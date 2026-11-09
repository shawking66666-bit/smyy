# 验证与交付记录

日期：2026-11-09。状态：代码实现与自动验证完成，等待本地扩展进程加载新 JAR 后进行浏览器验收。用户已授权实现，不部署 86，不调整案例可见范围。

## 验收证据

| 行为 | 证据 |
| --- | --- |
| PNG 原始字节、源代码、CSV/JSON/TXT 保存及分类 | `SmyySupportMaterialServiceTest` 实际临时目录复制；前端 `support-materials.test.mjs` |
| 保留原论文；重复来源更新；不同目录同名保留 | 服务测试逐项核对 JSON、文件路径及字节 |
| 清空沙箱后副本仍可用 | 服务测试先清空原工作区，再通过真实 resolver 读取案例材料 |
| 拒绝跨用户/穿越/缺失/非法分类/空选择 | 服务错误测试；验证不保存清单、不复制部分批次 |
| 数量、单文件、批次限制 | 51 个文件、21 MB 文件、4 个 17 MB 文件均拒绝 |
| 身份与现有编辑权限 | MockMvc 使用登录身份，忽略伪造 userId；实际权限切面拒绝缺少 case:update 的账号，服务未执行 |
| 保存失败清理 | 模拟数据库保存失败，删除本批新副本，保留已有文件 |
| 支撑材料三类展示、图片 URL、论文隔离、实际 ZIP | 前端执行真实渲染和 ZIP 生成，解压核对内容；下载失败中止 |
| 案例管理编辑后保留分类及重复保存身份 | 执行编辑还原与提交序列化，核对 category/path/sandboxSourceKey |

## 已执行检查

- `node --test tests/support-materials.test.mjs tests/artifact-flow.test.mjs`：26 项全部通过。
- `node node_modules/vue-tsc/bin/vue-tsc.js -b`：退出码 0。
- `node node_modules/vite/bin/vite.js build --outDir E:/agents-backend-smyy/local-data/build-check/support-materials-frontend`：构建成功。此目录仅做编译检查，不作为 86 发布包。
- 扩展后端完整 `mvn -B verify`：91 项通过，无失败、错误或跳过，Checkstyle 与 Spring Boot JAR 构建通过。为避免占用中的 JAR 被覆盖，在临时目录复制当前 pom/src/config 后执行。
- 验证 JAR 保留于 `E:\agents-backend-smyy\local-data\build-check\support-materials-backend\app.jar`，SHA256 `8bf08cd087b5efd4a97085e356d87b93a8be6cd233bcd7cf46129b393636b290`。
- 日志：`E:\smyy-agent-platform\docs\consolidation-20261105\support-materials-verify.log`、`support-materials-frontend-tests.log`、`support-materials-frontend-build.log`。

本次未重新跑前端完整测试集；此前已有失败基线，不将其描述为全量通过。没有向真实数据库保存测试材料，也没有执行迁移或服务器部署。当前运行中的扩展进程未重启，需要使用外置启动入口加 `-Build` 后才加载新接口。

## 复核

代码复核：复用现有工作区路径解析、案例目录、文件静态通道与权限切面；新增接口仅接受当前账号当前案例的路径和分类；使用现有结果 JSON，无数据库迁移。复制在整个批次预检后发生，失败及事务回滚清理新副本。

需求复核：有多选、分类、成功提示、实际副本、材料展示与下载；新增案例管理 file 分类及来源键透传，防止编辑回环丢失材料语义。案例缓存采用替换数组，触发已有 watcher；切换案例清除旧选择并作废旧列表响应。

已知边界：同来源重新保存产生的新副本替换清单引用，旧副本暂不删除；未做浏览器真实登录后的整链路点击验收；未做 86 部署验收。主后端、认证配置、外置 env 及 Jupyter 环境保持当前状态。

使用说明：`E:\smyy-agent-platform\docs\沙箱产物保存到支撑材料.md`。图片/代码/数据示例：`E:\smyy-agent-platform\examples\support-materials-demo.py`。
