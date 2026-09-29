<!-- 由 scripts/port/build-port.mjs 从原型外壳生成，勿手改 -->
<!--
  站点外壳：原型四个视图（首页 / 题目详情 / 工作台 / 我的成果）+ 顶栏 + 全屏演示层。
  模板逐字取自原型，id 与 class 全部保留 —— 因为原型那 162 个函数就是靠
  这些 id 找 DOM 的（`$('view-home')` 之类）。改模板上的 id/class 会静默打断原型逻辑。
-->
<template>
<div class="smyy-proto">
<header class="nav">
  <div class="nav-inner">
    <a class="brand" onclick="go('home')" style="cursor:pointer">
      <div class="brand-mark">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round">
          <path d="M4 19V6M4 19h16M8 19v-6M12 19V9M16 19v-8M20 19v-4"/>
        </svg>
      </div>
      <div class="brand-txt">
        <span class="brand-name">数模演易</span>
        <span class="brand-sub">MathModeling Studio</span>
      </div>
    </a>
    <nav class="nav-links">
      <button id="nv-home" class="on" onclick="go('home')">首页</button>
      <button id="nv-mine" onclick="go('mine')">我的成果</button>
      <button id="nv-work" style="display:none" onclick="go('work')">工作台</button>
    </nav>
    <div class="nav-right">
      <template v-if="!userStore.isLogged">
        <button class="btn-ghost" @click="openLogin">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          学生入口
        </button>
        <button class="btn-login" @click="openLogin">登录</button>
      </template>
      <template v-else>
        <span class="nav-user" :title="userStore.displayName">{{ userStore.displayName }}</span>
        <button class="btn-ghost" @click="onLogout">退出</button>
      </template>
    </div>
  </div>
</header>

<!-- ==================== 首页 ==================== -->
<section id="view-home" class="view on">
  <div class="hero">
    <div class="hero-inner">
      <div class="hero-badge"><i class="dot"></i>AI 驱动的数学建模协作工作台</div>
      <h1>把历年真题，变成<span class="g">你的练习场</span></h1>
      <p class="sub">读懂、拆解、求解、成文，AI 一路陪你走完。专为大学生数学建模竞赛设计。</p>

      <div class="hero-reco">
        <div class="sec-head">
          <h2>2026 年竞赛真题</h2>
          <span class="sub">已完成完整解答 · 点击查看全部产物</span>
          <div class="grow"></div>
          <div class="sec-acts">
            <button class="icon-btn" id="car-prev" onclick="carMove(-1)" title="上一组">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
            </button>
            <button class="icon-btn" id="car-next" onclick="carMove(1)" title="下一组">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
            </button>
          </div>
        </div>
        <div class="car-view" id="car-view"><div class="car-track" id="car-track"></div></div>
        <div class="car-dots" id="car-dots"></div>
      </div>

      <div class="composer big">
        <textarea id="home-input" rows="2" placeholder="输入数学建模题目，或上传题目图片..."></textarea>
        <div class="cbar">
          <button class="btn-ghost" onclick="pickFile('home')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>
            上传题目数据文件
          </button>
          <span class="hint">支持 PDF / Word / 图片 / Excel 数据附件</span>
          <div class="spacer"></div>
          <button class="btn-send" id="home-send" onclick="sendFromHome()">
            开始演易
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </button>
        </div>
      </div>
      <div class="chips">
        <button class="chip" onclick="demoProblem()">2026 国赛 C 题 · 微网电力调控（进入演示）</button>
        <button class="chip" onclick="useSample(0)">2026 国赛 A 题 · 药材烘干</button>
        <button class="chip" onclick="useSample(1)">2026 国赛 B 题 · 干扰源定位</button>
        <button class="chip" onclick="useSample(2)">2026 MCM-A · 手机电池建模</button>
      </div>
    </div>
  </div>

  <div class="section" style="padding-top:30px">
    <div class="sec-head">
      <h2>全部赛题</h2>
      <span class="sub">2026 年真题 · 按赛别与题型筛选</span>
    </div>
    <div class="filters" id="filters"></div>
    <div class="grid" id="grid"></div>
  </div>

  <div class="foot">
    <div class="foot-in">
      <span>数模演易 · MathModeling Studio</span>
      <div class="grow"></div>
      <span>面向高职与本科生的数学建模竞赛实训平台</span>
    </div>
  </div>
