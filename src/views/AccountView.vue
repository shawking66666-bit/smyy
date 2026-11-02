<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowRight, Close, Coin, Document, Grid, Lock, MagicStick, Tickets, User } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/user'
import UserMenu from '@/components/UserMenu.vue'

const userStore = useUserStore()
const router = useRouter()
const section = ref<'overview' | 'credits' | 'profile'>('overview')
const filter = ref('all')
const dialog = ref<HTMLDialogElement | null>(null)
const dialogClose = ref<HTMLButtonElement | null>(null)
let dialogTrigger: HTMLElement | null = null
const initial = computed(() => userStore.displayName.slice(0, 1).toUpperCase() || 'U')
const title = computed(() => ({ overview: '个人中心', credits: '积分明细', profile: '账号信息' })[section.value])

async function showRules(event: MouseEvent): Promise<void> {
  dialogTrigger = event.currentTarget as HTMLElement
  dialog.value?.showModal()
  await nextTick()
  dialogClose.value?.focus()
}

function closeRules(): void {
  dialog.value?.close()
}

function restoreFocus(): void {
  dialogTrigger?.focus()
}

onBeforeUnmount(() => dialog.value?.close())

async function onLogout(): Promise<void> {
  await userStore.logout()
  await router.replace('/')
}
</script>

