import type { ArtifactNode } from '@/api';

/**
 * 正文里产物路径的识别与链接化。
 *
 * 模型写路径时几乎总是写**绝对路径**（实测同一个会话里
 * `/Volumes/…/runtimes/{agentId}/{sessionId|sub-xxx}/全局DB/…md` 出现 174 次，
 * 相对写法只有 34 次），而产物树与 `/artifacts/content` 用的都是**会话内相对路径**
 * （`全局DB/…md` 或 `sub-xxx/全局DB/…md`）。后端 `validateRelPath` 只去掉开头的 `/`，
 * 把绝对路径原样传过去必然 404，所以必须在前端归一化。
 *
 * 归一化策略是**对已知文件集合做后缀匹配**而不是猜运行时根前缀：不依赖部署路径，
 * 也不会把 `/usr/local/bin/foo` 之类无关路径误判成产物。
 */

/** 自定义协议：约定式链接 `[名称](artifact:<相对路径>)`，与自动识别并存。 */
export const ARTIFACT_LINK_SCHEME = 'artifact:';

/** 递归收集产物树里的文件路径（目录不计）。 */
export function collectFilePaths(nodes: ArtifactNode[], out: string[] = []): string[] {
	for (const node of nodes) {
		if (node.type === 'file') {
			out.push(node.path);
		}
		if (node.children && node.children.length > 0) {
			collectFilePaths(node.children, out);
		}
	}
	return out;
}

/** 候选片段里不允许出现的字符：空白、反引号、中英文标点与包裹符。 */
const CANDIDATE_TAIL = String.raw`\s\`"'\u3000-\u303F\uFF01-\uFF65，。；：、！？（）()[\]{}<>|｜`;

/** 行内代码 span 优先匹配，避免把 `` `路径` `` 里的链接渲染成字面量。 */
const TOKEN = new RegExp(String.raw`(\`[^\`\n]+\`)|([^${CANDIDATE_TAIL}]+)`, 'g');

const HAS_EXT = /\.[A-Za-z0-9]{1,10}$/;

/** 包裹在路径外层的标点：模型常写成 `路径`。 或 （路径）。 */
const LEADING_JUNK = /^[（("'`【]+/;
const TRAILING_JUNK = /[）)"'`。，,；;：:！!？?】]+$/;

/**
 * 把一段文本解析为产物相对路径；命中不了返回 `null`（调用方应保持原文，不做误导性链接）。
 */
export function resolveArtifactPath(raw: string, filePaths: Set<string>): string | null {
	if (filePaths.size === 0) return null;
	let text = raw.replace(/\\/g, '/');
	text = text.replace(LEADING_JUNK, '').replace(TRAILING_JUNK, '');
	if (!text) return null;
	// 纯文件名（无分隔符）除非正好是根级产物，否则不认——避免把泛指的 "README.md" 链到文件
	if (!text.includes('/') && !HAS_EXT.test(text)) return null;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null; // http(s):// 之类的 URL 不是产物

	const segments = text.split('/').filter(Boolean);
	// 从最长到最短逐个后缀比对：绝对路径的最长命中就是树里的相对路径
	for (let i = 0; i < segments.length; i++) {
		const candidate = segments.slice(i).join('/');
		if (filePaths.has(candidate)) return candidate;
	}
	return null;
}

function basename(relPath: string): string {
	const parts = relPath.split('/');
	return parts[parts.length - 1] || relPath;
}

/**
 * 把 markdown 里可识别的产物路径改写成约定式链接。
 *
 * 围栏代码块整段跳过（里面出现的路径往往是示例/代码，不该变成可点链接）。
 * `filePaths` 为空（树还没加载）时原样返回。
 */
export function linkifyArtifactPaths(markdown: string, filePaths: Set<string>): string {
	if (filePaths.size === 0 || !markdown) return markdown;
	// 快速判定：连路径分隔符和扩展名点号都没有，直接跳过整段扫描
	if (!markdown.includes('/') && !markdown.includes('.')) return markdown;

	const lines = markdown.split('\n');
	let inFence = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (/^\s*(```|~~~)/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;
		lines[i] = line.replace(TOKEN, (token, codeSpan?: string, bare?: string) => {
			if (codeSpan) {
				const rel = resolveArtifactPath(codeSpan, filePaths);
				if (!rel) return token;
				// 命中就整段替换（含反引号），否则链接会被当成代码字面量
				return `[${basename(rel)}](${ARTIFACT_LINK_SCHEME}${rel})`;
			}
			const rel = resolveArtifactPath(bare ?? '', filePaths);
			if (!rel) return token;
			return `[${basename(rel)}](${ARTIFACT_LINK_SCHEME}${rel})`;
		});
	}
	return lines.join('\n');
}