</section>

<!-- ==================== 题目详情页 ==================== -->
<section id="view-detail" class="view">
  <div class="dtop">
    <div class="dtop-in">
      <button class="btn-back" onclick="go('home')">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>
        返回首页
      </button>
      <h1 id="d-title">—</h1>
      <div class="dmeta" id="d-meta"></div>
      <div class="dacts">
        <button class="w o" onclick="openWorkFromDetail()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
          在平台复现一遍
        </button>
        <button class="w" onclick="toast('指导书下载为演示功能')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>
          下载实训指导书
        </button>
      </div>
    </div>
  </div>
  <div class="tabs">
    <div class="tabs-in" id="d-tabs">
      <button class="tab on" data-tab="guide">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        实训指导书
      </button>
      <button class="tab" data-tab="anim">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v17a1 1 0 0 0 1 1h17"/><rect x="7" y="12" width="3" height="6"/><rect x="12.5" y="8" width="3" height="10"/><rect x="18" y="4.5" width="3" height="13.5"/></svg>
        可视化演示
      </button>
      <button class="tab" data-tab="code">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>
        代码
      </button>
      <button class="tab" data-tab="result">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>
        成果
      </button>
    </div>
  </div>
  <div class="dbody">
    <div class="panel on" id="panel-guide"></div>
    <div class="panel" id="panel-anim"></div>
    <div class="panel" id="panel-code"></div>
    <div class="panel" id="panel-result"></div>
  </div>
</section>

<!-- ==================== 工作台 ==================== -->
<section id="view-work" class="view">
  <div class="wtop">
    <button class="icon-btn" onclick="go('home')" title="返回首页">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>
    </button>
    <span class="wtb" id="w-tag">新题目</span>
    <div class="wt" id="w-title">—</div>
    <div class="steps" id="w-steps"></div>
    <span class="env-badge inactive" id="w-env-badge"><span>未创建环境</span></span><span class="stag" id="w-stage"><i></i>等待你的指令</span>
    <div class="flow-tools">
      <button type="button" class="flow-tool" onclick="openQuestionPause()" title="暂停当前流程，先问一个问题">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.8 9a2.4 2.4 0 1 1 3.7 2c-1 .6-1.5 1.1-1.5 2.2"/><path d="M12 17h.01"/></svg>
        我有问题
      </button>
      <button type="button" class="flow-tool" onclick="backToPreviousDecision()" title="回到上一个人工决策点重新选择">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14l-4-4 4-4"/><path d="M5 10h8a6 6 0 0 1 6 6v2"/></svg>
        回到上一步
      </button>
    </div>
    <div style="flex:1"></div>
    <button class="btn-ghost" id="btn-drawer-close" style="display:none" onclick="closeDrawer()">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      收起产物
    </button>
  </div>
  <div class="wbody">
    <div class="chat">
      <div class="stream" id="stream"><div class="stream-in" id="stream-in"></div></div>
      <div class="composer-bar">
        <div class="cw">
          <div class="composer">
            <textarea id="work-input" rows="2" placeholder="和 AI 对话：问它下一步、提出修改意见，或直接在下方点快捷指令——你说一句，它才走一步"></textarea>
            <div class="cbar">
              <button class="btn-ghost" onclick="pickFile('work')">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>
                上传文件
              </button>
              <span class="hint">可继续补充数据或题目要求</span>
              <div class="spacer"></div>
              <button class="btn-send" onclick="sendInWork()">
                发送
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
              </button>
            </div>
          </div>
          <div class="chips" style="justify-content:flex-start;margin-top:10px" id="work-chips"></div>
        </div>
      </div>
    </div>
    <aside class="drawer" id="drawer">
      <div class="dh">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 9h6v6H9z"/></svg>
        <h3 id="d-title2">产物预览<span class="sub" id="d-sub2">—</span></h3>
        <button class="icon-btn" onclick="closeDrawer()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="db" id="drawer-body"></div>
    </aside>
  </div>
