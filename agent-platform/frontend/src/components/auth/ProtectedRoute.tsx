import { toast } from 'sonner';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, type ReactNode } from 'react';

import { useAuth } from '@/hooks/useAuth';
import { firstAllowedPath } from '@/lib/navigation';

interface Props {
	children?: ReactNode;
	/**
	 * 访问当前路由所需的权限码。
	 * 传入多个权限码时，用户必须全部拥有才能访问。
	 */
	permissions?: string[];
	/** Where to redirect when unauthenticated. Default: /login */
	redirectTo?: string;
	/**
	 * 已登录但权限不足时跳转的位置。
	 * 默认按菜单顺序回落到用户首个可用的菜单路由（无任何可用菜单时落个人设置页），
	 * 避免固定跳 /space 造成的「无权限仍进广场」或重定向环。
	 */
	permissionDeniedRedirect?: string;
}

interface PermissionDeniedRedirectProps {
	to: string;
}

/**
 * 用户已经登录，但缺少访问当前路由所需的权限。
 *
 * 使用独立组件执行 Toast 和跳转，避免在 ProtectedRoute 渲染过程中
 * 直接触发副作用。固定 Toast id 可以避免 React StrictMode 重复提示。
 */
function PermissionDeniedRedirect({ to }: PermissionDeniedRedirectProps) {
	const navigate = useNavigate();

	useEffect(() => {
		toast.error('403 · 暂无访问权限', {
			id: 'route-permission-denied',
			description: '当前账号无法访问该页面，已为你返回可用页面。',
			duration: 2000,
			position: 'top-center',
		});

		navigate(to, { replace: true });
	}, [navigate, to]);

	return null;
}

export function ProtectedRoute({
	children,
	permissions,
	redirectTo = '/login',
	permissionDeniedRedirect,
}: Props) {
	const { user, loading, isAuthenticated } = useAuth();
	const location = useLocation();

	if (loading) {
		// Still checking auth state — show nothing to avoid flash
		return null;
	}

	if (!isAuthenticated || !user) {
		return <Navigate to={redirectTo} state={{ from: location }} replace />;
	}

	/**
	 * 路由权限采用“全部满足”规则。
	 *
	 * 不传 permissions 表示当前路由只要求登录；
	 * 传入 permissions 后，数组中的每一个权限码都必须存在。
	 */
	const hasRequiredPermissions =
		!permissions ||
		permissions.every((code) => user.permissions.includes(code));

	if (!hasRequiredPermissions) {
		const deniedTo =
			permissionDeniedRedirect ?? firstAllowedPath(user.permissions);
		return <PermissionDeniedRedirect to={deniedTo} />;
	}

	return <>{children ?? <Outlet />}</>;
}
