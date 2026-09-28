import { ApiError, client, ensureFreshToken, getAccessToken } from './client';
import type {
	CreateGrantRequest,
	CreateKnowledgeBaseRequest,
	GrantView,
	KnowledgeBaseView,
	ListGrantsResponse,
	ListKnowledgeBasesResponse,
	ListKnowledgeDocumentsResponse,
	ListKnowledgeDocumentStatusResponse,
	SearchKnowledgeBaseRequest,
	SearchKnowledgeBaseResponse,
	UpdateKnowledgeBaseRequest,
	UploadKnowledgeDocumentResponse,
} from './types';

/**
 * Callback invoked while bytes are pushed across the wire.
 *
 * - `loaded` — bytes already sent.
 * - `total` — total bytes (may be 0 when the browser cannot compute it,
 *   e.g. for chunked encodings).
 */
export interface UploadProgress {
	loaded: number;
	total: number;
}

export interface UploadDocumentOptions {
	/** Fired with byte-level progress while the body is streamed. */
	onProgress?: (progress: UploadProgress) => void;
	/**
	 * Caller-supplied abort signal. Aborting before the server has
	 * responded rejects the returned promise with a `DOMException` of
	 * `name === "AbortError"`; aborting after a response has come back
	 * is a no-op.
	 */
	signal?: AbortSignal;
}

/**
 * XHR-based upload — `fetch` does not surface byte-level send
 * progress in any current browser, so multipart uploads that drive a
 * progress UI have to fall back to XMLHttpRequest.
 */
function uploadDocumentXhr(
	knowledgeBaseId: string,
	file: File,
	options: UploadDocumentOptions = {},
): Promise<UploadKnowledgeDocumentResponse> {
	const { onProgress, signal } = options;
	const formData = new FormData();
	formData.append('file', file);

	return new Promise((resolve, reject) => {
		// 401 时先刷新 token 再重放一次（未收到响应前重试安全）
		const send = (retried: boolean) => {
			if (signal?.aborted) {
				reject(new DOMException('Aborted', 'AbortError'));
				return;
			}

			const xhr = new XMLHttpRequest();
			const url = new URL(`/api/knowledge-bases/${knowledgeBaseId}/documents`, window.location.origin);
			xhr.open('POST', url.toString(), true);
			const token = getAccessToken();
			if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

			const onAbort = () => xhr.abort();
			signal?.addEventListener('abort', onAbort, { once: true });

			const cleanup = () => signal?.removeEventListener('abort', onAbort);

			if (xhr.upload && onProgress) {
				xhr.upload.onprogress = (e) => {
					onProgress({
						loaded: e.loaded,
						total: e.lengthComputable ? e.total : 0,
					});
				};
			}

			xhr.onload = () => {
				cleanup();
				if (xhr.status >= 200 && xhr.status < 300) {
					try {
						resolve(JSON.parse(xhr.responseText) as UploadKnowledgeDocumentResponse);
					} catch (e) {
						reject(e);
					}
					return;
				}
				// access token 过期：刷新换新后重放一次；刷新失败会清空会话并跳转登录页
				if (xhr.status === 401 && !retried) {
					void ensureFreshToken().then((refreshed) => {
						if (refreshed) send(true);
						else reject(new ApiError(401, '登录已过期，请重新登录'));
					});
					return;
				}
				let detail = xhr.responseText || xhr.statusText;
				try {
					const json = JSON.parse(xhr.responseText) as {
						detail?: unknown;
					};
					if (typeof json.detail === 'string') detail = json.detail;
					else if (json.detail !== undefined) detail = JSON.stringify(json.detail);
				} catch {
					// keep raw text
				}
				reject(new ApiError(xhr.status, detail));
			};
			xhr.onerror = () => {
				cleanup();
				reject(new ApiError(0, 'Network error'));
			};
			xhr.onabort = () => {
				cleanup();
				reject(new DOMException('Aborted', 'AbortError'));
			};

			xhr.send(formData);
		};

		send(false);
	});
}