</section>

<!-- ==================== 我的成果 ==================== -->
<section id="view-mine" class="view">
  <div class="mine">
    <div class="mine-head">
      <h1>我的成果</h1>
      <div class="grow"></div>
      <button class="btn-ghost" onclick="go('home')">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
        新建建模任务
      </button>
    </div>
    <p class="mine-sub">你自己生成的解答都在这里，与历史题库分开管理。每个成果可单独控制是否公开给其他同学查看。</p>
    <div id="mine-list"></div>
  </div>
</section>

<!-- 全屏演示遮罩层：挂载内联到本文件的动画 template（无 iframe、无外部文件），顶部 tab 可直接切换。
     放在所有 view section 之外——.view{display:none} 的祖先会吞掉 fixed 后代 -->
<div class="afs" id="afs" aria-hidden="true">
  <div class="afs-top">
    <span class="afs-title">可视化演示 · 全屏</span>
    <div class="afs-tabs" id="afs-tabs"></div>
    <button type="button" class="afs-close" id="afs-close" onclick="closeAnimFs()" title="退出全屏（ESC）">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>
      <span>退出全屏</span>
    </button>
  </div>
  <div class="afs-body"><div class="afs-stage" id="afs-stage" aria-live="polite"></div></div>
</div>

<div class="toast" id="toast"></div>
<input type="file" id="file-input" multiple style="display:none">
</div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { bootPrototype, shutdownPrototype } from '@/legacy/prototype/boot'
import { setPrototypeNavHooks } from '@/legacy/prototype/hooks'
import * as core from '@/legacy/prototype/core'
import { mountPrototypeCss, unmountPrototypeCss } from '@/styles/prototypeCss'
import { useUserStore } from '@/modules/auth/stores/user'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

/** 视图 → URL 路径（detail 要看当前题目 id） */
function pathOf(view: string): string {
  if (view === 'detail') return `/p/${core.state.detailId ?? ''}`
  return view === 'home' ? '/' : `/${view}`
}

// 路由 ←→ 视图 双向同步。syncing 用来掐断「同步过去、又被监听到再同步回来」的循环。
let syncing = false

setPrototypeNavHooks({
  isLogged: () => userStore.isLogged,
  requireLogin: (view) => {
    void router.push({ name: 'login', query: { redirect: pathOf(view) } })
  },
  syncRoute: (view) => {
    const target = pathOf(view)
    if (route.path === target) return
    syncing = true
    void router.replace(target).finally(() => {
      syncing = false
    })
  },
})

/** URL → 视图：直接输网址、刷新、前进后退都要能落到对的视图上 */
function applyRoute(path: string): void {
  const want = path.startsWith('/p/') ? 'detail' : path === '/mine' ? 'mine' : path === '/work' ? 'work' : 'home'
  if (core.state.view === want) return
  if (want === 'detail') core.openDetail(String(route.params.id))
  else core.go(want)
}

watch(
  () => route.path,
  (p) => {
    if (syncing) return
    applyRoute(p)
  },
)

function openLogin(): void {
  void router.push({ name: 'login', query: { redirect: route.fullPath } })
}

async function onLogout(): Promise<void> {
  await userStore.logout()
  core.go('home')
}

onMounted(() => {
  // 样式按需挂载：原型那 44K 样式是全局的，与沙箱模块有 17 个类名重叠，
  // 直接全局引入会静默改掉沙箱页面观感。详见 styles/prototypeCss.ts。
  mountPrototypeCss()
  // 原型逻辑必须在模板进 DOM 之后启动（它一上来就 $('d-tabs') 找元素）
  bootPrototype()
  applyRoute(route.path)
})

onUnmounted(() => {
  shutdownPrototype()
  unmountPrototypeCss()
})
</script>

<style scoped>
.nav-user {
  font-size: 13px;
  font-weight: 600;
  color: var(--blue-900, #0b6e68);
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