<template>
  <div class="account-page">
    <header class="account-header">
      <div class="header-inner">
        <RouterLink to="/" class="brand"><span class="brand-symbol"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 19V6M4 19h16M8 19v-6M12 19V9M16 19v-8M20 19v-4" /></svg></span><span>数模演易<small>MathModeling Studio</small></span></RouterLink>
        <nav aria-label="站点导航"><RouterLink to="/">首页</RouterLink><RouterLink to="/mine">我的成果</RouterLink></nav>
        <UserMenu class="header-user-menu" @logout="onLogout" />
      </div>
    </header>

    <div class="account-layout">
      <aside class="account-sidebar">
        <div class="identity"><span class="avatar">{{ initial }}</span><strong>{{ userStore.displayName }}</strong><span>欢迎回到你的学习空间</span></div>
        <nav class="section-nav" aria-label="个人中心导航">
          <button :class="{ active: section === 'overview' }" :aria-current="section === 'overview' ? 'page' : undefined" @click="section = 'overview'"><Grid />总览<ArrowRight class="nav-arrow" /></button>
          <button :class="{ active: section === 'credits' }" :aria-current="section === 'credits' ? 'page' : undefined" @click="section = 'credits'"><Coin />积分明细<ArrowRight class="nav-arrow" /></button>
          <button :class="{ active: section === 'profile' }" :aria-current="section === 'profile' ? 'page' : undefined" @click="section = 'profile'"><User />账号信息<ArrowRight class="nav-arrow" /></button>
        </nav>
        <div class="sidebar-note"><Lock /><strong>你的每一次探索 都有记录</strong><p>积分服务开放后，可在这里查看新题生成的积分使用情况</p></div>
      </aside>

      <main id="account-main" class="account-main">
        <div class="page-heading"><div><span class="eyebrow">我的建模空间</span><h1>{{ title }}</h1><p>管理你的账号与积分 开始下一次建模探索</p></div><span class="release-tag"><i />积分服务即将开放</span></div>
        <Transition name="section" mode="out-in" appear>
          <div v-if="section === 'overview'" key="overview" class="content-stack">
            <section class="balance-card" aria-labelledby="balance-title">
              <div class="balance-top"><span id="balance-title"><Coin />我的积分</span><button class="on-dark" @click="showRules">积分说明<ArrowRight /></button></div>
              <div class="balance-value"><strong aria-label="积分余额尚未开放">—</strong><span>可用积分</span></div>
              <p>让积分成为探索新题的起点</p>
              <div class="balance-bottom"><span><i />积分账户待开通</span><button @click="section = 'credits'">查看明细<ArrowRight /></button></div>
              <div class="balance-art" aria-hidden="true"><span /><span /><span /><Coin /></div>
            </section>

            <div class="summary-grid">
              <article class="summary-card"><span class="summary-icon"><Tickets /></span><div><span>累计获得</span><strong>— <small>积分</small></strong></div><span class="pending">待开放</span></article>
              <article class="summary-card"><span class="summary-icon"><Document /></span><div><span>累计消耗</span><strong>— <small>积分</small></strong></div><span class="pending">待开放</span></article>
            </div>

            <section class="generation-card" aria-labelledby="generation-title">
              <div class="generation-icon"><MagicStick /></div><div class="generation-copy"><span class="eyebrow">新题练习</span><h2 id="generation-title">下一道题 为你而来</h2><p>生成新的建模题目，拓展你的练习边界</p><span class="cost-note"><Coin />生成新题将消耗积分 · 具体分值待公布</span></div><button class="primary-button" @click="showRules">生成新题<ArrowRight /></button>
            </section>

            <section class="ledger-card" aria-labelledby="recent-title">
              <div class="section-heading"><div><h2 id="recent-title">最近积分记录</h2><p>每一次获得与消耗 都清晰可查</p></div><button class="text-button" @click="section = 'credits'">全部记录<ArrowRight /></button></div>
              <div class="empty-ledger"><span class="empty-icon"><Tickets /></span><h3>你的积分旅程 即将开始</h3><p>积分服务开放后，生成新题的消耗记录会显示在这里</p></div>
            </section>
          </div>

          <div v-else-if="section === 'credits'" key="credits" class="content-stack">
            <section class="ledger-card full-ledger"><div class="section-heading"><div><h2>积分收支</h2><p>查看积分的获取与使用情况</p></div><button class="text-button" @click="showRules">积分说明<ArrowRight /></button></div>
              <div class="ledger-filters" aria-label="积分记录筛选"><button v-for="item in [{ key: 'all', label: '全部' }, { key: 'income', label: '获得' }, { key: 'expense', label: '消耗' }]" :key="item.key" :class="{ selected: filter === item.key }" :aria-pressed="filter === item.key" @click="filter = item.key">{{ item.label }}</button></div>
              <Transition name="section" mode="out-in"><div :key="filter" class="empty-ledger"><span class="empty-icon"><Tickets /></span><h3>{{ filter === 'income' ? '暂无积分获取记录' : filter === 'expense' ? '暂无积分消耗记录' : '暂无积分记录' }}</h3><p>积分服务尚未开放 开放后可在此查看真实明细</p></div></Transition>
            </section>
            <div class="info-note"><Lock /><p>当前积分余额与明细暂未开放，页面中的「—」表示尚无可用数据</p></div>
          </div>

          <div v-else key="profile" class="content-stack">
            <section class="profile-card"><div class="section-heading"><div><h2>基本资料</h2><p>当前登录账号的信息</p></div><span class="profile-icon"><User /></span></div><dl><div><dt>显示名称</dt><dd>{{ userStore.displayName }}</dd></div><div><dt>登录账号</dt><dd>{{ userStore.user?.username }}</dd></div><div><dt>账号状态</dt><dd><span class="account-status"><i />已登录</span></dd></div><div><dt>积分账户</dt><dd>待开通</dd></div></dl></section>
            <section class="security-card"><span class="summary-icon"><Lock /></span><div><h2>账号安全</h2><p>需要找回密码时，可通过账号验证重置</p></div><RouterLink class="secondary-button" to="/login?mode=forgot">重置密码<ArrowRight /></RouterLink></section>
          </div>
        </Transition>
        <footer class="account-footer">数模演易 <span>让每一次练习 更进一步</span></footer>
      </main>
    </div>

    <dialog ref="dialog" class="rules-dialog" aria-labelledby="rules-title" @close="restoreFocus" @click="event => { if (event.target === dialog) closeRules() }">
      <div class="rules-body"><button ref="dialogClose" class="dialog-close" aria-label="关闭积分说明" @click="closeRules"><Close /></button><span class="dialog-icon"><Coin /></span><span class="eyebrow">积分说明</span><h2 id="rules-title">用积分 开启新的练习</h2><p>积分功能正在准备中</p><div class="rule-item"><span>01</span><div><h3>生成新题需要积分</h3><p>新题生成将使用账号内的可用积分</p></div></div><div class="rule-item"><span>02</span><div><h3>消耗分值待公布</h3><p>具体分值与获取方式将在服务开放时说明</p></div></div><div class="rule-item"><span>03</span><div><h3>使用记录可追溯</h3><p>开放后可在积分明细中查看每次收支</p></div></div><div class="dialog-note">当前仅开放个人中心框架，此操作不会生成题目或扣除积分</div><button class="primary-button" @click="closeRules">知道了<ArrowRight /></button></div>
    </dialog>
  </div>
