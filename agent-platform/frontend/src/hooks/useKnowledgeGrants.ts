import { useCallback, useEffect, useState } from 'react';

import { knowledgeBaseApi } from '@/api';
import type { CreateGrantRequest, GrantView, GroupSummary } from '@/api';

interface GrantsState {
	grants: GrantView[];
	groups: GroupSummary[];
	loading: boolean;
	error: Error | null;
}

/**
 * Owns the grant list + grantable groups for a single knowledge base.
 *
 * Grant management is restricted to the owner / an admin server-side; the UI
 * gates the panel on that condition and lets the server enforce it.
 */
export function useKnowledgeGrants(knowledgeBaseId: string | null) {
	const [state, setState] = useState<GrantsState>({
		grants: [],
		groups: [],
		loading: false,
		error: null,
	});

	const refetch = useCallback(async () => {
		if (!knowledgeBaseId) {
			setState({ grants: [], groups: [], loading: false, error: null });
			return;
		}
		setState((s) => ({ ...s, loading: true, error: null }));
		try {
			const res = await knowledgeBaseApi.listGrants(knowledgeBaseId);
			setState({
				grants: res.grants,
				groups: res.groups,
				loading: false,
				error: null,
			});
		} catch (e) {
			setState((s) => ({ ...s, loading: false, error: e as Error }));
		}
	}, [knowledgeBaseId]);

	useEffect(() => {
		void refetch();
	}, [refetch]);

	const createGrant = useCallback(
		async (body: CreateGrantRequest) => {
			if (!knowledgeBaseId) throw new Error('no knowledge base');
			const grant = await knowledgeBaseApi.createGrant(knowledgeBaseId, body);
			await refetch();
			return grant;
		},
		[knowledgeBaseId, refetch],
	);

	const deleteGrant = useCallback(
		async (grantId: string) => {
			if (!knowledgeBaseId) return;
			await knowledgeBaseApi.deleteGrant(knowledgeBaseId, grantId);
			await refetch();
		},
		[knowledgeBaseId, refetch],
	);

	return { ...state, refetch, createGrant, deleteGrant };
}
