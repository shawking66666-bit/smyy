import path from 'path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import svgr from 'vite-plugin-svgr';

export default defineConfig({
	plugins: [react(), tailwindcss(), svgr()],
	server: {
		host: '0.0.0.0',
		port: 5174,
		strictPort: true,
		proxy: {
			// 深度集成：/api 代理到 agent-platform-java（Spring Boot :8080）
			'/api': 'http://localhost:8080',
			// AG-UI 协议代理（阶段二新增）
			'/agui': 'http://localhost:8080',
		},
	},
	resolve: {
		alias: {
			'@': path.resolve(__dirname, './src'),
			'next/navigation': path.resolve(__dirname, './src/lib/next-navigation-shim.ts'),
		},
	},
	optimizeDeps: {
		include: ['mime-types'],
	},
});
