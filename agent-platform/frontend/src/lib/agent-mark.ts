/**
 * 智能体展示用派生值：首字标记与模型短标签。
 *
 * 首页（Hub 卡片）与启动页（Hero）都需要同一套规则，此前两处各写一份，
 * 出现「首页改了启动页没改」的漂移；集中到这里共用。
 */

/** 取名字首字作为 ac-mark：CJK 直接取首字，ASCII 首字母大写；空则占位「·」。 */
export function toMark(name: string): string {
	const trimmed = name.trim();
	if (!trimmed) return '·';
	const first = trimmed.charAt(0);
	return /[a-z]/i.test(first) ? first.toUpperCase() : first;
}

/**
 * 从 model 字符串里抽出短标签：取最后一段且去掉 ".后缀"。
 * 文件形式智能体没有模型配置（后端返回 null），此时返回 null，由调用方决定是否展示标签。
 */
export function toModelTag(model: string | null | undefined): string | null {
	if (!model) return null;
	const last = model.split('/').pop() ?? model;
	return last.split('.')[0] || null;
}
