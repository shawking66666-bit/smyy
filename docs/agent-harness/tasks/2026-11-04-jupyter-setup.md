# Jupyter 后端模式设置

## Kind / status

Bounded / READY_TO_SHIP

## Scope

补齐已登录的引擎配置接口，增加显式启用 Jupyter 的启动配置。复用现有 Enterprise Gateway 与 python_kubernetes 内核规格，不更改登录方式或数据库。

## Acceptance

- 配置接口按开关和网关地址返回引擎，不泄漏网关凭据。
- jupyter profile 能启用现有后端执行实现。
- 网关可达并包含配置的内核规格；代码执行、停止和产物回收在部署后验证。

## Evidence

- 网关 /api/kernelspecs 返回 python_kubernetes。
- 当前业务后端配置接口未登录请求返回 401。
- 用户选择先修改本地，再自行上传部署；线上未切换。
- 后端 Checkstyle、TjdcJupyterControllerTest 两项测试通过；Maven package 成功。
- 源码包：agents-backend-tjdc/target/jupyter-setup-20261104-source.zip。
- 运行包：agents-backend-tjdc/target/agents-backend-demo-0.1.0-SNAPSHOT.jar。
- 部署步骤：agents-backend-tjdc/docs/deployments/2026-11-04-jupyter.md。
