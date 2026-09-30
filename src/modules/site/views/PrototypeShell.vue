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
          <button class="btn-ghost" data-pick="problem" onclick="pickProblem('home')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3v4.5a1.5 1.5 0 0 0 1.5 1.5H20"/><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M9 13h6M9 17h4"/></svg>
            上传题目
          </button>
          <button class="btn-ghost" data-pick="data" onclick="pickData('home')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>
            上传附件
          </button>
          <span class="hint">题目支持 PDF / Word / 图片；附件支持 Excel / CSV 等数据文件</span>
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
              <button class="btn-ghost" data-pick="problem" onclick="pickProblem('work')">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3v4.5a1.5 1.5 0 0 0 1.5 1.5H20"/><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M9 13h6M9 17h4"/></svg>
                上传题目
              </button>
              <button class="btn-ghost" data-pick="data" onclick="pickData('work')">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>
                上传附件
              </button>
              <span class="hint">可继续补充题目材料或数据文件</span>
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
import { setPrototypeAnalysisHooks, setPrototypeAnimationHooks, setPrototypeCodegenHooks, setPrototypeNavHooks } from '@/legacy/prototype/hooks'
import * as core from '@/legacy/prototype/core'
import { mountPrototypeCss, unmountPrototypeCss } from '@/styles/prototypeCss'
import { useUserStore } from '@/modules/auth/stores/user'
import { createAnalysisHooks } from '@/modules/analysis/hooks'
import { createAnimationHooks } from '@/modules/animation/hooks'
import { createCodegenHooks } from '@/modules/codegen/hooks'
import {
  clearRequest,
  putRequest,
  saveStreamSnapshot,
  takeReceipt,
  takeStreamSnapshot,
} from '@/modules/sandbox/data/runHandoff'

/**
 * 原型题号 → 沙箱题号。
 *
 * 2026-09-30：映射表（原 modules/sandbox/data/problemMap.ts）已随「删掉沙箱预留
 * 题目数据」删除，工作台也改由站点内全屏层（.sb-layer）承载、尚未实现 —— 沙箱
 * 入口整体处于「改造中」：这里一律返回空串，调用方走「环境还没有开放」那条提示，
 * 不会跳向已删除的路由（/sandbox 与 /sandbox/work/:id 都已从 router 移除）。
 * 等 .sb-layer 落地后，按新口径接回来。
 */
function sandboxIdOf(_protoId?: string | null): string {
  return ''
}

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

  /* ── 沙箱衔接（本轮新增）──────────────────────────────────────────────
     对话里代码生成好之后给一条通往真沙箱的路，跑完的产物再回到这条对话。
     这里只负责「跳转 + 记交接单」，消息长什么样由 core.ts 的桥接层决定；
     产物回执的读取放在 onMounted 里（见 deliverSandboxReceipt）。 */

  /** 当前这道题在真沙箱里有没有环境 —— 决定「进入沙箱运行」按钮出不出现 */
  sandboxReady: () => sandboxIdOf(core.state.detailId) !== '',

  /** 「进入沙箱运行」：写下交接单再过去，沙箱那边据此预填运行指令 */
  gotoSandboxRun: (qn) => {
    const sid = sandboxIdOf(core.state.detailId)
    if (!sid) {
      core.toast('这道题的沙箱环境还没有开放，先用上面的演示流程走一遍', '')
      return
    }
    const q = core.QUIZ[qn] ?? {}
    putRequest({
      protoId: String(core.state.detailId ?? ''),
      sandboxId: sid,
      qn,
      qLabel: q.cn ? `问题${q.cn}` : `第 ${qn + 1} 问`,
      codeName: q.codeName || 'main.py',
      instruction: `运行 ${q.codeName || 'main.py'}，把结果写进产物目录`,
      at: Date.now(),
    })
    leaveTalk()
    void router.push('/sandbox/work/' + sid)
  },

  /** 对话里那张回执卡片的「在沙箱中查看产物」 */
  gotoSandboxArtifacts: (sandboxId) => {
    void router.push('/sandbox/artifacts/' + sandboxId)
  },
})

