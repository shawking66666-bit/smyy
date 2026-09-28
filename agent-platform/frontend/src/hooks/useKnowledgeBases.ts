import { useCallback, useEffect, useState } from 'react';

import { knowledgeBaseApi } from '@/api';
import type {
	CreateKnowledgeBaseRequest,
	KnowledgeBaseScope,
	KnowledgeBaseView,
	SearchKnowledgeBaseRequest,
	UpdateKnowledgeBaseRequest,
} from '@/api';

/**
 * Knowledge base CRUD + search wrapper.
 *
 * Loads the caller's knowledge bases from `/knowledge-bases/` on mount
 * and refetches after every mutation, so the UI stays consistent with
 * the server-side state.
 *
 * @param scope 归属范围过滤（ PLATFORM=平台库 / PERSONAL=个人库），
 *              透传给列表接口；不传 = 全部可见知识库。
 */
export function useKnowledgeBases(scope?: KnowledgeBaseScope) {
	const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseView[]>([]);
	const [loading, setLoading] = useState(false);
	const [creating, setCreating] = useState(false);
	const [error, setError] = useState<Error | null>(null);

	const refetch = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const { knowledgeBases } = await knowledgeBaseApi.list(undefined, scope);
			setKnowledgeBases(knowledgeBases);
		} catch (e) {
			setError(e as Error);
		} finally {
			setLoading(false);
		}
	}, [scope]);

	useEffect(() => {
		refetch();
	}, [refetch]);

	/** Create a new personal knowledge base and refresh the list. */
	const create = useCallback(
		async (body: CreateKnowledgeBaseRequest): Promise<string> => {
			setCreating(true);
			setError(null);
			try {
			const view = await knowledgeBaseApi.create(body);
			await refetch();
			return view.id;
			} catch (e) {
				setError(e as Error);
				throw e;
			} finally {
				setCreating(false);
			}
		},
		[refetch],
	);

	/** Create a platform knowledge base（需 knowledge:manage，缺码后端 403）and refresh the list. */
	const createPlatform = useCallback(
		async (body: CreateKnowledgeBaseRequest): Promise<string> => {
			setCreating(true);
			setError(null);
			try {
				const view = await knowledgeBaseApi.createPlatform(body);
				await refetch();
				return view.id;
			} catch (e) {
				setError(e as Error);
				throw e;
			} finally {
				setCreating(false);
			}
		},
		[refetch],
	);

	/** Permanently delete a knowledge base and refresh the list. */
	const remove = useCallback(
		async (knowledgeBaseId: string) => {
			await knowledgeBaseApi.delete(knowledgeBaseId);
			await refetch();
		},
		[refetch],
	);

	/** Update mutable fields on a knowledge base and refresh the list. */
	const update = useCallback(
		async (
			knowledgeBaseId: string,
			body: UpdateKnowledgeBaseRequest,
		): Promise<KnowledgeBaseView> => {
			const view = await knowledgeBaseApi.update(knowledgeBaseId, body);
			await refetch();
			return view;
		},
		[refetch],
	);

	/** Upload a document into a knowledge base. */
	const uploadDocument = useCallback(
		(knowledgeBaseId: string, file: File) =>
			knowledgeBaseApi.uploadDocument(knowledgeBaseId, file),
		[],
	);

	/** Delete a document from a knowledge base. */
	const deleteDocument = useCallback(
		(knowledgeBaseId: string, documentId: string) =>
			knowledgeBaseApi.deleteDocument(knowledgeBaseId, documentId),
		[],
	);

	/** Search a knowledge base by natural-language query. */
	const search = useCallback(
		(knowledgeBaseId: string, body: SearchKnowledgeBaseRequest) =>
			knowledgeBaseApi.search(knowledgeBaseId, body),
		[],
	);

	return {
		knowledgeBases,
		loading,
		creating,
		error,
		refetch,
		create,
		createPlatform,
		remove,
		update,
		uploadDocument,
		deleteDocument,
		search,
	};
}
