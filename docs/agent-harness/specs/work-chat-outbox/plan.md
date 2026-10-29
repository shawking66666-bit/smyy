# Plan
1. 独立串行 outbox 控制器，复用 run-status、upload、interrupt 与现有对话渲染。
2. Vue 输入组件接入主工作台，兼容旧快捷指令 sendInWork 入口；不手改生成 core。
3. askAgent 增加可选本地取消/受理回调，保留原调用默认行为。
4. 真实控制器单测、构建、主工作台 CDP 浏览器探针与截图；两遍 review。
