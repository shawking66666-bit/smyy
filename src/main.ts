import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './styles/global.scss'

import { useUserStore } from '@/modules/auth/stores/user'

const pinia = createPinia()

const app = createApp(App)
app.use(pinia)
app.use(router)
app.mount('#app')

/**
 * 会话恢复（kuaike 范式）。
 *
 * 必须在 mount 之后触发：`ensureRestored` 是幂等的模块级 Promise，
 * 路由守卫里 await 的是同一个。这里提前点火，刷新页面时用户信息
 * 与路由守卫是并行的，而不是串行等两次。
 *
 * 不 await 是有意的：挂载不等网络，后端没起来也能正常进首页。
 */
void useUserStore(pinia)
  .ensureRestored()
  .catch(() => undefined)
