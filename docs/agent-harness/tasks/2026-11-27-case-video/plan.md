# 实现计划

1. 使用现有案例资产暂存接口，新增 video 分类，仅接受 MP4/WebM，大小沿用 100MB；保留扩展名让现有 Spring 静态资源处理器识别 MIME 并支持 Range。
2. video 元数据放入现有案例 entries 表，主实体使用 transient 字段；详情返回 videoFile，列表仅 hasVideo。旧请求未带字段时保留；null 移除；带 token 替换。现有批量 entries 读取同时回填，避免每条案例新增查询。
3. 前端独立上传组件负责文件选择和反馈，父表单回填和保存。上传期间禁止提交和关闭，避免用户不知情地保存未完成上传。
4. 原型外壳由 `scripts/port/case-video.mjs` 局部生成页签与面板；默认视频或指导书由详情数据决定。全量生成和局部生成均接入更新函数。
5. 播放器使用浏览器原生 controls，不设置自动播放和初始 src；点击才设置 src。固定 16:9 空间，切页签和离开详情暂停。复用现有页签过渡，新增控件提供按压、焦点、出现/消失和减少动态效果适配。
6. 轮播和网格复用 tag-c 赛事配色，有视频时在左侧显示原黄色标签；轮播不再出现可进入演示。

先查询过开源 [Video.js](https://videojs.org/docs/framework/html/reference/components/video)。当前只需单文件播放，沿用项目 Vue、Element Plus 图标和浏览器播放器，无需添加播放器依赖。后续转码、HLS、CDN不在此次范围。

视频沿用现有 `/case-files/**` 静态访问边界。移除和替换解除元数据引用，旧文件沿用现有资产策略，不新增物理清理流程。
