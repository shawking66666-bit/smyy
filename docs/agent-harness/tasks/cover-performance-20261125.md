# 封面加载优化

## Status

READY_TO_SHIP — 代码与本地验证完成，未部署/重启服务

## Kind

Bounded — 封面资源处理与两个既有卡片入口

## Goal and scope

减小 PNG 封面在卡片里的下载与解码成本，限制轮播首次请求数量，保留原图和现有数据字段。
用户已同意实施上一轮提出的优化。增加同属公开 /case-files 资源的缩略图 URL，沿用现有代理。
不改数据库、权限、正文资源缓存、页面结构，不部署或重启现有服务。

## Acceptance criteria

1. 后端按需为存量/新增 PNG/JPEG 产出 480/960 档 JPEG，保持比例，不放大、不覆盖原图。
2. 缩略图落盘复用，源文件更新后失效；HTTP 缓存与条件请求生效。
3. 首页轮播只有可见及相邻项获得真实 src；首屏可见图片立即加载，移动/循环/缩放后补加载。
4. 首页和管理卡片使用响应式缩略图，缩略图不可用时回退原图；编辑预览保留原图。
5. 真实图片处理测试、前端回归和构建通过；体积对比使用实际编码结果，不宣称线上性能已验证。

## Plan

1. 用既有 Java ImageIO 生成 JPEG 缩略图，增加资源控制器及缓存验证。
2. 共享卡片缩略图地址规则，接入轮播和管理卡片，保持封面尺寸与加载过渡。
3. 跑现有测试、构建及体积对比，记录结果。

## Decisions

- 已检索开源 Sharp、v-lazy-image、Thumbnailator。现有后端已有 ImageIO，先复用它生成 JPEG，避免为 WebP 引入运行时编码依赖。
- 存量图首次按需生成并缓存，不扫描或更改数据库，不要求额外迁移。
- 缩略图 URL 沿用 /case-files 前缀；原图继续保留。只有有版本号的封面使用长期缓存。

## Evidence

| 验收项 | 方法 | 结果 |
|---|---|---|
| 1、2 缩略图及缓存 | 后端 `mvn -Dmaven.repo.local=target/maven-cache -Dtest=SmyyCoverThumbnailControllerTest,SmyyCoverImageServiceTest,SmyyOutsourcedCaseServiceTest,SmyyOutsourcedCaseControllerListTest test` | 42 项通过，包括真实编码、原图保留、不放大、透明图白底、落盘复用、源更新失效、ETag 304 |
| 3、4 前端行为 | `node --test tests/outsourced-cases.test.mjs tests/carousel-slides.test.mjs` | 10 项通过，覆盖窗口加载范围、跳转补齐、地址规则、原图回退 |
| 3、4 浏览器 | `node outputs/cover-browser-check.cjs`，本机现有 Playwright + headless Edge | 30 个案例首屏 5 个缩略图请求；跳转/循环/缩放/404 回退通过；DPR=2 仅请求 960 档；无页面脚本错误 |
| 5 回归 | `pnpm test` | 全部 490 项通过 |
| 5 构建 | `pnpm build`，进程 TEMP/TMP 设为 `outputs/cover-build-tmp` | 类型检查、Vite 构建通过 |
| 差异检查 | 两个仓库 `git diff --check` | 通过 |

压缩测试样例为测试程序生成的 1200×800 RGB PNG：1,245,912 字节，480 档 JPEG 为 14,880 字节，960 档为 41,649 字节；不是线上全部图片的实测压缩率。
浏览器验证使用真实 DOM 和既有本地封面作为拦截响应，不连接业务服务；后端资源接口由 MockMvc 配合真实文件系统与 ImageIO 单独验证。
本次同时补齐案例测试既有缺失的环境变量、Pinia 和浏览器存储环境，未替换会员计费业务实现。

初次构建及 JUnit 清理临时目录遇到沙箱权限问题。后端获授权重跑后通过；前端将进程临时目录放在工程输出目录后构建通过，没有更改构建配置。

## Practical limits and rollout

- 新旧 `/case-files/<id>/cover/<file>` PNG/JPEG 都在首次缩略图请求时生成并落盘，无需数据库迁移；第一次需要服务端解码计算。
- 此轮使用有损 JPEG，先查看实际封面上的细字清晰度；未引入新的图片依赖。内置前端静态封面与外部图片 URL 保持原样。
- 必须同时更新前端及 `E:/数模演易/agents-backend-smyy` 业务后端，反向代理保持 `/case-files/**` 转发到业务后端。旧后端返回 404 时前端会退原图，体验可用但不获得体积收益。
- 未连接线上环境，未修改数据库、鉴权和正文缓存，未重启服务，不宣称线上 LCP/INP 已达标。
- 保留用户原有未跟踪文件 `docs/agent-harness/replay-sandbox-20261123.md`。
