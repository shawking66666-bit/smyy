# 我的成果按需加载

## Status

`READY_TO_SHIP`

## Kind

`Bounded`

## Goal

首次访问首页时延后加载成果库的脚本和样式，首次进入 `/mine` 时再请求。

## In Scope

- 更新成果区块生成规则，通过 `build-port.mjs --mine-library-only` 重生成 `PrototypeShell.vue`。
- 为组件资源加载提供等待提示和失败恢复入口。

## Out of Scope

- 路由权限、成果数据接口、工作台状态、动画和代码模块拆包。

## Acceptance Criteria

1. 首页请求中无成果库分包，比较改动前后首屏请求数量与压缩体积。
2. 首次进入 `/mine` 后成果页正常挂载，返回首页再进入仍可使用，直接打开 `/#/mine` 可加载。
3. 首次加载较慢或分包请求失败时有相应反馈。
4. 局部生成连续执行结果一致，全量测试、生产构建和差异检查通过。

## Plan

1. 以现有生产构建作为基线，使用 Vue `defineAsyncComponent` 和已有路由渲染条件。
2. 在本机生产预览里用浏览器验证资源请求与路由切换，用模拟接口验证登录保护后的渲染。
3. 记录构建、测试、浏览器与体积结果。

## Reference

[Vue Async Components](https://vuejs.org/guide/components/async.html)

## Evidence

| 检查 | 方法 | 结果 |
| --- | --- | --- |
| 生成幂等 | 连续运行两次 `node scripts/port/build-port.mjs --mine-library-only`，比较 SHA-256 | 相同 |
| 全量回归 | `npm test` | 429 项通过 |
| 生产构建 | `npm run build -- --outDir <目录> --manifest` | 改动前后均成功 |
| 首页请求 | Edge 关闭缓存，记录实际请求的生产 JS/CSS，再用相同 gzip 设置压缩对应文件 | 11 → 9 个文件，498,145 → 492,143 字节，首页无成果库 JS/CSS 请求 |
| 成果页切换 | Edge 本机生产预览，模拟登录与后端响应 | 首次进入显示加载提示后挂载，返回首页后再次进入复用分包，刷新成果页正常 |
| 分包恢复 | Edge 阻断成果库 JS 请求，再解除阻断并点击重新加载 | 显示加载失败提示，点击后恢复 |

## Decisions

- 使用成果区块专用入口，避免导航生成时一并重写外壳生命周期代码。
- 失败按钮刷新当前页面，以便重新请求生产入口和成果分包。

## Follow-ups

- 浏览器测试使用模拟接口，真实账号和后端成果读写待部署环境验收。首页测量范围为 JS/CSS，未测真实网络耗时。
