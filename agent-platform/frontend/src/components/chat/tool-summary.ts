import {
	BookOpen,
	Bot,
	Brain,
	Cable,
	ClipboardList,
	FilePlus,
	FileSearch,
	FileText,
	Flag,
	Folder,
	FolderSearch,
	Globe,
	LayoutPanelTop,
	Link,
	ListChecks,
	ListTodo,
	Map,
	Search,
	Send,
	ShieldCheck,
	Sparkles,
	SquarePen,
	Terminal,
	Wrench,
	XCircle,
	type LucideIcon,
} from 'lucide-react';

/**
 * 工具名 → 图标。平台工具多为 DB 动态注册，名称不受控，
 * 因此先查精确表、再走关键词启发式，最后回落到 Wrench。
 */
const TOOL_ICONS: Record<string, LucideIcon> = {
	// 子智能体（编排调度）：创建/生成 vs 发送消息 区分
	agent_spawn: Bot,
	agent_generate: Sparkles,
	agent_send: Send,
	agent_list: Bot,
	// Skill 加载
	load_skill_through_path: BookOpen,
	read_skill: BookOpen,
	skill_manage: BookOpen,
	// 后台任务：查询/列表/取消 区分
	task_output: FileSearch,
	task_list: ListTodo,
	task_cancel: XCircle,
	wait_async_results: ListTodo,
	// 记忆
	memory_save: Brain,
	// 命令执行
	bash: Terminal,
	shell: Terminal,
	run_command: Terminal,
	execute: Terminal,
	exec: Terminal,
	// 文件读写
	read_file: FileText,
	read: FileText,
	write_file: FilePlus,
	create_file: FilePlus,
	write: FilePlus,
	edit_file: SquarePen,
	edit: SquarePen,
	// 检索
	grep: Search,
	search: Search,
	glob: FolderSearch,
	list_directory: Folder,
	ls: Folder,
	// 网络 / 知识
	web_search: Globe,
	bocha_web_search: Globe,
	web_fetch: Link,
	knowledge_search: BookOpen,
	knowledge: BookOpen,
	// 任务 / 计划：计划三件套细分
	task_create: ListTodo,
	task_update: ListTodo,
	update_plan: ListChecks,
	plan_enter: Map,
	plan_write: ListChecks,
	plan_exit: Flag,
	plan: ListChecks,
	todo_write: ListChecks,
	// 平台 UI 工具：表单 vs 审批闸门 区分
	ui_card: LayoutPanelTop,
	ui_form: ClipboardList,
	ui_form_advanced: ClipboardList,
	ui_gate: ShieldCheck,
};

/** 关键词 → 图标，按数组顺序匹配（先命中者优先）。 */
const KEYWORD_ICONS: Array<[RegExp, LucideIcon]> = [
	[/^mcp__/i, Cable], // MCP 工具命名约定：mcp__<server>__<tool>
	[/^(bash|shell|cmd|command|exec|run|terminal)/i, Terminal],
	[/(search|query|find|grep|lookup|检索|查询|搜索)/i, Search],
	[/(read|get|fetch|view|show|load|读|查看|获取)/i, FileText],
	[/(write|create|new|save|put|写|创建|新建|保存)/i, FilePlus],
	[/(edit|update|modify|patch|replace|改|编辑|更新|修改)/i, SquarePen],
	[/(list|dir|folder|browse|目录|列出)/i, Folder],
	[/(glob|match|pattern|匹配)/i, FolderSearch],
	[/(web|http|url|browser|网络|网页)/i, Globe],
	[/(knowledge|rag|doc|wiki|知识)/i, BookOpen],
	[/(task|todo|checklist|任务)/i, ListTodo],
	[/(plan|计划)/i, ListChecks],
	[/(card|panel|卡片)/i, LayoutPanelTop],
	[/(form|表单)/i, ClipboardList],
];

/** 取工具图标；未识别回落到 Wrench。 */
export function toolIcon(name: string): LucideIcon {
	const exact = TOOL_ICONS[name];
	if (exact) return exact;
	for (const [pattern, icon] of KEYWORD_ICONS) {
		if (pattern.test(name)) return icon;
	}
	return Wrench;
}

