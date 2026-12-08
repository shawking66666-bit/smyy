# 案例支撑材料合并分类

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal and scope

用户要求只保留「数据与参考资料」，新增「过程文件和结果」且放在一起。调整共用分类、管理页、详情空态和 ZIP 目录，后端入口接受新分类。复用现有 Vue TransitionGroup 与文件上传流程，不新增依赖、不改表结构、不删除文件、不部署。

## Acceptance criteria

1. 管理页、详情及 ZIP 仅有数据与参考资料、过程文件和结果两类。
2. 旧 data 保留，source/proof/ai/environment 和未分类材料归入 process；编辑保存保留真实文件路径、内容和来源身份；论文仍独立。
3. 新分类可通过后端保存，旧分类仍兼容，未知分类仍拒绝。

## Plan and verification

修改共享分类和入口映射，更新现有真实渲染、编辑回存与 ZIP 测试，运行针对性前端测试、构建及后端服务测试。无线上数据库迁移。

## Evidence

- `node --test tests/support-materials.test.mjs tests/case-material-archive.test.mjs`：15/15 通过，覆盖两类目录、旧分类归并、真实字节、同名文件、下载失败、编辑回存和论文隔离。
- `pnpm build`：通过 Python 资源检查、vue-tsc 与 Vite 构建；存在既有 Sass legacy API 提示。
- 前后端 `git diff --check`：通过。
- 后端 `mvn.cmd -q -Dtest=SmyyOutsourcedCaseServiceTest test`：沙箱内 Mockito attach 管道访问被拒绝（错误 5），停止后经批准在沙箱外重跑，42/42 通过（0 失败、0 错误、0 跳过），覆盖新旧分类和未知分类拒绝。
- 未部署，未操作线上数据库，未做真实浏览器/线上上传验收。
