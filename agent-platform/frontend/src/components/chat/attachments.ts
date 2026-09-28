/**
 * 会话附件（需求 1）：本地上传 → 会话工作区，模型侧只看到 @ 引用路径。
 *
 * 上传完成后返回的 ref 形如 `@uploads/<uuid>-<原名>`，随用户消息文本一起发送，
 * 由框架内置的 AtPathExpansionMiddleware 展开成 <attached_file> 注入模型上下文；
 * 模型也能用 read_file / grep / execute 直接按该相对路径读取（SESSION 命名空间
 * 会把相对路径锚定到 runtimes/{agentId}/{sessionId}/ 下）。
 *
 * 文件字节不进入对话历史：历史与 transcript 里保存的都是路径文本，UI 渲染时
 * 用 parseRefsFromText 还原成附件 chip。
 */

/** 单文件大小上限（与后端 AttachmentController 一致）。 */
export const MAX_ATTACH_BYTES = 20 * 1024 * 1024;

/**
 * 单条消息最多携带的附件数（前端限制，超出拒绝并提示）。
 *
 * 【本地改动】上游 v0.1.0 原值为 5；数学建模赛题一轮要传「题目 PDF + 多份附件」
 * 通常 6~8 个文件，5 个不够，故调高到 20。后端 AttachmentController 只校验单文件
 * 大小与扩展名，**没有数量上限**，所以改这里即可生效。
 */
export const MAX_ATTACH_COUNT = 20;

/** 模型可用的附件扩展名白名单（与后端 AttachmentController.ALLOWED_EXTENSIONS 同步）。 */
const ACCEPTED_EXTENSIONS = new Set([
	'txt', 'md', 'markdown', 'json', 'csv', 'tsv',
	'py', 'java', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'sql', 'xml', 'yaml', 'yml', 'sh',
	'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
	'png', 'jpg', 'jpeg',
]);

/** 文件选择器的 accept 列表（由同一白名单派生，保证前后端一致）。 */
export const ATTACH_ACCEPT = Array.from(ACCEPTED_EXTENSIONS, (e) => `.${e}`).join(',');

import type { ContentBlock } from '@agentscope-ai/agentscope/message';

import { ensureFreshToken, getAccessToken } from '@/api/client';

/**
 * 附件在用户消息文本里的引用形态：`@uploads/<uuid>-<原名>`（文件名允许中文等非 ASCII）。
 *
 * <p>前缀 `@` 可省略：超大附件会被后端中间件降级成无 `@` 的形态（去掉 @ 让框架的
 * @path 展开不生效、改为按需读取），两种形态都要能识别成同一个附件 chip。</p>
 */
const REF_TOKEN =
	String.raw`@?uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[A-Za-z0-9._-]+`;
const REF_PATTERN = new RegExp(REF_TOKEN, 'g');
/** 无 g 标志的副本：带 g 的正则用 test() 有 lastIndex 状态，会交替命中。 */
const REF_TEST = new RegExp(REF_TOKEN);
const REF_NAME = new RegExp(
	String.raw`@?uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[A-Za-z0-9._-]+)`,
);

/** UI 层附件块：随 ContentBlock[] 混在 TextBlock 中间传递。 */
export interface FileRef {
	type: 'file';
	/** 模型可见的完整引用，如 "@uploads/abc-需求.docx" */
	ref: string;
	name: string;
	size: number;
}

/**
 * 输入框暂存中的附件条目（已选中、处理中或已完成）。
 * {@link id} 是本次暂存的唯一身份：同名文件可被再次添加（发送后清空，可重新选），
 * 并发处理与删除都按 id 匹配，避免同名文件互相覆盖。
 */
export interface ProcessedFile {
	id: string;
	/** Original file name for display */
	name: string;
	/** File size in bytes（判重：同一文件 = 同名 + 同大小） */
	size: number;
	/** Processing status */
	status: 'processing' | 'done';
	/**
	 * The resolved block after processing (available when status === 'done'):
	 * a platform file ref (会话附件) or a content block (框架数据块等)。
	 */
	block: ContentBlock | FileRef | null;
}

/** 已选文件的判重键：同名 + 同大小视为同一文件。 */
export function fileKey(name: string, size: number): string {
	return `${size}:${name}`;
}