/* ── 真实分析通道（本轮新增）────────────────────────────────────────────
   注册给 core 用：进 C 题工作台时先让「数模演易」智能体读题并生成分析，
   分析与候选模型优先用它；未登录、后端不可用、跑失败都自动回落到内置剧本。
   注册表为空时 core 会当作「没有这条通道」，所以单跑原型逻辑不受影响。 */
setPrototypeAnalysisHooks(createAnalysisHooks())
/* 动画与代码两条通道同构注册 —— 注册表为空时 core 当作「没有这条通道」，
   单跑原型逻辑（脚本 / 测试）不受影响。 */
setPrototypeAnimationHooks(createAnimationHooks())
setPrototypeCodegenHooks(createCodegenHooks())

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

/* ── 沙箱入口（本轮新增）─────────────────────────────────────────────────
   双轨并存：原型那套演示工作台原样不动，这两个入口通向真沙箱。
   登录闸门不在按钮上做，交给路由 meta.requiresAuth —— 一个地方管，
   按钮不必各自判断，也就不会出现「有的入口拦、有的入口不拦」。 */

/**
 * 离开这条对话去沙箱之前，把对话区存一份。
 *
 * 沙箱走的是另一棵组件树（App.vue 里 /sandbox/* 挂的是沙箱外壳），
 * 一去一回 PrototypeShell 整个重建、对话区跟着空掉 —— 所以走之前留一份。
 * 快照只活在内存里（见 runHandoff.ts）：刷新后自然失效，
 * 不会把旧 DOM 贴回一个已经重置的状态上。
 */
function leaveTalk(): void {
  if (core.state.view !== 'work') return
  const stream = document.getElementById('stream-in')
  if (stream) saveStreamSnapshot(stream.innerHTML)
}

// 2026-09-30：顶栏「沙箱」与详情页「进入沙箱环境」两个入口的处理函数已随之删除。
// 对话里「进入沙箱运行」的去留由 hooks.sandboxReady() 决定（当前恒为 false，
// 按钮不出现，见 sandboxIdOf 的说明）。leaveTalk() 保留 —— 全屏层接回来时，
// 离开对话去沙箱之前仍要存一份对话快照。

async function onLogout(): Promise<void> {
  await userStore.logout()
  core.go('home')
}

/** 把走之前存下的对话贴回去（没有快照就什么都不做） */
function restoreTalkStream(): void {
  const snap = takeStreamSnapshot()
  if (!snap) return
  const box = document.getElementById('stream-in')
  if (box) box.innerHTML = snap
}

/**
 * 把沙箱交回来的运行凭据追加成一条对话消息。
 * takeReceipt 是「取走即清」—— 否则每次进 /work 都会把同一条再追加一遍。
 */
function deliverSandboxReceipt(): void {
  const rcp = takeReceipt()
  if (!rcp) return
  clearRequest()
  core.pushSandboxResult(rcp)
}

onMounted(() => {
  // 沙箱回来时组件会重建。这条对话要不要接续，看的是「走的时候人在哪个视图」，
  // 而不是回来的 URL —— 用户点顶栏「返回站点」时落的是首页，可这条对话该留着，
  // 切到工作台就能看见。
  const wasInWork = core.state.view === 'work'

  // 样式按需挂载：原型那 44K 样式是全局的，与沙箱模块有 17 个类名重叠，
  // 直接全局引入会静默改掉沙箱页面观感。详见 styles/prototypeCss.ts。
  mountPrototypeCss()
  // 原型逻辑必须在模板进 DOM 之后启动（它一上来就 $('d-tabs') 找元素）
  bootPrototype()
  applyRoute(route.path)

  // 顺序要紧：先把对话贴回来，再把沙箱的回执接在它后面
  if (wasInWork) {
    restoreTalkStream()
    deliverSandboxReceipt()
  }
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
