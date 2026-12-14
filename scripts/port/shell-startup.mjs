/** 局部生成启动逻辑，避免旧全量生成器覆盖外壳中其他已演进的代码。 */
export function updateShellStartup(source) {
  source = source.replace(/\r\n/g, '\n')
  source = source.replace(/onUnmounted\(\(\) => \{([\s\S]*?)\n\}\)/, (_, body) =>
    'onUnmounted(() => {\n  shellMounted = false' + body.replace(/\n  shellMounted = false/g, '') + '\n})')
  const changes = [
    ["  isLogged: () => userStore.isLogged,", "  isLogged: () => userStore.isLogged,\n  navigationKey: () => route.fullPath,"],
    ['<section id="view-home" class="view on">', '<section id="view-home" class="view" :class="{ on: route.name === \'home\' }">'],
    ['<section id="view-detail" class="view">', '<section id="view-detail" class="view" :class="{ on: route.name === \'problem\' }">'],
    ['<section id="view-work" class="view">', '<section id="view-work" class="view" :class="{ on: route.name === \'work\' }">'],
    ['<section id="view-mine" class="view">', '<section id="view-mine" class="view" :class="{ on: route.name === \'mine\' }">'],
    ['id="nv-home" class="on"', 'id="nv-home" :class="{ on: route.name === \'home\' }"'],
    ['id="nv-mine" onclick=', 'id="nv-mine" :class="{ on: route.name === \'mine\' }" onclick='],
    ['function applyRoute(path: string): void {', 'function applyRoute(path: string, force = false): void {'],
    ["if (want === 'work' && !core.state.workTitle) {", "// 保留题名不代表新挂载的对话容器已经恢复。\n  if (want === 'work' && (force || !core.state.workTitle)) {"],
    ["if (core.state.view === want && (want !== 'detail' || core.state.detailId === String(route.params.id))) return", "if (!force && core.state.view === want && (want !== 'detail' || core.state.detailId === String(route.params.id))) return"],
    ['if (syncing) return\n    applyRoute(p)', 'if (syncing || !casesBooted) return\n    applyRoute(p)'],
    [
      'let syncing = false\n',
      'let syncing = false\n/**\n * 任务快照是否已从后端对账过。\n *\n * 快照存在平台会话扩展里（GET /api/agents/.../extensions，每条有 threadId 的任务一次）。\n * 首页/成果页用不到它，挂载时不再无脑发请求；首次进入工作台时才补一次。\n */\nlet workHydrated = false\n',
    ],
    [
      '    if (syncing || !casesBooted) return\n    applyRoute(p)\n',
      '    if (syncing || !casesBooted) return\n    if (p === \'/work\' && !workHydrated) {\n      // 从首页/成果页进工作台时才对账：首页不再为用不到的数据打接口。\n      workHydrated = true\n      void Promise.race([\n        hydrateTasks(),\n        new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),\n      ]).then(() => {\n        if (shellMounted && !syncing && route.path === \'/work\') applyRoute(p)\n      })\n      return\n    }\n    applyRoute(p)\n',
    ],
    [
      '    if (syncing || !casesBooted) return\n    if (p === \'/work\' && !workHydrated) {',
      '    if (syncing || !casesBooted) return\n    if (p === \'/\') core.startPagedCaseCatalog()\n    if (p === \'/work\' && !workHydrated) {',
    ],
    [
      "    if (syncing || !casesBooted) return\n    if (p === '/') core.startPagedCaseCatalog()",
      "    if (!casesBooted) return\n    if (p === '/') core.startPagedCaseCatalog()\n    if (syncing) return",
    ],
    ['onUnmounted(() => {', 'onUnmounted(() => {\n  shellMounted = false'],
  ]
  for (const [before, after] of changes) {
    if (source.includes(after)) continue
    /* 2026-11-02：顶栏换成公共 SiteNav 之后，nv-home / nv-mine 这些按钮在文件里
       已不存在（before 与 after 都匹配不到）。这种情况说明该步早就迁移完，跳过；
       只有「before 在、替换失败」才是真的结构变了，仍要报错。 */
    if (!source.includes(before)) continue
    if (source.split(before).length !== 2) throw new Error('外壳启动片段不匹配：' + before)
    source = source.replace(before, after)
  }
  source = source.replace(/import \{ loadOutsourcedCases, (?:outsourcedCases|publicOutsourcedCases) \} from '@\/stores\/outsourcedCases'\n/, '')
  source = source.replace("import { caseDetail, ensureCaseDetail, loadCaseDicts }", "import { caseDetail, ensureCaseDetail, ensurePublicCaseTitles, loadCaseDicts }")
  source = source.replace(/\/\*\*\n \* 案例库是异步到达的：[\s\S]*?\n\}\)\n/, 'let casesBooted = false\n')
  source = source.replace(/const caseLibrary = computed\(publicOutsourcedCases\)[\s\S]*?\n\}\)\n/, 'let casesBooted = false\n')
  if (!source.includes('// 工作台任务可能来自当前网格页之外')) {
    source = source.replace('watch(\n  () => route.path,', `// 工作台任务可能来自当前网格页之外；进入工作台后按编号补题名。
watch(
  [() => route.path, () => workTasks.value.map(task => task.protoId).join(',')],
  () => {
    if (route.path !== '/work') return
    void ensurePublicCaseTitles(workTasks.value.map(task => task.protoId)).catch(() => undefined)
  },
  { immediate: true },
)

watch(
  () => route.path,`)
  }
  const start = source.includes('let shellMounted = true')
    ? source.indexOf('let shellMounted = true') : source.indexOf('onMounted(async () => {')
  const end = source.indexOf('  // 顺序要紧：先把对话贴回来', start)
  if (start < 0 || end < 0) throw new Error('找不到外壳初始化边界，停止生成')
  return source.slice(0, start) + `let shellMounted = true

onMounted(async () => {
  core.workSessionUseScope(taskScope.value?.key || '')
  const wasInWork = core.state.view === 'work'
  mountPrototypeCss()
  ensureAnalysisStyles()

  // 首页公开案例由网格页和置顶轮播分别按需查询。
  core.enablePagedCaseCatalog()
  // 任务快照只有工作台用得上：直接以首页/成果页进入时不再请求会话扩展接口。
  let hydration: Promise<unknown> = Promise.resolve()
  if (route.path === '/work') {
    workHydrated = true
    hydration = hydrateTasks()
  }
  bootPrototype()
  if (route.path === '/') core.startPagedCaseCatalog()
  // DOM 已可交互，等待工作台正文期间也允许立即切回首页。
  casesBooted = true
  if (route.path === '/work') {
    // 工作台仍先对账远端快照，避免先贴旧对话再被新内容覆盖。
    await Promise.race([
      hydration,
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ])
    if (!shellMounted) return
  }
  // 原型 state 跨卸载保留，新的 DOM 必须按当前路由重新绘制。
  applyRoute(route.path, true)

` + source.slice(end)
}