</template>

<style scoped lang="scss">
.account-page { --accent: var(--c-primary); --ink: var(--c-ink); --muted: var(--c-muted); --line: var(--c-line); --gradient: linear-gradient(120deg, var(--c-primary), #1e9fc4); min-height: 100vh; color: var(--ink); background: var(--c-bg); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif; }
.account-page svg { width: 19px; height: 19px; flex-shrink: 0; }
.account-page a { color: inherit; text-decoration: none; }
.account-page button { display: inline-flex; align-items: center; justify-content: center; gap: 9px; border: 0; background: none; color: inherit; }
.account-page :is(button, a) { transition: color .2s, background .2s, box-shadow .2s, transform .2s; }
.account-page :is(button, a):hover { transform: translateY(-1px); }
.account-page :is(button, a):active { transform: scale(.97); }
.account-page :is(button, a):focus-visible { outline: 3px solid var(--c-line-strong); outline-offset: 4px; }
.account-header { position: sticky; top: 0; z-index: 60; background: rgba(255,255,255,.92); backdrop-filter: saturate(180%) blur(12px); border-bottom: 1px solid var(--line); }
.header-inner { max-width: 1680px; margin: auto; height: 66px; padding: 0 40px; display: flex; align-items: center; gap: 32px; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 19px; font-weight: 800; letter-spacing: .5px; color: var(--c-primary-ink) !important; white-space: nowrap; }
.brand-symbol { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 10px; color: white; background: var(--gradient); box-shadow: 0 6px 16px rgba(11,110,104,.28); }
.brand-symbol svg { width: 18px; height: 18px; }
.brand small { display: block; font-size: 11px; color: #a9bec2; font-weight: 400; letter-spacing: .6px; line-height: 1.15; margin-top: -3px; }
.account-header nav { display: flex; gap: 8px; margin-left: 28px; }
.account-header nav a { padding: 7px 14px; border-radius: 9px; font-size: 14px; font-weight: 600; color: var(--c-ink-2); }
.account-header nav a:hover { color: var(--c-primary); background: var(--c-primary-soft); }
.header-user-menu { margin-left: auto; }
.account-layout { max-width: 1680px; padding: 36px 40px 0; margin: auto; display: grid; grid-template-columns: 208px minmax(0, 1fr); gap: 40px; }
.account-sidebar { display: flex; flex-direction: column; padding-top: 9px; }
.identity { padding: 0 16px 28px; display: flex; flex-direction: column; align-items: flex-start; gap: 7px; }
.avatar { width: 56px; height: 56px; display: grid; place-items: center; background: linear-gradient(140deg, var(--c-primary-soft), var(--c-bg)); border: 3px solid white; box-shadow: 0 3px 12px rgba(11,110,104,.1); color: var(--accent); border-radius: 16px; font-size: 24px; font-weight: 600; margin-bottom: 10px; }
.identity strong { font-size: 17px; max-width: 100%; overflow-wrap: anywhere; }
.identity > span:last-child { font-size: 14px; color: var(--muted); }
.section-nav { display: grid; gap: 7px; }
.section-nav button { justify-content: flex-start; padding: 13px 15px; width: 100%; border-radius: 9px; font-size: 14px; color: var(--c-ink-2); gap: 12px; }
.section-nav button.active { background: var(--c-primary-soft); color: var(--accent); font-weight: 600; }
.section-nav button:hover { background: var(--c-primary-soft); }
.nav-arrow { margin-left: auto; width: 13px !important; opacity: 0; }
.active .nav-arrow { opacity: 1; }
.sidebar-note { padding: 23px 17px; margin-top: 58px; border-top: 1px solid var(--c-line); }
.sidebar-note > svg { color: var(--c-muted); width: 21px; height: 21px; margin-bottom: 12px; }
.sidebar-note strong { display: block; font-size: 14px; font-weight: 500; }
.sidebar-note p { font-size: 13px; line-height: 1.9; color: var(--muted); margin-bottom: 0; }
.account-main { min-width: 0; }
.page-heading { display: flex; justify-content: space-between; align-items: center; gap: 20px; margin-bottom: 27px; }
.eyebrow { display: block; letter-spacing: .6px; font-size: 12px; color: var(--c-muted); font-weight: 600; }
h1 { font-size: 32px; letter-spacing: -.7px; margin: 7px 0 6px; font-weight: 650; }
.page-heading p { font-size: 14px; color: var(--muted); margin: 0; }
.release-tag { display: flex; align-items: center; gap: 7px; background: var(--c-surface); border: 1px solid var(--line); border-radius: 20px; padding: 6px 11px; color: var(--c-muted); font-size: 12px; white-space: nowrap; }
i { display: inline-block; width: 5px; height: 5px; border-radius: 50%; background: var(--c-primary); }
.content-stack { display: grid; gap: 20px; }
.balance-card { isolation: isolate; position: relative; overflow: hidden; color: var(--c-primary-ink); background: linear-gradient(120deg, #effaf8, #dff4f1); border: 1px solid var(--line); border-radius: 16px; padding: 25px 29px 0; box-shadow: var(--shadow-sm); }
.balance-top { display: flex; align-items: center; justify-content: space-between; position: relative; z-index: 1; }
.balance-top > span { display: flex; align-items: center; gap: 9px; color: var(--c-primary-ink); font-size: 14px; }
.on-dark { color: var(--c-ink-2) !important; font-size: 13px; padding: 6px; }
.on-dark svg { width: 12px; }
.balance-value { display: flex; align-items: baseline; gap: 15px; margin-top: 14px; position: relative; z-index: 1; }
.balance-value strong { font-size: 57px; font-weight: 450; line-height: 1.3; }
.balance-value > span { color: var(--c-muted); font-size: 13px; }
.balance-card > p { font-size: 13px; color: var(--c-ink-2); margin: 2px 0 23px; position: relative; z-index: 1; }
.balance-bottom { position: relative; z-index: 1; border-top: 1px solid var(--c-line-strong); display: flex; justify-content: space-between; padding: 14px 0; font-size: 13px; color: var(--c-primary-ink); }
.balance-bottom > span { display: flex; align-items: center; gap: 7px; }
.balance-bottom i { background: var(--c-primary); }
.balance-bottom button { font-size: 13px; color: var(--c-primary-ink); }
.balance-bottom svg { width: 12px; }
.balance-art { position: absolute; width: 290px; height: 290px; right: 8px; top: -43px; z-index: -1; display: grid; place-items: center; color: rgba(18,165,148,.24); transform: rotate(-18deg); }
.balance-art span { position: absolute; width: 100%; height: 100%; border: 1px solid rgba(18,165,148,.12); border-radius: 50%; }
.balance-art span:nth-child(2) { width: 78%; height: 78%; }
.balance-art span:nth-child(3) { width: 56%; height: 56%; background: rgba(18,165,148,.04); }
.balance-art svg { width: 94px; height: 94px; }
.summary-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.summary-card { display: flex; align-items: center; gap: 15px; background: var(--c-surface); border: 1px solid var(--line); border-radius: 11px; padding: 20px 23px; }
.summary-icon, .profile-icon { display: grid; place-items: center; width: 41px; height: 41px; border-radius: 11px; background: var(--c-primary-soft); color: var(--c-primary-ink); flex-shrink: 0; }
.summary-card div > span { display: block; color: var(--muted); font-size: 13px; }
.summary-card strong { display: block; font-size: 25px; font-weight: 450; line-height: 1.5; }
.summary-card small { font-size: 12px; color: var(--c-muted); margin-left: 8px; }
.pending { margin-left: auto; font-size: 12px; color: var(--c-muted); background: var(--c-bg); padding: 2px 7px; border-radius: 4px; }
.generation-card { display: flex; gap: 21px; align-items: center; padding: 27px; background: linear-gradient(110deg, white, var(--c-primary-soft)); border: 1px solid var(--c-line); border-radius: 16px; }
.generation-icon { display: grid; place-items: center; width: 53px; height: 63px; flex-shrink: 0; border-radius: 13px; background: var(--c-surface); color: var(--accent); box-shadow: 0 6px 22px rgba(11,110,104,.06); border: 1px solid var(--c-line); transform: rotate(-6deg); }
.generation-icon svg { width: 28px; height: 28px; }
.generation-copy h2 { margin: 6px 0; font-size: 18px; font-weight: 600; }
.generation-copy p { font-size: 13px; color: var(--muted); margin: 0 0 12px; }
.cost-note { display: flex; align-items: center; gap: 5px; color: var(--c-ink-2); font-size: 12px; }
.cost-note svg { width: 13px; height: 13px; }
.primary-button { font-weight: 700; padding: 10px 22px; background: var(--gradient) !important; color: white !important; border-radius: 7px; font-size: 14px; white-space: nowrap; }
.primary-button:hover { background: var(--c-primary-ink) !important; box-shadow: 0 4px 12px rgba(11,110,104,.15); }
.primary-button svg { width: 14px; }
.generation-card > button { margin-left: auto; }
.ledger-card, .profile-card { background: var(--c-surface); border: 1px solid var(--line); border-radius: 16px; }
.section-heading { display: flex; justify-content: space-between; align-items: center; gap: 15px; padding: 23px 25px 0; }
.section-heading h2 { margin: 0; font-size: 15px; font-weight: 600; }
.section-heading p { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
.text-button { color: var(--c-ink-2) !important; font-size: 13px; white-space: nowrap; }
.text-button:hover { color: var(--accent) !important; }
.text-button svg { width: 13px; }
.empty-ledger { padding: 36px 20px 38px; text-align: center; }
.empty-icon { display: inline-grid; place-items: center; width: 42px; height: 42px; border: 1px solid var(--c-line); background: var(--c-bg); border-radius: 16px; color: var(--c-muted); }
.empty-ledger h3 { font-size: 14px; font-weight: 500; color: var(--c-ink-2); margin: 13px 0 5px; }
.empty-ledger p { font-size: 12px; color: var(--c-muted); margin: 0; }
.ledger-filters { display: flex; gap: 7px; padding: 25px 25px 0; }
.ledger-filters button { font-size: 14px; padding: 6px 17px; border-radius: 6px; color: var(--c-muted); }
.ledger-filters .selected { background: var(--c-primary-soft); color: var(--accent); }
.full-ledger .empty-ledger { padding: 83px 20px 100px; min-height: 300px; }
.info-note { display: flex; gap: 10px; align-items: center; padding: 0 5px; font-size: 13px; color: var(--c-muted); }
.info-note svg { width: 15px; }
.profile-card dl { padding: 5px 26px 15px; margin: 15px 0 0; }
.profile-card dl > div { display: grid; grid-template-columns: 130px minmax(0, 1fr); padding: 19px 0; border-bottom: 1px solid var(--c-line); font-size: 14px; }
.profile-card dl > div:last-child { border: 0; }
dt { color: var(--c-muted); } dd { margin: 0; overflow-wrap: anywhere; }
.account-status { display: flex; align-items: center; gap: 6px; color: var(--c-primary-ink); }
.account-status i { background: var(--c-primary); }
.security-card { display: flex; align-items: center; gap: 17px; padding: 23px 25px; background: var(--c-surface); border: 1px solid var(--line); border-radius: 16px; }
.security-card h2 { margin: 0; font-size: 14px; font-weight: 600; }
.security-card p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
.secondary-button { margin-left: auto; display: flex; align-items: center; gap: 7px; font-size: 13px; border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; white-space: nowrap; }
.secondary-button svg { width: 13px; }
.account-footer { display: flex; gap: 12px; justify-content: center; padding: 26px 0; font-size: 12px; color: var(--c-muted); }
.account-footer > span { color: var(--c-muted); }
.rules-dialog { width: min(440px, calc(100vw - 32px)); border: 1px solid var(--c-line); border-radius: 18px; padding: 0; color: var(--ink); box-shadow: 0 24px 100px rgba(11,110,104,.18); opacity: 0; transform: translateY(8px); transition: opacity .18s, transform .18s, display .18s allow-discrete, overlay .18s allow-discrete; }
.rules-dialog[open] { opacity: 1; transform: translateY(0); }
.rules-dialog::backdrop { background: rgba(11,46,54,.32); backdrop-filter: blur(5px); opacity: 0; transition: opacity .18s, display .18s allow-discrete, overlay .18s allow-discrete; }
.rules-dialog[open]::backdrop { opacity: 1; }
@starting-style { .rules-dialog[open] { opacity: 0; transform: translateY(8px); }.rules-dialog[open]::backdrop { opacity: 0; } }
.rules-body { position: relative; padding: 33px; }
.dialog-close { position: absolute; right: 13px; top: 13px; padding: 6px; border-radius: 50%; color: var(--c-muted) !important; }
.dialog-close:hover { background: var(--c-primary-soft) !important; }
.dialog-icon { display: grid; place-items: center; background: var(--c-primary-soft); color: var(--accent); border-radius: 13px; height: 49px; width: 49px; margin-bottom: 24px; }
.dialog-icon svg { width: 27px; height: 27px; }
.rules-body h2 { font-size: 23px; margin: 8px 0 4px; font-weight: 600; }
.rules-body > p { color: var(--muted); font-size: 14px; margin: 0 0 25px; }
.rule-item { display: flex; gap: 14px; padding: 13px 0; border-top: 1px solid var(--line); }
.rule-item > span { font-size: 13px; color: var(--c-primary); padding-top: 2px; }
.rule-item h3 { margin: 0 0 4px; font-size: 14px; font-weight: 500; }
.rule-item p { margin: 0; font-size: 13px; color: var(--muted); }
.dialog-note { color: var(--c-muted); font-size: 12px; line-height: 1.8; padding: 14px; background: var(--c-bg); border-radius: 7px; margin: 16px 0; }
.rules-body > .primary-button { width: 100%; }
.section-enter-active, .section-leave-active { transition: opacity .18s, transform .18s; }
.section-enter-from { opacity: 0; transform: translateY(8px); }
.section-leave-to { opacity: 0; transform: translateY(-5px); }
.account-header, .account-sidebar, .page-heading, .account-footer { animation: appear .4s both; }
.content-stack > * { animation: appear .45s both; }
.content-stack > :nth-child(2) { animation-delay: .05s; }.content-stack > :nth-child(3) { animation-delay: .1s; }.content-stack > :nth-child(4) { animation-delay: .15s; }
.rules-dialog[open] { animation: appear .2s both; }
@keyframes appear { from { opacity: 0; transform: translateY(9px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 1050px) { .account-layout { gap: 28px; grid-template-columns: 170px minmax(0, 1fr); }.generation-card { gap: 15px; padding: 23px; }.generation-icon { display: none; }.summary-card { padding: 18px; }.pending { display: none; } }
@media (max-width: 760px) { .header-inner { height: 66px; padding: 0 16px; gap: 14px; }.account-header nav { margin-left: auto; gap: 0; }.account-header nav a { font-size: 12px; padding: 6px 8px; }.brand { font-size: 16px; }.brand small { font-size: 8px; }.account-layout { padding: 23px 20px 0; display: block; }.identity, .sidebar-note { display: none; }.account-sidebar { padding: 0; margin-bottom: 25px; }.section-nav { display: flex; border-bottom: 1px solid var(--line); gap: 6px; }.section-nav button { width: auto; padding: 10px 13px; gap: 7px; font-size: 14px; border-radius: 7px 7px 0 0; }.nav-arrow { display: none; }.section-nav button > svg { width: 15px; }.page-heading { gap: 9px; align-items: flex-start; }.page-heading p { font-size: 12px; }.release-tag { font-size: 9px; padding: 5px 8px; }.eyebrow { font-size: 9px; }h1 { font-size: 24px; }.balance-card { padding: 22px 23px 0; }.balance-art { right: -60px; }.summary-grid { gap: 12px; }.summary-card { gap: 10px; padding: 16px 13px; }.summary-icon { height: 33px; width: 33px; border-radius: 9px; }.summary-card small { display: none; }.generation-card { flex-wrap: wrap; padding: 22px; }.generation-copy { flex: 1 1 230px; }.generation-card > button { margin-left: 0; }.generation-copy h2 { font-size: 18px; }.section-heading { padding: 20px 20px 0; }.section-heading p { font-size: 12px; }.empty-ledger { padding: 30px 18px; }.empty-ledger p { line-height: 1.9; }.security-card { flex-wrap: wrap; padding: 20px; }.security-card p { font-size: 12px; }.profile-card dl > div { grid-template-columns: 100px minmax(0, 1fr); }.rules-body { padding: 28px; } }
@media (max-width: 520px) { .header-inner { gap: 8px; }.brand { gap: 8px; font-size: 17px; }.brand small { display: none; }.brand-symbol { width: 28px; height: 28px; } }
@media (prefers-reduced-motion: reduce) { .account-page *, .account-page *::before, .account-page *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; } }
</style>
