# 实施路径与盘点

1. 冻结 schema、注册表、三操作调用契约与分流，完成 M1。
2. 先实现 list/get 及配置预检，下一切片接确定性渲染与新版 QA。
3. 原顺序要求两模板真实闭环后扩充。2026-11-06用户在保持后端不改、知晓M2阻断后要求继续下一步，本轮调整为先完成P4本地全局模板族，M2仍独立REPLAN_REQUIRED，不能因此宣布运行态接入。
4. P6–P7 再验证跨领域、前端实际展示和目标运行态。部署另走授权。

2026-11-06 P5执行顺序：先冻结有限模型与字段 → 扩展入口契约和共用播放器 → 五类新布局及原参数模板导语 → 生成六类各两题材示例及2–3幕小问配方 → 真实生成/独立QA、状态测试、三宽度浏览器及构建 → 双重审查与验收记录。保持P3/M2未通过，不同步远端。

2026-11-09 P6 本地切片：把九类映射写入现有映射 Skill → 在目录入口检查当前来源 → 在渲染入口校验改版、记录上一版 → 独立 QA 和离线导航回归。P3/M2 交接阻断仍适用，平台收集、预览、下载及交接另验。

## P0 盘点与复用

维护源：`agent/数学建模解答助手`，不是外部 Java workspace/agents 副本。子智能体已有 read/write/edit/glob/execute/read_image，可经 mm-0 的 `<RUN>` 包装器执行 Skill scripts；run.cmd/run.sh 支持脚本路径。资源必须保存在实现 Skill 内，通过 `__file__` 相对定位，不拼维护者磁盘路径。

旧 render_animation.py：题面/facts → _load_scene_map → _normalize_parts → enrich_parts → 图表归一化 → 旧闸门 → 内联 teaching_template/motion。新版必须在题面/facts 与 enrich 之前分流；不直接复用会补幕/块的 enrich。

复用：Python 文件工具、包装器、哈希 manifest 思路、`animation/*.html` 和 `qa/qa_animation.json` 的交接目录、离线内联模式。新建：schema、注册表、确定性模型 ID、统一状态和语义布局。旧青绿/金色主题留在旧协议，新版依设计白/黑/蓝。

`src/api/animRun.ts` 按 /animation/ 下 HTML 收集、序号排序，0 档视为全局；QA 按 qa/qa_animation.json 收集。静态兼容不证明预览/下载/回执已成功。单幕 scene-demo 不能作为完整 S2 档组提交。

开源先查：2026-11-05 复核 [Idyll](https://github.com/idyll-lang/idyll)（交互文章）和 [Motion](https://github.com/motiondivision/motion)（布局转场），仓库均标 MIT。此阶段仅参考组织方式，没有复制源码、安装或下载依赖，因此没有引入待核的版本或第三方资产。下一切片有实际缺口才固定版本及许可。

首批：global-panorama 最多 6 对象/8 关系，仅 explain；question-parameter-effect 仅 linear-v1/quadratic-v1 的有限计算规划，不支持求解器、优化、自由公式或任意轨迹回放。全部标 planned，直到运行时和真实测试完成才开放生成。

输入夹具：资源分配（容量与服务量）、预测偏差（偏差与误差指标），每领域分别包含全景和参数配置；教学数据不是题目实算结果。

测试环境：本地 Python unittest 与 Node tests。真实平台 agent_spawn/会话工具、当前分析版本、选模、facts 和交接输入尚未执行验证；本地目录接口不替代该验收。
