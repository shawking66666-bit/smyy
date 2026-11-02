# 动画子智能体与渲染链路调整

## 类型与状态

Bounded / IMPLEMENTING。范围是现有 S2 单模块及必要的映射、渲染和验收衔接。

## 目标与证据

用户五份 HTML 首幕检查发现：四个小问均为 pills → slider → pills → chart → html；问题三、四图例均使用日展现量通用序列。补全器通用分支直接删除作者 chart/slider 后补同一类图，闸门又要求每问首幕 pills/chart/slider 及双向联动。这是重复布局的确定性原因。

## 范围

- 保留按问题设计的有效可视化；不强制每问首幕折线图/滑杆/视图切换。
- 新增离线过程舞台，以现有 html 块承载，不改 scene_map 顶层协议；持续对象、逐拍说明、播放暂停、回退重播、低动效与手机布局。
- 新增白黑蓝呈现和入场/切换/退场、小交互，原始模板保留，由包装层注入扩展源文件。
- 更新作者/映射/验收规则，提供按五份材料内容制作的五档演示，不把示意布局当已核验求解结果。

不修改下载原件、上轮论文改动、部署或运行态副本；不引入外部 CDN 或视频引擎，不重新解原题或编造模型结果。外部 agnet 中旧定义不在本任务范围。

## 验收

1. 作者图表与事实键保留；不凭第一条/关键词匹配序列补小问图；缺可视化进入结构错误，不用模板填充冒充分析。
2. flow、matrix、steps、svgclick 等能合法构成小问主图；保留有图时的有效数据/目标检查。
3. 五档预览分别表达对象关系、诊断、分类、资源约束、不确定性，过程对象持续变位而非只换文案。
4. 浏览器实测播放暂停、前后步、重播、换幕暂停、键盘/手机/低动效，无横向溢出或脚本错误；原图表/标签可用。
5. Python 真实实现回归与现有静态验收通过；区分前端功能验证和平台智能体真实生成验证。

## 实施与验证计划

先修补全/闸门，加入平台扩展及写作指南；从原件嵌入数据保留内容，生成独立演示；运行 Python unittest 和浏览器探针，记录截图。

## 开源参考

- Motion Canvas: https://github.com/motion-canvas/motion-canvas 和 https://motioncanvas.io/docs/flow/ ，参考时间线/持续对象的讲解组织。
- Manim: https://github.com/ManimCommunity/manim ，参考解释型数学动画的逐步变换。
- Red Blob Games: https://www.redblobgames.com/pathfinding/a-star/introduction.html ，参考操作与算法状态联动。
- Anime.js: https://animejs.com/documentation/svg/morphto/ ，参考连续变换。实际使用原生浏览器动画，不拷贝项目代码、不增加依赖。

## 验证记录

待填写。
