import { CircleAlert, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

import { Alert, AlertDescription } from '@/components/ui/alert.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card.tsx';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field.tsx';
import { Input } from '@/components/ui/input.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import { useTranslation } from '@/i18n/useI18n.ts';
import { firstAllowedPath } from '@/lib/navigation';

interface LocationState {
	from?: { pathname: string };
}

/** 噪点纹理（feTurbulence data-uri，仅装饰） */
const NOISE_URI =
	"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E\")";

const BRAND_POINTS = ['point1', 'point2', 'point3'] as const;

export function LoginPage() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const location = useLocation();
	const { login } = useAuth();

	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [loading, setLoading] = useState(false);
	const [errorMsg, setErrorMsg] = useState('');

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setLoading(true);
		setErrorMsg('');

		try {
			// 后端真实认证：用户名密码 → JWT（Bearer token）
			const user = await login(username, password);

			const from = (location.state as LocationState)?.from?.pathname;
			if (from && from !== '/login') {
				navigate(from, { replace: true });
			} else {
				// 按权限落首个可用菜单（无「智能体广场」权限的用户不再被送进 /space）
				navigate(firstAllowedPath(user.permissions), { replace: true });
			}
		} catch (err) {
			if (err instanceof Error) {
				const msg = err.message.toLowerCase();
				if (msg.includes('401') || msg.includes('unauthorized') || msg.includes('incorrect') || msg.includes('用户名或密码')) {
					setErrorMsg(t('login.errorInvalidCredentials'));
				} else if (msg.includes('fetch') || msg.includes('network') || msg.includes('connect') || msg.includes('服务器')) {
					setErrorMsg(t('login.errorNetwork'));
				} else {
					setErrorMsg(err.message);
				}
			} else {
				setErrorMsg(t('login.errorInvalidCredentials'));
			}
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="flex min-h-dvh bg-canvas">
			{/* ── 左侧品牌面板：深石墨叙事区（lg 起展示） ── */}
			<aside className="relative hidden shrink-0 flex-col justify-between overflow-hidden bg-ink-950 p-10 text-ink-100 lg:flex lg:w-[46%] xl:w-[52%] xl:p-14">
				{/* 氛围层：冷灰辉光 + 细网格 + 噪点（不拦截交互、不被读屏） */}
				<div aria-hidden className="pointer-events-none absolute inset-0">
					<div
						className="absolute inset-0"
						style={{
							background:
								'radial-gradient(52% 42% at 18% -4%, rgba(255,255,255,0.10), transparent 70%), radial-gradient(46% 40% at 96% 108%, rgba(255,255,255,0.06), transparent 70%)',
						}}
					/>
					<div
						className="absolute inset-0"
						style={{
							backgroundImage:
								'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)',
							backgroundSize: '56px 56px',
							WebkitMaskImage:
								'radial-gradient(75% 70% at 30% 20%, black, transparent)',
							maskImage:
								'radial-gradient(75% 70% at 30% 20%, black, transparent)',
						}}
					/>
					<div
						className="absolute inset-0 opacity-[0.05] mix-blend-overlay"
						style={{ backgroundImage: NOISE_URI }}
					/>
				</div>

				{/* 品牌标识 */}
				<header className="login-rise relative flex items-center gap-3">
					<img
						src="/logo.png"
						alt=""
						className="size-10 object-contain"
					/>
					<span className="font-heading text-lg tracking-tight">
						{t('login.title')}
					</span>
				</header>

				{/* 叙事区：Cal Sans 大标题 + 能力点 */}
				<div className="relative max-w-lg">
					<p className="login-rise font-mono text-xs uppercase tracking-[0.2em] text-ink-500">
						{t('login.brandTagline')}
					</p>
					<h1
						className="login-rise mt-4 font-heading text-4xl leading-[1.15] tracking-tight text-white [text-wrap:balance] xl:text-[2.75rem]"
						style={{ animationDelay: '80ms' }}
					>
						{t('login.brandHeadline')}
					</h1>
					<p
						className="login-rise mt-4 max-w-md text-[0.9375rem] leading-relaxed text-ink-400"
						style={{ animationDelay: '160ms' }}
					>
						{t('login.brandSubhead')}
					</p>

					<ul className="mt-10 space-y-5">
						{BRAND_POINTS.map((point, i) => (
							<li
								key={point}
								className="login-rise flex items-start gap-4"
								style={{ animationDelay: `${240 + i * 80}ms` }}
							>
								<span className="mt-0.5 font-mono text-xs text-ink-500">
									{String(i + 1).padStart(2, '0')}
								</span>
								<div>
									<p className="text-sm font-medium text-ink-100">
										{t(`login.${point}Title`)}
									</p>
									<p className="mt-0.5 text-sm leading-relaxed text-ink-500">
										{t(`login.${point}Desc`)}
									</p>
								</div>
							</li>
						))}
					</ul>
				</div>

				{/* 面板页脚 */}
				<footer
					className="login-rise relative"
					style={{ animationDelay: '480ms' }}
				/>
			</aside>

			{/* ── 右侧表单面板 ── */}
			<main className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden px-6 py-10">
				{/* 极淡石墨氛围层（仅装饰） */}
				<div aria-hidden className="pointer-events-none absolute inset-0">
					<div
						className="absolute inset-0"
						style={{
							background:
								'radial-gradient(60% 45% at 50% -8%, color-mix(in srgb, var(--ink-200) 45%, transparent), transparent)',
						}}
					/>
				</div>

				<div className="login-rise relative z-10 w-full max-w-sm" style={{ animationDelay: '120ms' }}>
					<Card className="shadow-3 ring-0">
						<CardHeader>
							<CardTitle className="flex items-center gap-3 font-heading text-2xl tracking-tight">
								{/* 移动端在系统名称前展示 logo（品牌面板 lg 以下隐藏） */}
								<img
									src="/logo.png"
									alt=""
									className="size-9 object-contain lg:hidden"
								/>
								{t('login.title')}
							</CardTitle>
							<CardDescription>{t('login.subtitle')}</CardDescription>
						</CardHeader>
						<CardContent>
							<form onSubmit={handleSubmit}>
								<FieldGroup>
									<Field>
										<FieldLabel htmlFor="login-username">
											{t('login.username')}
										</FieldLabel>
										<Input
											id="login-username"
											type="text"
											placeholder={t('login.usernamePlaceholder')}
											value={username}
											onChange={(e) => setUsername(e.target.value)}
											autoComplete="username"
											required
											autoFocus
										/>
									</Field>
									<Field>
										<FieldLabel htmlFor="login-password">
											{t('login.password')}
										</FieldLabel>
										<div className="relative">
											<Input
												id="login-password"
												type={showPassword ? 'text' : 'password'}
												placeholder={t('login.passwordPlaceholder')}
												value={password}
												onChange={(e) => setPassword(e.target.value)}
												autoComplete="current-password"
												className="pr-10"
												required
											/>
											<button
												type="button"
												onClick={() => setShowPassword((v) => !v)}
												aria-label={
													showPassword
														? t('login.hidePassword')
														: t('login.showPassword')
												}
												className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-ink-400 transition-colors hover:text-ink-700"
											>
												{showPassword ? (
													<EyeOff className="size-4" />
												) : (
													<Eye className="size-4" />
												)}
											</button>
										</div>
									</Field>
									{errorMsg && (
										<Alert variant="destructive">
											<CircleAlert />
											<AlertDescription>{errorMsg}</AlertDescription>
										</Alert>
									)}
									<Field>
										<Button
											type="submit"
											className="w-full transition-transform active:scale-[0.99]"
											disabled={loading}
										>
											{loading && <Loader2 className="size-3.5 animate-spin" />}
											{loading ? t('login.loggingIn') : t('login.submit')}
										</Button>
									</Field>
								</FieldGroup>
							</form>
						</CardContent>
					</Card>
				</div>
			</main>
		</div>
	);
}
