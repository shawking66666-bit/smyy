import { createRouter, createWebHashHistory } from 'vue-router'

import { PERM, hasAllPermissions } from '@/config/permissions'
import { useUserStore } from '@/stores/user'
import { installPageMotion } from './pageMotion'

/**
 * 站点路由
 *
 * 两套东西并存，边界要说清：
 *  1. 站点四视图（首页 / 题目详情 / 工作台 / 我的成果）—— 由 `PrototypeShell`
 *     一个组件承载。原型本来就是一页里靠 `go(v)` 切 `.view` 类名，四个 section
 *     必须同时在 DOM 里（162 个原型函数就是靠 id 找它们的），所以不能拆成四个
 *     路由组件。路由在这里的作用是「可分享、可刷新、可前进后退」，
 *     视图切换仍由原型逻辑驱动（go() 里同步 URL，见 legacy/prototype/hooks.ts）。
 *  2. 沙箱模块（/sandbox/*）—— 独立多页模块，路径与改造前完全一致。
     它内部全部用路径跳转（没有命名路由依赖），所以合表不会影响它。

  沙箱工作台（/sandbox/work）从站点对话「进入沙箱运行」进入：它复用同一个
  会话（problemId 使用当前分析 CaseRef 的 caseId），交接单里的运行指令由
  对话输入框预填。产物浏览与文件编辑保留为可直接打开的沙箱子页。
 */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/PrototypeShell.vue') },
    {
      path: '/mine',
      name: 'mine',
      component: () => import('@/views/PrototypeShell.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/work',
      name: 'work',
      component: () => import('@/views/PrototypeShell.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/p/:id', name: 'problem', component: () => import('@/views/PrototypeShell.vue') },
    {
      path: '/case-admin',
      name: 'case-admin',
      component: () => import('@/views/CaseManagementView.vue'),
      meta: { requiresAuth: true, permissions: [PERM.ADMIN_ACCESS] },
    },

    // ── 会员体系（积分制） ──
    // 三个页面都要求登录：积分、佣金、额度都是账号私有数据，
    // 未登录进来只会满屏 401，交给守卫拦在门口，不在页面里各自判断。
    // 页面级准入一律走权限码（与 docs/smyy-权限码清单.xlsx 一一对应），
    // 不再用「角色名含 admin」这类写死判据；真正的接口校验在后端。
    {
      path: '/member',
      name: 'member-center',
      component: () => import('@/views/MemberCenterView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/member/team',
      name: 'member-team',
      component: () => import('@/views/MemberTeamView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/member/admin',
      name: 'member-admin',
      component: () => import('@/views/MemberAdminView.vue'),
      meta: { requiresAuth: true, permissions: [PERM.ADMIN_ACCESS] },
    },

    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },

    // ── 沙箱模块（路径原样保留；requiresAuth 是接入站点登录体系时新加的） ──
    // 沙箱的每个请求都带 Bearer 直连后端，未登录进来只会满屏 401，
    // 所以统一交给路由守卫拦在门口 —— 与 /mine、/work 同款，不在按钮上各自判断。
    // 环境列表页与代码台已随「删掉沙箱预留题目数据」一并移除。
    // 工作台由代码生成后的「进入沙箱运行」按钮进入；problemId 使用当前
    // 分析 CaseRef 的 caseId，确保与 S1/S2/S3 复用同一会话。
    {
      path: '/sandbox/work/:problemId',
      name: 'sandbox-work',
      /* 沙箱工作台（对话 + 执行 + 产物）：站点对话里「进入沙箱运行」的落脚点。
         交接单的运行指令由 ChatPanel 预填，用户确认发送后智能体才会真正开跑 ——
         这条路由曾经被重定向到编辑器，导致交接单里的指令无人消费，按钮名不副实。 */
      component: () => import('@/views/WorkbenchView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/sandbox/artifacts/:problemId',
      name: 'artifacts',
      component: () => import('@/views/ArtifactView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/sandbox/editor/:problemId',
      name: 'editor',
      component: () => import('@/views/FileEditorView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },

    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

/**
 * 受保护路由的守卫（kuaike 范式）。
 * real 模式必须先等会话恢复完成（拿 token 换用户信息），
 * 否则刷新页面时会把已登录用户误判成未登录、直接踢回登录页。
 */
router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth && to.name !== 'login') return true
  const userStore = useUserStore()
  await userStore.ensureRestored()
  // 找回密码仍允许已登录用户打开，普通登录地址不应成为返回操作的落点。
  if (to.name === 'login') {
    return userStore.isLogged && to.query.mode !== 'forgot' ? { name: 'home', replace: true } : true
  }
  if (!userStore.isLogged) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  /**
   * 页面级准入：`meta.permissions` 里的码必须全部满足（AND，与 agent-platform 的
   * ProtectedRoute 一致）。不再有 requiresAdmin 这种「角色名含 admin」的写死判据 ——
   * 角色是后端接口层的概念，前端只认统一认证下发的权限码。
   */
  const required = (to.meta.permissions as string[] | undefined) ?? []
  if (!hasAllPermissions(userStore.user?.permissions, required)) {
    return { name: 'home' }
  }
  return true
})

installPageMotion(router)

export default router
