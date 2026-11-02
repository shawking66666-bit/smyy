# 完整成果收录与删除

Kind: Feature
Status: DATABASE_DEPLOYED（V88 已应用业务库，前后端代码未部署）

授权：用户要求增加删除，仅完整生成到论文的任务计入我的成果；允许改业务后端，禁止修改智能体后端；数据库变更需告知。
已告知：业务库新增用户成果删除记录表，提供 Flyway 脚本，不执行远端迁移。

范围：前端读取现有智能体产物判定完成；业务服务持久化删除标记；原卡片风格及四类内容保留。
删除语义：仅从当前用户成果库移除，不清除工作台或智能体文件；刷新/换浏览器不重新出现。

验收：
1. 仅根 state.json 标记 DELIVERED、同 case 下分析/动画/代码/正式论文实际非空且 qa_paper.json PASS 的成果收录；PARTIAL、只有阶段进度、缺件和读取失败均不收录。不同 case 的文件不可拼成完整成果。
2. 不调用智能体写接口；不修改其源码/配置/数据库。
3. 删除必须确认，取消无请求；业务保存成功才移除卡片；失败保留并显示重试提示。
4. 删除记录绑定业务 JWT 用户、agentId、sessionId；账号隔离、刷新恢复；业务接口不可用时不回退为忽略删除记录。
5. 新增业务迁移只创建 smyy_achievement_deletions，不改旧表，不对现有库执行。
6. 真实判定及删除逻辑测试、前端构建、业务 Maven 测试/Checkstyle、浏览器验证并记录限制。

计划：契约核实 → 业务删除 API/迁移 → 完整成果判定与确认删除 → 测试/构建/浏览器 → 双重审查。
存储边界：保留原后端文件为真相源；删除记录不复制正文。不加入版本归档或物理清理。

## 证据及审查

- `npm test`：282/282；完成门禁覆盖 PARTIAL/BLOCKED/FAILED/仅 COMPLETED、各类缺件、空论文、QA 失败/阻断、不同赛题混用、较新未完成状态覆盖旧交付状态、非法 JSON、读取失败；删除覆盖业务通道 token、刷新恢复、失败保留及账号切换。
- `npm run build`：vue-tsc 与 Vite 通过（使用项目内 TEMP/TMP）。
- 业务 `mvn -o -s target/work-records-settings.xml -Dmaven.repo.local=C:/Users/ASUS/.m2/repository -Dmaven.compiler.useIncrementalCompilation=false test`：7/7，Checkstyle 通过。初次受限环境遇到 Maven 默认本地目录/缓存 jar 访问限制；权限外运行测试成功，未启动服务或连接数据库。
- 浏览器探针：15 项通过，新增删除确认、取消不请求、成功移除、刷新不复活；截图 `delete-confirm.png` 已打开核对，手机布局无横向溢出。
- 前后端 `git diff --check`：通过。
- 需求审查：只收完整交付；原样式保留；确认后删除业务记录；后端从 JWT 取 owner；智能体 API 全部 GET，无智能体源码、配置、数据库写入。
- 质量审查：只复用 Vue/Element Plus、现有 HTTP 客户端、JPA/Flyway/JWT，不增加依赖或工具；判定在 JSON 入口归一化；业务删除标记为唯一持久真相，不用 localStorage 冒充持久删除。
- 数据库：仅新增 V88，未执行迁移；实际数据库 schema/JPA 启动验证和真实认证端到端流程未验证。后端测试使用持久层替身，浏览器接口为模拟响应。

部署前置：升级 `agents-backend-smyy` 并按现有 Flyway 流程应用 V88 到业务库。开启 Flyway 的服务启动会自动执行新增迁移；此次未重启服务。前端按现有 `/api/smyy/**` 业务代理路由请求新接口；未部署接口时会如实显示读取错误，避免重现已删除成果。

## 用户授权后的数据库部署

2026-10-30 用户明确同意部署数据库。现场只读核实目标 agents_backend_smyy，V86/V87 已被线上业务迁移占用，当前本地缺少其原始文件。本次脚本从 V86 改名为 V88 并仅执行此条，成功创建 smyy_achievement_deletions；Flyway checksum=2080953057，success=true。
表结构及唯一约束已核对，原 14 条历史台账逐条比对未变，现共 15 条；智能体库未操作。实际数据库部署证据见业务仓库 docs/deployments/2026-10-30-achievement-v88.md。
后续服务部署前必须补齐已上线 V86/V87 原始脚本并校验 checksum；本轮未部署或重启服务，未验证真实认证接口全流程。
