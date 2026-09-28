/**
 * Polyfill for `crypto.randomUUID` — some older browsers (e.g. Safari < 15.4)
 * and Node < 19 do not expose it. We patch it once at app entry so every
 * downstream call site works without modification.
 */
if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
	const polyfill: () => string = () =>
		'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
			const r = (Math.random() * 16) | 0;
			const v = c === 'x' ? r : (r & 0x3) | 0x8;
			return v.toString(16);
		});
	(crypto as Crypto).randomUUID = polyfill as typeof crypto.randomUUID;
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './index.css';
import './i18n';
import App from './App.tsx';
import { TooltipProvider } from '@/components/ui/tooltip.tsx';

/**
 * 运行期跟随系统主题。
 *
 * index.html 的启动脚本只在页面加载时读一次 `prefers-color-scheme`，用户在系统里切换
 * 浅色/深色（含 macOS 日落自动切换）后页面不跟随，必须刷新才生效。这里补一个 matchMedia
 * 监听：仅当用户没有显式选择过主题（localStorage 无 graphite-dark-mode）时跟随系统；
 * 有显式选择时尊重用户选择、不覆盖。
 */
const DARK_MODE_STORAGE_KEY = 'graphite-dark-mode';
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function applySystemTheme() {
	let explicit: string | null = null;
	try {
		explicit = localStorage.getItem(DARK_MODE_STORAGE_KEY);
	} catch {
		// localStorage 不可用（隐私模式等）：按系统偏好处理
	}
	const isDark = explicit ? explicit === 'true' : systemTheme.matches;
	document.documentElement.classList.toggle('dark', isDark);
}

systemTheme.addEventListener('change', applySystemTheme);

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<TooltipProvider>
			<App />
		</TooltipProvider>
	</StrictMode>,
);
