// TODO_DEMO 先写教学机制与quantities；数据入口转换一次，模型/读数/解释共用结果
// 创建主图对象后更新其属性，勿在每次状态变化时重建整个SVG/Canvas舞台
// 播放/暂停/继续/重播与手动操作共用状态；仅做桌面适配
// 构建器已内嵌S2Story.create；按《首次交付质量》接入，勿再重写setInterval讲解器
// SVG使用S2Svg.update(svg,markup)保留id/data-s2-key；几何更新不重建整个主图
// 有来源绑定的展示量从s2-metadata.quantities[id].value读取；图表和读数勿重复换算
