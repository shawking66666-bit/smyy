import { useEffect, useState } from 'react';

import { credentialApi, embeddingModelApi } from '@/api';
import type { EmbeddingModelCard } from '@/api';

/**
 * 平台内建 embedding 模型目录（跨供应商合并去重）。
 *
 * 数据源与凭证页「可用模型」一致：先经 /api/credentials/schemas 枚举供应商
 * 类型，再逐个拉 /api/embedding-models?provider=<type>（未登记的供应商返回
 * 空列表而非报错）。知识库新建/编辑弹窗的「Embedding 模型」下拉用这份清单；
 * KB 的 embedding 调用走 openai-compatible 出口，各供应商目录里的模型均可
 * 经兼容端点调用。仅保留 status=active 的模型。
 */
export function useEmbeddingModelCatalog(enabled: boolean) {
	const [models, setModels] = useState<EmbeddingModelCard[]>([]);
	const [loading, setLoading] = useState(false);

	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		setLoading(true);
		credentialApi
			.schemas()
			.then((res) =>
				Promise.all(
					res.schemas.map((schema) => {
						const provider = schema.properties.type?.const as string | undefined;
						if (!provider) return [] as EmbeddingModelCard[];
						return embeddingModelApi
							.list(provider)
							.then((r) => r.models)
							.catch(() => [] as EmbeddingModelCard[]);
					}),
				),
			)
			.then((lists) => {
				if (cancelled) return;
				const seen = new Set<string>();
				const merged: EmbeddingModelCard[] = [];
				for (const list of lists) {
					for (const card of list) {
						if (card.status !== 'active' || seen.has(card.name)) continue;
						seen.add(card.name);
						merged.push(card);
					}
				}
				setModels(merged);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [enabled]);

	return { models, loading };
}