/**
 * Client for the `/knowledge-bases` router.
 */
export const knowledgeBaseApi = {
	/**
	 * 标签筛选：tag = 标签 id；scope 归属范围筛选（PLATFORM/PERSONAL）；
	 * 均不传返回全部可见知识库。
	 */
	list: (tag?: string, scope?: 'PLATFORM' | 'PERSONAL') => {
		const params = new URLSearchParams();
		if (tag) params.set('tag', tag);
		if (scope) params.set('scope', scope);
		const qs = params.toString();
		return client.get<ListKnowledgeBasesResponse>(
			qs ? `/api/knowledge-bases?${qs}` : '/api/knowledge-bases',
		);
	},

	/** 个人库创建（scope 固定 PERSONAL，任何登录用户可建）。 */
	create: (body: CreateKnowledgeBaseRequest) =>
		client.post<KnowledgeBaseView>('/api/knowledge-bases', body),

	/** 平台库创建（scope 固定 PLATFORM，需 knowledge:manage 权限码，缺码 403）。 */
	createPlatform: (body: CreateKnowledgeBaseRequest) =>
		client.post<KnowledgeBaseView>('/api/knowledge-bases/platform', body),

	/** Fetch a single knowledge base by id. */
	get: (knowledgeBaseId: string) =>
		client.get<KnowledgeBaseView>(`/api/knowledge-bases/${knowledgeBaseId}`),

	/** List grants + grantable groups (owner/admin only). */
	listGrants: (knowledgeBaseId: string) =>
		client.get<ListGrantsResponse>(`/api/knowledge-bases/${knowledgeBaseId}/grants`),

	/** Add a user/group grant (owner/admin only). */
	createGrant: (knowledgeBaseId: string, body: CreateGrantRequest) =>
		client.post<GrantView>(`/api/knowledge-bases/${knowledgeBaseId}/grants`, body),

	/** Remove a grant by id (owner/admin only). */
	deleteGrant: (knowledgeBaseId: string, grantId: string) =>
		client.delete(`/api/knowledge-bases/${knowledgeBaseId}/grants/${grantId}`),

	update: (knowledgeBaseId: string, body: UpdateKnowledgeBaseRequest) =>
		client.put<KnowledgeBaseView>(`/api/knowledge-bases/${knowledgeBaseId}`, body),

	delete: (knowledgeBaseId: string) => client.delete(`/api/knowledge-bases/${knowledgeBaseId}`),

	/** List every document registered against a knowledge base. */
	listDocuments: (knowledgeBaseId: string) =>
		client.get<ListKnowledgeDocumentsResponse>(`/api/knowledge-bases/${knowledgeBaseId}/documents`),

	/**
	 * Batch-query lifecycle status for a list of documents.
	 *
	 * Missing ids are silently omitted by the server, so the response
	 * may be shorter than the input. An empty `ids` short-circuits
	 * locally — the backend treats an empty list as a 200 with
	 * `items: []`, but skipping the round-trip is friendlier to the
	 * polling loop.
	 */
	getDocumentStatus: (knowledgeBaseId: string, ids: string[]) => {
		if (ids.length === 0) {
			return Promise.resolve<ListKnowledgeDocumentStatusResponse>({
				items: [],
			});
		}
		return client.get<ListKnowledgeDocumentStatusResponse>(
			`/api/knowledge-bases/${knowledgeBaseId}/documents/status`,
			{ ids: ids.join(',') },
		);
	},

	uploadDocument: (knowledgeBaseId: string, file: File, options?: UploadDocumentOptions) =>
		uploadDocumentXhr(knowledgeBaseId, file, options),

	deleteDocument: (knowledgeBaseId: string, documentId: string) =>
		client.delete(`/api/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`),

	search: (knowledgeBaseId: string, body: SearchKnowledgeBaseRequest) =>
		client.post<SearchKnowledgeBaseResponse>(
			`/api/knowledge-bases/${knowledgeBaseId}/search`,
			body,
		),
};
