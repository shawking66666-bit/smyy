# 验证记录

状态：READY_TO_SHIP，本地实现和验证完成，未部署。

| 验收 | 证据 | 结果 |
| --- | --- | --- |
| 入口与认证 | CDP 探针点击首页个人中心，匿名刷新 /account 跳登录 | pass |
| 总览、明细、资料 | 切换分区、消耗筛选、显示当前测试账号 | pass |
| 新题与积分说明 | 点击生成新题打开说明，Escape/按钮/背景关闭，焦点恢复 | pass |
| 真实数据边界 | 账号取既有 user store，余额为 —，无虚构明细，无新增网络服务 | pass |
| 桌面/手机 | 1440px 与 390px 截图逐张检查，无溢出或遮挡 | pass |
| 导航及演示移除 | 同一 CDP 探针执行详情/首页/工作台前进后退，存档入口不存在 | pass |
| 全量回归 | pnpm test | 257/257 pass |
| 类型与打包 | pnpm build | pass |
| 脚本语法 | node --check scripts/port/probe-navigation.mjs；node --check scripts/port/build-port.mjs | pass |
| 差异检查 | git diff --check | pass |

浏览器命令：node scripts/port/probe-navigation.mjs http://127.0.0.1:18781，22/22 通过；日志 .artifacts/account-center/browser.log，截图 desktop.png / mobile.png。

代码复查：继续使用 Vue、Vue Router、Element Plus 图标；不添加依赖；生成物由局部生成模式更新；未修改接口、数据库和部署。
需求复查：只确认新题生成使用积分，具体分值及获取规则留空；没有增加签到、充值、兑换等未确认功能。

限制：使用模拟接口的前端浏览器验收，不代表真实账号后台联调；生成和积分服务尚未实施。后续需要确定计价与失败退款规则，然后接入真实服务。

## 首页风格一致性修正

用户反馈个人中心与首页风格不同后，仅修正 AccountView 的品牌图标、导航、主题变量、字号、卡片与按钮样式。移除独立蓝色/深蓝视觉体系，使用首页青绿渐变、浅青背景和白色卡片，功能与数据边界保持不变。

验证：pnpm build 通过；既有 probe-navigation.mjs 22/22 通过；桌面和390px手机截图逐张检查通过，手机无横向溢出；git diff --check 通过。截图和日志已更新至 .artifacts/account-center/。本轮为 Bounded 视觉一致性修正，未额外运行与样式无关的全量单测。

## 用户菜单调整（Bounded）

用户要求顶栏显示用户名，点击展开个人中心/退出，删除个人中心侧栏返回首页。计划复用一个 UserMenu 组件于站点和个人中心，退出继续调用原有 userStore.logout。验收：用户名显示、展开/关闭/个人中心跳转/退出、个人中心不再有侧栏返回首页；构建和浏览器探针验证。状态 IMPLEMENTING。

用户名菜单验收完成：READY_TO_SHIP。共享 UserMenu 用于首页与个人中心，展示真实 username，点击显示个人中心/退出；支持点击外部及 Escape 关闭，保留过渡和减少动态效果支持；退出复用现有注销逻辑。个人中心侧栏返回首页链接及无用样式/图标引用已删除。

证据：pnpm build 通过；probe-navigation.mjs 27/27 通过（含菜单展开、关闭、跳转、注销清除凭据与回首页）；桌面/手机截图已检查；node --check 两个脚本通过；局部生成连续执行 SHA-256 相同；git diff --check 通过。本轮未运行与组件无关的全量单测，未变更后端接口、积分规则或部署。
