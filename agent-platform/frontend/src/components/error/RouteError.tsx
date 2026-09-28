import { useEffect } from 'react';
import { Compass } from 'lucide-react';
import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n/useI18n';

/**
 * Reduce an unknown route error to a one-line, human-readable detail.
 * Returns `null` when there is nothing meaningful to show (e.g. a
 * nullish throw or a plain object), so the caller can hide the detail
 * box instead of rendering "null" / "[object Object]".
 */
function formatErrorDetail(error: unknown): string | null {
	if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
	if (error instanceof Error) return error.message || null;
	if (typeof error === 'string') return error || null;
	if (typeof error === 'number' || typeof error === 'boolean') return String(error);
	return null;
}

/**
 * Route-level error boundary. React Router renders this in place of the
 * crashed route element instead of its bare developer overlay, so end
 * users get a friendly, localized message plus recovery actions (retry /
 * go home) rather than a raw stack trace. The full error (with stack) is
 * still logged to the console for developers.
 *
 * 视觉与 NotFound 404 页保持同一品牌风格：logo mark + 大号标题 + 返回入口；
 * 技术细节收进默认折叠的 <details>（控制台始终有完整错误）。
 */
export function RouteError() {
	const error = useRouteError();
	const navigate = useNavigate();
	const { t } = useTranslation();

	useEffect(() => {
		console.error(error);
	}, [error]);

	const detail = formatErrorDetail(error);

	return (
		<div className="flex h-full w-full flex-col items-center justify-center gap-6 bg-canvas p-8 text-center">
			<img src="/logo.png" alt="" className="size-16 object-contain" />
			<div className="flex flex-col gap-2" role="alert">
				<h1 className="font-heading text-5xl font-semibold tracking-[-0.03em] text-ink-900">
					{t('common.error')}
				</h1>
				<p className="text-sm text-muted-foreground">{t('error.description')}</p>
			</div>
			{detail && (
				<details className="max-w-md text-left text-xs text-muted-foreground">
					<summary className="cursor-pointer select-none hover:text-ink-700">
						{t('common.information')}
					</summary>
					<pre className="bg-muted mt-2 overflow-auto rounded-md p-3 whitespace-pre-wrap">
						{detail}
					</pre>
				</details>
			)}
			<div className="flex gap-2">
				<Button variant="outline" onClick={() => navigate(0)}>
					{t('error.retry')}
				</Button>
				<Button onClick={() => navigate('/')}>{t('error.home')}</Button>
			</div>
			<div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
				<Compass className="size-3.5" />
				{t('common.app_title')}
			</div>
		</div>
	);
}
