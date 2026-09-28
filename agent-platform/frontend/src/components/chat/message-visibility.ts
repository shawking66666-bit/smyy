// `\b` is ASCII-word based and does not match the whitespace/Chinese text
// that normally follows these protocol tags. Match the closing bracket and
// the rest of the line directly instead.
const INTERNAL_LINE_PREFIX = /^\s*\[(?:DECISION|LOG|PLAN|SYSTEM|INTERNAL|TRACE)\](?:\s|$).*$/i;

const INTERNAL_TOOL_NAMES = new Set([
	'agent_spawn',
	'agent_send',
	'agent_wait',
	'agent_status',
	'spawn_agent',
	'send_message',
	'wait_agent',
	'update_plan',
	// Harness/workspace implementation details. These may be emitted as normal
	// tool calls by the platform chat path and must not become user-facing rows.
	'execute',
	'read_file',
	'write_file',
	'edit_file',
	'grep_files',
	'glob_files',
	'list_files',
	'load_skill_through_path',
	'read_skill',
	'agent_generate',
	'agent_list',
	'task_output',
	'task_cancel',
	'task_list',
	'wait_async_results',
	'plan_enter',
	'plan_write',
	'plan_exit',
	'skill_manage',
	'memory_save',
	'memory_get',
	'memory_search',
	'session_search',
	'session_list',
	'session_history',
]);

/** [DECISION] 块的字段行：`动作:` / `目标:` / `参数:` 等（全半角冒号均收）。 */
const DECISION_FIELD_LINE = /^\s*(?:动作|目标|参数|依据|说明)\s*[:：]/;

/**
 * Remove protocol/debug lines while preserving user-facing text in the same block.
 *
 * `[DECISION]` 是协议块（tag 行之后紧跟 `动作:/目标:/参数:` 字段行），这些字段与
 * 同 turn 的工具折叠摘要（ToolBullet「调用子智能体 …」）表达的是同一件事——两份
 * 都显示就是信息重复（实测教材会话一处 turn 里并存）。因此 tag 行之后的连续字段行
 * 一并过滤；遇到空行或普通叙述行视为块结束，恢复正常过滤逻辑。
 */
export function visibleAssistantText(text: string | undefined): string {
	if (!text) return '';
	let inDecisionBlock = false;
	return text
		.split('\n')
		.filter((line) => {
			if (INTERNAL_LINE_PREFIX.test(line)) {
				inDecisionBlock = /^\s*\[DECISION\]/i.test(line);
				return false;
			}
			if (inDecisionBlock) {
				if (DECISION_FIELD_LINE.test(line)) return false;
				// 空行或任何非字段行 = 协议块结束
				inDecisionBlock = false;
			}
			return true;
		})
		.join('\n')
		.replace(/^\s+|\s+$/g, '');
}

/** Agent orchestration is implementation detail rather than a user action. */
export function isInternalTool(name: string | undefined): boolean {
	if (!name) return false;
	return INTERNAL_TOOL_NAMES.has(name.toLowerCase());
}
