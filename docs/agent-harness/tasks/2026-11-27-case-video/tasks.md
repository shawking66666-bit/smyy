# 任务与证据

- [x] 后端可选视频持久化、上传限制、列表摘要和详情元数据
- [x] 管理表单选择、替换、移除和编辑回填
- [x] 详情页签、默认选择、点击加载和暂停
- [x] 首页视频标签与赛事标签复用
- [x] 前后端回归、构建、浏览器检查和两轮审查

## 验收对应

| 验收 | 实际证据 |
| --- | --- |
| 选填上传/保留/替换/移除 | 后端真实暂存及磁盘读写测试覆盖元数据回环、替换与移除；既有创建案例测试不传视频仍通过。浏览器使用实际上传组件、fixture 上传响应，验证 multipart video 分类、失败提示和移除。父表单保存/回填经源码和类型检查核对 |
| 默认页签和无视频兼容 | 浏览器调用实际详情缓存、renderDetailPanels 和 setDetailTab，使用局部生成的真实页签模板；验证默认 video、切换 guide、换至无视频案例后恢复四页签 |
| 初始性能及播放 | 1440/390 两种视口点击前媒体请求为 0、video 无 src；MDN CC0 WebM 播放 readyState>=2、无媒体错误；切页签 paused=true |
| 文件分段读取 | 实际 Spring ResourceHttpRequestHandler 对保存的 MP4 返回 206、video/mp4 和指定 bytes=2-5 内容 |
| 标签 | 浏览器调用实际 pcardHTML，验证视频标签在赛事左边、赛事 tag-c、移除旧演示标签、无视频不加标签；下方网格复用相同标记和赛事配色 |
| 兼容与布局 | 两视口无页面错误、无横向页面溢出；截图人工检查。原五个必填板块和权限流程保留 |

## 执行命令

- `node --test tests/outsourced-cases.test.mjs tests/case-detail-loading.test.mjs tests/case-primary-type.test.mjs tests/navigation-restore.test.mjs`：24/24 通过。
- 业务后端 `mvn test -q '-Dtest=SmyyCaseVideoStoreTest,SmyyOutsourcedCaseServiceTest,SmyyOutsourcedCaseControllerListTest'`：28/28 通过，包含 Maven validate/编译。
- `pnpm build`：Python 资源检查、vue-tsc 和 Vite 生产构建通过。系统临时目录的 esbuild 清理受限，改用项目 `.artifacts/case-video/tmp` 作为本进程 TEMP/TMP 后通过，未修改系统设置。
- `node scripts/verify/case-video-browser.mjs`：桌面 1440 和手机 390 通过。报告 `.artifacts/case-video/browser-report.json`，截图 `detail-1440.png` / `detail-390.png`。
- `git diff --check`：本次变更无空白错误。局部生成器幂等检查通过。

## 审查和限制

代码审查：没有新增依赖或数据库列，上传入口复用原权限和体积限制，视频落盘保留扩展名；列表无视频正文，未改变其他板块。原型模板从生成源更新，没有全量覆盖其他功能。工作区同时存在其他任务变更，未清理或回退它们。

需求审查：逐条核对 spec 五条验收，与上表对应。实际账号创建/修改案例和线上部署未执行；fixture 浏览器不是认证 E2E。实际上传仍受部署代理限制、网络带宽和视频编码影响；建议 H.264/AAC MP4。没有引入转码、HLS、CDN或新增文件访问权限。

浏览器使用的 CC0 测试视频来自 `https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm`，仅下载到项目验证目录，不进入产品包。
