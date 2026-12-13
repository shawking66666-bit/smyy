# 案例讲解视频首帧封面

## Status / Kind

READY_TO_SHIP / Bounded

## Goal and Scope

打开案例详情的视频区域时，自动以视频第一帧作为封面，保留播放按钮。只调整详情播放器及生成源、样式和验证脚本，不改变上传、接口、数据库和首页卡片。

## Acceptance Criteria

1. 视频区域进入视野后自动取第一帧作为 poster，不自动播放；旧视频无需重新上传。
2. 不可见时不请求视频；取帧结束或超时后释放临时视频，离开详情或切换案例取消待完成取帧。
3. 取帧失败保留原占位和正常播放入口；播放、离开释放、再次播放、无视频案例保持正常。
4. 桌面和手机无横向溢出，保留按钮交互及减少动态效果设置。
5. 根据用户截图反馈，播放器最大宽度 1360px 并居中（1120px 用户反馈偏小），封面不显示文件名和重复提示、不整层压暗，仅保留有可访问名称的播放图标；播放后显示控制栏。

## Plan

使用浏览器 video loadeddata 和标准 Canvas drawImage 抓取零时刻帧。IntersectionObserver 控制启动，独立临时 video 与播放状态分开；生成器同步播放器和详情清理调用。沿用现有浏览器 fixture 验证并执行单测和构建。

## Risks and Decisions

参考开源 https://github.com/fraigo/online-video-thumbnail-generator 的浏览器取帧思路，不新增依赖。封面仅存在本次页面 DOM 中，重新进入会重新获取；首帧本身为黑屏时封面仍是黑屏。为取帧需要在点击播放前请求部分视频，浏览器下载量取决于视频封装和服务器 Range 支持，不能承诺固定字节数。

## Evidence

| Check | Command / Method | Result |
| --- | --- | --- |
| AC1 | 浏览器以 MDN CC0 WebM 零时刻解码图像与实际 poster JPEG 完整比较 | 1440px / 390px 均一致，无自动播放 |
| AC2 | 隐藏详情时请求计数；资源清理代码审查 | 隐藏请求 0；完成、失败、15 秒超时、播放、离开、案例重绘均清理临时视频 |
| AC3 | 浏览器坏视频回退后重试、释放后重播、切页暂停、无视频案例及上传移除 | 两档视口全部通过 |
| AC4 / AC5 | 浏览器检查无横向溢出、宽度上限、按钮无可见文件名、播放前后 controls；截图审查 | 通过；保留键盘名称、焦点、悬停按压及减少动态效果 |
| 全量单测 | pnpm test | 715 项：714 通过，1 跳过，0 失败 |
| 构建 | pnpm build（项目内 TEMP/TMP） | 通过，现有 Sass 弃用提示保留 |
| 生成源同步 | updateCaseVideoPoster / updateCaseVideoCleanup 再应用与输出逐字比较 | 幂等通过 |

证据位于 `.artifacts/case-video/` 的 `poster-tests.log`、`poster-build.log`、`poster-browser.log`、`browser-report.json`、`detail-1440.png`、`detail-390.png`。浏览器使用真实视频解码和实际组件、fixture 接口；未验证生产登录和线上真实案例资源，未部署。