export function isAcceptedFile(name: string): boolean {
	const dot = name.lastIndexOf('.');
	if (dot < 0) return false;
	return ACCEPTED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** 上传单个文件；失败抛 Error（message 可直接展示给用户）。 */
export async function uploadSessionFile(args: {
	agentId: string;
	sessionId: string;
	file: File;
}): Promise<FileRef> {
	const { agentId, sessionId, file } = args;
	if (file.size > MAX_ATTACH_BYTES) {
		throw new Error(`文件超过 ${Math.round(MAX_ATTACH_BYTES / 1024 / 1024)}MB 限制`);
	}
	if (!isAcceptedFile(file.name)) {
		throw new Error(`不支持的文件类型：${file.name}`);
	}
	const form = new FormData();
	form.append('file', file);

	// access token 过期：刷新后重放一次（上传未开始前重试安全）
	const upload = async (retried: boolean): Promise<FileRef> => {
		const res = await fetch(
			`/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/attachments`,
			{
				method: 'POST',
				headers: authHeaders(),
				body: form,
			},
		);
		if (res.status === 401 && !retried && (await ensureFreshToken())) {
			return upload(true);
		}
		if (!res.ok) {
			throw new Error(`上传失败（${res.status}）`);
		}
		const json = (await res.json()) as { fileName: string; ref: string; size: number };
		return {
			type: 'file',
			ref: json.ref,
			name: json.fileName,
			size: json.size,
		};
	};
	return upload(false);
}

/**
 * 把「文本 + 附件块」拼成 AG-UI content part 的单一 text：
 * refs 依次追加在文本之后。历史/transcript 中保存的即此文本。
 */
export function composeUserText(text: string, refs: FileRef[]): string {
	if (refs.length === 0) return text;
	const lines = refs.map((r) => r.ref);
	return [text, ...lines].filter((s) => s.length > 0).join('\n');
}

/** 从消息文本还原 ref 清单（历史回读 / transcript 同步用）。 */
export function parseRefsFromText(text: string): FileRef[] {
	if (!text?.includes('@uploads/')) return [];
	const refs: FileRef[] = [];
	for (const m of text.matchAll(REF_PATTERN)) {
		const ref = m[0];
		if (refs.some((r) => r.ref === ref)) continue;
		const nameMatch = ref.match(REF_NAME);
		const name = nameMatch
			? nameMatch[1].replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/, '')
			: ref;
		refs.push({ type: 'file', ref, name, size: 0 });
	}
	return refs;
}

/** 去掉文本中的 ref 令牌，得到纯文本（chip 渲染与展示用）。 */
export function stripRefsFromText(text: string): string {
	return text.replace(REF_PATTERN, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 框架展开块：{@code AtPathExpansionMiddleware} 把 {@code @uploads/x} 引用替换成
 * 文件全文并追加在消息末尾，该展开结果会随会话记忆落进 transcript。
 */
const ATTACHED_FILE_BLOCK = /<attached_file\s+path="([^"]+)">[\s\S]*?<\/attached_file>/g;

/** 文本里是否含框架注入的展开块或附件引用。 */
export function hasAttachmentMarkup(text: string): boolean {
	return !!text && (text.includes('<attached_file') || REF_TEST.test(text));
}

/**
 * 规范化会话历史里的附件文本（渲染前必须做）。
 *
 * <p>框架把 {@code @uploads/…} 展开成 {@code <attached_file path="…">全文</attached_file>}
 * 写进会话记忆，transcript 里因此会出现整份文件原文（实测：16KB 日志展开后用户消息
 * 达 12 万字符），前端若原样渲染，用户气泡会塞满文件内容。此处把展开块还原为引用 token，
 * 交给 chip 渲染；正文里已有同一引用时直接删除块，避免重复。</p>
 */
export function normalizeAttachedFileBlocks(text: string): string {
	if (!text?.includes('<attached_file')) return text;
	return text
		.replace(ATTACHED_FILE_BLOCK, (_match, path: string) => {
			const token = path.startsWith('@') ? path : `@${path}`;
			return text.includes(token) ? '' : token;
		})
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** 人类可读的文件大小（attach chip 副标题）。 */
export function formatBytes(bytes: number): string {
	if (!bytes || bytes <= 0) return '';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function authHeaders(): Record<string, string> {
	const token = getAccessToken();
	return token ? { Authorization: `Bearer ${token}` } : {};
}