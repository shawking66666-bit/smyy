import { useCallback, useEffect, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformSkill } from '@/api/platform';

/**
 * 平台技能库（Java 后端 `/api/skills`，全局共享）。
 *
 * 技能广场的「我的技能」面板数据源；导入技能仓库条目后经这里刷新。
 */
export function usePlatformSkills() {
	const [skills, setSkills] = useState<PlatformSkill[]>([]);
	// Starts true: the first paint happens before the effect fires, and
	// a false start would flash the empty state before the spinner.
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<Error | null>(null);

	const refetch = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			setSkills(await platformApi.listSkills({ size: 200 }));
		} catch (e) {
			setError(e as Error);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		refetch();
	}, [refetch]);

	const remove = useCallback(
		async (skillId: string) => {
			await platformApi.removeSkill(skillId);
			await refetch();
		},
		[refetch],
	);

	return { skills, loading, error, refetch, remove };
}
