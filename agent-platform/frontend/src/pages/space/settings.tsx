import { UserRound } from 'lucide-react';

import { useAuth } from '@/hooks/useAuth';

/**
 * 设置 — 终端用户个人设置页（个人信息；退出登录已移至侧边栏底部图标）。
 */
export function SettingsPage() {
	const { user } = useAuth();

	return (
		<div className="h-full flex flex-col bg-canvas">
			<header className="flex h-14 items-center justify-between px-6 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<h1 className="text-lg font-semibold tracking-[-0.01em]">设置</h1>
			</header>

			<main className="flex-1 overflow-auto p-6">
				<div className="mx-auto max-w-2xl space-y-6">
					<section className="rounded-lg bg-card p-5 shadow-1">
						<h2 className="mb-4 text-sm font-semibold text-ink-900">个人信息</h2>
						<div className="flex items-center gap-3">
							<div className="grid size-12 shrink-0 place-items-center rounded-[12px] bg-ink-800 text-white dark:bg-ink-200 dark:text-white">
								<UserRound className="size-5" />
							</div>
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2">
									<span className="truncate text-[15px] font-semibold text-ink-900">
										{user?.username}
									</span>
								</div>
								<div className="mt-0.5 text-xs text-muted-foreground">
									登录智能体广场，随时调用已发布的智能体完成任务。
								</div>
							</div>
						</div>
					</section>
				</div>
			</main>
		</div>
	);
}
