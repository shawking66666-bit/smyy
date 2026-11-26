---
name: mm-2-Web动画实现规范
description: 把 scene_map.json 渲染成分档分析动画 HTML 的唯一实现规范。说明 render_animation.py 的调用方式、结构闸门与退出码语义、真实附件数组的注入路径、依赖安装，以及本目录脚本与上游项目的同步规则。脚本不调用任何 LLM。
---

# 默认整题可视化 whole-problem-v1

先读取 [整题可视化开发与验收](references/整题可视化开发与验收.md)。新任务只交付一份整题页面，允许专属场景代码。下文分档、固定幕数与组件限制仅用于显式旧协议 puzzle-v1，不能套用到默认整题任务。

## 旧协议兼容说明


# mm-2-Web动画实现规范

使用 [puzzle-v1 接入契约](templates/puzzle-v1/SMYY.md)。全局与每问各写一份可离线打开的 HTML，主题内容只写进 scene_map，模板文件保持通用。

### S2 分档与续跑

每档草稿为单独的 `{"protocol":"puzzle-v1","name":"…","scenes":[…]}`。档名与正常渲染一致。分镜与分析都用实际注入的路径，`--source` 每次依次传该档的 `analysis_result.json` 和它指向的当前分析文件。即使两个输入分别水合，仍保留原分析指针，用实际分析文件名和内容对账。

```text
<RUN> scene_parts.py plan --protocol puzzle-v1 --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<全局结果>" "<全局分析>" --source "<问题一结果>" "<问题一分析>" --parts-dir "artifacts/<case_id>/analysis/s2_parts"
<RUN> scene_parts.py seal --protocol puzzle-v1 --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<指定档结果>" "<指定档分析>" --plan "<派发计划>" --only q01 --draft "<自身单档草稿>" --out "artifacts/<case_id>/analysis/s2_parts/q01.json"
<RUN> scene_parts.py merge --protocol puzzle-v1 --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<全局结果>" "<全局分析>" --source "<问题一结果>" "<问题一分析>" --parts-dir "artifacts/<case_id>/analysis/s2_parts" --title "<赛题标题>" --scene-map "artifacts/<case_id>/analysis/scene_map.json" --problem "<题目文件或目录>" --out-dir "artifacts/<case_id>/animation"
```

- `plan` 和 `merge` 都要给全局与所有小问的 `--source`。用多个 `--accept "<已水合的检查点>"` 接收已有档；接收前核对内容摘要、输入来源和结构。缺件、损坏或输入改变时列出相应档，其余已对账档可复用。 `seal` 只传当前档的 `--source`，全局用 `--only global`。
- 检查点绑定案例、契约、facts、分析文件哈希、分镜哈希和有效路线。全局另绑定整题路线；小问绑定本问路线。历史路线表未合入选模时，必须先由总控对账独立的选模记录与注入的分析结果。合并清单随 `scene_map.json` 登记，渲染器仍执行原有分镜与结构验收。
- `seal` 返回 `LIMIT_EXCEEDED`、`POINTS_NOT_ARRAY` 或 `PICK_*` 时，先在当前子任务按报错修草稿并重跑，通过后才交付检查点。依赖上游数据时将字段和所缺数据返给总控。
- 只用总控实际注入的路径或平台水合产物。封存片段经成功交接后才算可恢复档。 `plan` 的 `pending` 与 `rejected` 用于下一轮调度，`merge` 缺任何档都会退出。完整渲染后沿用静态和独立质检。

整批直接渲染时，用接入契约中的 `render_animation.py` 命令。写出分档 HTML、质量报告和生成清单后，用动画验收 Skill 检查。失败时按错误回到对应档修配置，缺来源时由父任务补交当前输入。

### S4 核验结果动画

使用本轮已经通过机器核验与独立质检的结果台账，并注入两份报告、当前题目契约和预期输出。结果页按问展示已核验标量。讲解依次高亮原记录，保留单位和统计范围，离线 HTML 可独立打开。

```text
<RUN> render_verified_results.py --problem-contract "<当前题目契约>" --expected-outputs "<当前 expected_outputs.json>" --return-check "<回传核验报告>" --return-qa "<独立质检报告>" --claims "<已冻结 claims.json>" --out-dir "artifacts/<case_id>/results"
```

退出码 0 后登记 `核验结果动画.html` 和同目录 `_result_animation_manifest.json`。清单包含证据文件摘要、代码版本、每问采用的指标 ID 和 HTML 摘要。S4 证据更新后用同批新报告重渲染。退出非零时向总控回报错误和受影响输出。
