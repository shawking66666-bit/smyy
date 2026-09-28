import { Compass, Home, Store } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n/useI18n';
import { firstAllowedPath } from '@/lib/navigation';

/**
 * 品牌化 404 页面（石墨风）：石 mark + Cal Sans 大标题 + 返回入口。
 * 仅在未知路径（App.tsx 的 `path: '*'`）下渲染；运行时错误仍由 RouteError 兜底。
 */
export function NotFoundPage() {
	const navigate = useNavigate();
	const { user } = useAuth();
	const { t } = useTranslation();

	const home = user ? firstAllowedPath(user.permissions) : '/login';
	// 广场入口仅对持有对应权限码的用户展示（与路由守卫同口径）
	const canEnterMarket =
		!!user &&
		['space:index', 'space:agents'].every((code) => user.permissions.includes(code));

	return (
		<div className="flex h-full w-full flex-col items-center justify-center gap-6 bg-canvas p-8 text-center">
			<img src="/logo.png" alt="" className="size-16 object-contain" />
			<div className="flex flex-col gap-2">
				<h1 className="font-heading text-5xl font-semibold tracking-[-0.03em] text-ink-900">
					404
				</h1>
				<p className="text-sm text-muted-foreground">{t('notFound.description')}</p>
			</div>
			<div className="flex gap-2">
				<Button variant="outline" onClick={() => navigate(home)}>
					<Home className="size-4" />
					{t('notFound.backHome')}
				</Button>
				{canEnterMarket && (
					<Button onClick={() => navigate('/space')}>
						<Store className="size-4" />
						{t('notFound.backSpace')}
					</Button>
				)}
			</div>
			<div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
				<Compass className="size-3.5" />
				{t('common.app_title')}
			</div>
		</div>
	);
}
