# 案例编号与赛别释放

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal and scope

统一管理页与后端的最小空缺编号规则；删除赛别时保留案例，将关联案例归入未分配赛别并移除旧标签配色，重新分配后恢复对应赛别标签。复用现有 Spring Data JPA 与前端配色机制，不新增依赖、表、迁移或部署操作。

## Acceptance criteria and plan

1. 编号存在 p1、p3 时新建分配 p2，管理页预览同样显示 p2。验证后端现有参数测试及前端实际 computed。
2. 删除在用赛别后关联案例为未分配赛别，清除旧 tag；兼容国赛历史组别和仅存在于案例中的赛别。题型、题号保留引用拦截。验证服务测试。
3. 未分配状态无原赛别颜色，重新分配显示新赛别标签和颜色。验证首页实际映射函数。
4. 删除后刷新案例、字典、列表和详情缓存。验证控制器与管理页调用流程。

## Evidence

- 远程只读检查：agents_backend_smyy 当前 21 个案例，编号 p1 至 p21 连续，下一空号 p22；CATEGORY 字典 5 项。
- 后端已有 nextProtoId 最小空号逻辑及 6 组参数回归；管理页原为最大值加一。
- 配色为按赛别名称计算，无持久化颜色占用表。
- 开源复用检查：沿用已安装的 [Spring Data JPA](https://github.com/spring-projects/spring-data-jpa) 事务与 repository 机制，无需引入新的编号或标签管理库。
- `node --test tests/case-primary-type.test.mjs tests/case-visibility.test.mjs tests/case-detail-loading.test.mjs`：26/26 通过。
- 后端 `mvn -q '-Dtest=SmyyOutsourcedCaseServiceTest,SmyyOutsourcedCaseControllerListTest,SmyyCaseDeletionServiceTest,SmyyCaseDeletionAuthorizationTest' test`：64/64 通过，含最小空号、历史赛别归一化、扩展表 tag 清理、重新分配、详情与列表缓存失效以及删除权限回归。
- `pnpm build`：Python 资源校验、vue-tsc 和 Vite 构建通过。首次被 pnpm 沙箱符号链接权限阻断；沙箱外构建又遇到 esbuild 系统临时文件清理权限错误，将该进程 TEMP/TMP 指到 `.artifacts/build-temp` 后通过。
- 两个仓库 `git diff --check` 通过；已有其他文档公式相关未提交改动保持原样。
- 已复核服务事务内更新案例及扩展标签表，删除全部同名历史赛别字典，HTTP 仍返回 204；客户端刷新字典、案例与详情缓存，不引入表结构、权限或正文修改。

## Limits

不对远程真实案例执行删除测试，不修改既有案例编号和内容文件，不自动部署。

未执行浏览器人工点击和线上写入验收。配色沿用按名称计算的规则，未分配时显示透明背景与继承文字色，重新分配后显示新赛别配色。