function truncate(value: string, max: number): string {
	const flat = value.replace(/\s+/g, ' ').trim();
	return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function str(input: Record<string, unknown> | undefined, key: string): string {
	const value = input?.[key];
	if (typeof value === 'string') return value;
	if (value == null) return '';
	return String(value);
}

/** Narrow an unknown array element to a plain object (tool args are untyped). */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function countOf(input: Record<string, unknown> | undefined, key: string): number | null {
	const value = input?.[key];
	return Array.isArray(value) ? value.length : null;
}

/** 首个非空参数的紧凑摘要，用于未识别工具。 */
function firstParam(input: Record<string, unknown> | undefined): string {
	if (!input) return '';
	for (const [key, value] of Object.entries(input)) {
		if (value == null || value === '') continue;
		if (typeof value === 'object') continue;
		const text = String(value);
		return text.length > 40 ? `${key}` : text;
	}
	return '';
}

/**
 * 把工具名 + 入参翻译成一行自然语言描述（对齐 WorkBuddy 对话流：
 * 工具调用以 "动词 + 宾语" 的单行呈现，不裸出 tool name 与 JSON）。
 */
export function summarizeTool(name: string, input?: Record<string, unknown>): string {
	const path = str(input, 'path') || str(input, 'file') || str(input, 'file_path');
	const pattern = str(input, 'pattern');
	const query = str(input, 'query') || str(input, 'q');
	const command = str(input, 'command') || str(input, 'cmd');

	switch (name) {
		case 'agent_spawn':
			return str(input, 'agent_id')
				? `调度子智能体：${truncate(str(input, 'agent_id'), 40)}`
				: '调度子智能体';

		case 'agent_send':
			return str(input, 'agent_id')
				? `追问子智能体：${truncate(str(input, 'agent_id'), 40)}`
				: '追问子智能体';

		case 'agent_list':
			return '列出子智能体';

		case 'load_skill_through_path':
		case 'read_skill':
			return path ? `加载技能：${truncate(path, 52)}` : '加载技能';

		case 'task_output':
			return str(input, 'task_id')
				? `查询子任务：${truncate(str(input, 'task_id'), 44)}`
				: '查询子任务';

		case 'task_list':
			return '列出后台任务';

		case 'task_cancel':
			return str(input, 'task_id')
				? `取消子任务：${truncate(str(input, 'task_id'), 44)}`
				: '取消子任务';

		case 'wait_async_results':
			return '等待后台任务结果';

		case 'bash':
		case 'shell':
		case 'run_command':
		case 'execute':
		case 'exec':
			return command ? `运行命令：${truncate(command, 52)}` : '运行命令';

		case 'read_file':
		case 'read':
			return path ? `读取文件：${truncate(path, 56)}` : '读取文件';

		case 'write_file':
		case 'create_file':
		case 'write':
			return path ? `写入文件：${truncate(path, 56)}` : '写入文件';

		case 'edit_file':
		case 'edit':
			return path ? `编辑文件：${truncate(path, 56)}` : '编辑文件';

		case 'grep':
		case 'search':
			return pattern ? `搜索：${truncate(pattern, 48)}` : '搜索';

		case 'glob':
			return pattern ? `匹配文件：${truncate(pattern, 48)}` : '匹配文件';

		case 'list_directory':
		case 'ls':
			return path ? `列出目录：${truncate(path, 52)}` : '列出目录';

		case 'web_search':
			return query ? `搜索网络：${truncate(query, 48)}` : '搜索网络';

		case 'web_fetch':
			return str(input, 'url') ? `抓取网页：${truncate(str(input, 'url'), 52)}` : '抓取网页';

		case 'knowledge_search':
		case 'knowledge':
			return query ? `检索知识库：${truncate(query, 48)}` : '检索知识库';

		case 'task_create':
			return str(input, 'title')
				? `新建任务：${truncate(str(input, 'title'), 44)}`
				: '新建任务';

		case 'task_update':
			return str(input, 'title')
				? `更新任务：${truncate(str(input, 'title'), 44)}`
				: '更新任务';

		case 'update_plan':
		case 'plan': {
			const steps = countOf(input, 'steps') ?? countOf(input, 'plan');
			return steps == null ? '更新计划' : `更新计划：${steps} 步`;
		}

		// 计划模式的任务清单（framework: io.agentscope.core.tool.builtin.TodoTools）：
		// 入参 {todos:[{content,status,priority}]}，每推进一个 step 就整体重写一次。
		// 不渲染成多行清单——对话流约定所有工具调用都是「动词 + 宾语」单行（见本函数
		// 头注释），这里给出进度与当前项即可。
		case 'todo_write': {
			const raw = input?.todos;
			if (!Array.isArray(raw) || raw.length === 0) return '更新任务清单';
			const items = raw.filter(isRecord);
			if (items.length === 0) return '更新任务清单';
			const done = items.filter((item) => item.status === 'completed').length;
			const current = items.find(
				(item) => item.status === 'in_progress' || item.status === 'in-progress',
			);
			const head = `更新任务清单：${done}/${items.length} 项已完成`;
			const currentText = typeof current?.content === 'string' ? current.content : '';
			return currentText ? `${head}，当前：${truncate(currentText, 32)}` : head;
		}

		case 'ui_form':
		case 'ui_form_advanced':
		case 'ui_gate':
			return str(input, 'title') ? `填写表单：${truncate(str(input, 'title'), 40)}` : '填写表单';

		case 'ui_card':
			return str(input, 'title') ? `展示卡片：${truncate(str(input, 'title'), 40)}` : '展示卡片';

		default: {
			// 动态注册工具：用工具名 + 首参，避免裸 JSON
			const param = firstParam(input);
			return param ? `${name}：${truncate(param, 44)}` : name;
		}
	}
}
