<template>
  <div class="admin-page">
    <!-- 与其他页面一致：顶部主菜单常驻，「会员管理」高亮 -->
    <SiteNav active="member-admin" />

    <header class="page-head">
      <div>
        <div class="eyebrow">MEMBER CONSOLE</div>
        <h1>会员管理后台</h1>
        <p class="sub">仅平台管理员可见。涉及资金的操作都会留操作人与原因。</p>
      </div>
      <button class="ghost" @click="router.push({ name: 'home' })">返回首页</button>
    </header>

    <div v-if="msg" :class="['notice', { error: isError }]">{{ msg }}</div>

    <nav class="tabs">
      <button
        v-for="item in tabs"
        :key="item.key"
        :class="['tab', { on: tab === item.key }]"
        @click="switchTab(item.key)"
      >
        {{ item.label }}
      </button>
    </nav>

    <!-- 台账 -->
    <section v-if="tab === 'ledger'">
      <div class="stats">
        <div class="stat"><div class="k">累计发放</div><div class="v">{{ summary?.totalGranted ?? 0 }}</div></div>
        <div class="stat"><div class="k">累计消耗</div><div class="v used">{{ summary?.totalSpent ?? 0 }}</div></div>
        <div class="stat"><div class="k">沉淀未消耗</div><div class="v pool">{{ summary?.pending ?? 0 }}</div></div>
        <div class="stat"><div class="k">人工调账次数</div><div class="v">{{ summary?.manualOps ?? 0 }}</div></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>人工调账</h2>
          <span class="hint">原因必填；扣回不会把余额扣成负数（只扣到 0）</span>
        </div>
        <div class="grant">
          <input v-model="grantForm.userId" class="input" placeholder="目标用户 ID（JWT sub）" />
          <input v-model.number="grantForm.points" type="number" class="input" placeholder="数量，负数为扣回" />
          <input v-model="grantForm.reason" class="input" placeholder="原因（必填）" />
          <button class="solid" @click="doGrant">提交</button>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>最近流水</h2></div>
        <table class="table">
          <thead>
            <tr><th>时间</th><th>用户</th><th>类型</th><th class="num">变动</th><th class="num">变动后</th><th>操作人</th><th>备注</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in ledger" :key="row.id">
              <td class="muted">{{ short(row.createdAt) }}</td>
              <td class="mono">{{ row.userId }}</td>
              <td><span class="chip">{{ row.type }}</span></td>
              <td :class="['num', row.delta > 0 ? 'plus' : 'minus']">{{ row.delta > 0 ? '+' : '' }}{{ row.delta }}</td>
              <td class="num">{{ row.balanceAfter }}</td>
              <td class="muted">{{ row.operator || '系统' }}</td>
              <td class="muted">{{ row.remark || '—' }}</td>
            </tr>
            <tr v-if="!ledger.length"><td colspan="7" class="empty">暂无流水</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 规则配置 -->
    <section v-else-if="tab === 'rules'">
      <div class="panel">
        <div class="panel-head">
          <h2>积分配置</h2>
          <span class="hint">
            改价只影响之后的行为，已解锁真题 / 已扣费新题不追溯；<b>1 元 = 10 积分不可改</b>
          </span>
        </div>
        <table class="table">
          <thead>
            <tr><th>配置项</th><th class="num">当前值</th><th class="num">范围</th><th>新值</th><th>原因</th><th></th></tr>
          </thead>
          <tbody>
            <tr v-for="rule in rules" :key="rule.key">
              <td>
                <div class="who">{{ rule.label }}</div>
                <div class="mono small">{{ rule.key }}</div>
              </td>
              <td class="num">{{ rule.value }}</td>
              <td class="num muted">{{ rule.min }} ~ {{ rule.max }}</td>
              <td><input v-model.number="ruleDrafts[rule.key]" type="number" class="mini" /></td>
              <td><input v-model="ruleReasons[rule.key]" class="mini wide" placeholder="必填" /></td>
              <td><button class="ghost mini-btn" @click="saveRule(rule)">保存</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 邀请风控 -->
    <section v-else-if="tab === 'invite'">
      <div class="stats">
        <div class="stat"><div class="k">本月邀请</div><div class="v">{{ summary?.monthInvited ?? 0 }}</div></div>
        <div class="stat"><div class="k">已发放积分</div><div class="v pool">{{ summary?.inviteGranted ?? 0 }}</div></div>
        <div class="stat"><div class="k">已拦截</div><div class="v used">{{ summary?.blockedInvites ?? 0 }}</div></div>
        <div class="stat"><div class="k">转人工（超月上限）</div><div class="v">{{ summary?.pendingInvites ?? 0 }}</div></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h2>邀请明细</h2></div>
        <table class="table">
          <thead><tr><th>时间</th><th>邀请人</th><th>被邀请人</th><th>邀请码</th><th>状态</th></tr></thead>
          <tbody>
            <tr v-for="row in invites" :key="row.id">
              <td class="muted">{{ short(row.createdAt) }}</td>
              <td class="mono">{{ row.inviterId }}</td>
              <td class="mono">{{ row.inviteeId }}</td>
              <td class="mono">{{ row.code }}</td>
              <td><span :class="['chip', row.status === 'BLOCKED' ? 'bad' : row.status === 'PENDING' ? 'warn' : 'ok']">{{ inviteStatus(row.status) }}</span></td>
            </tr>
            <tr v-if="!invites.length"><td colspan="5" class="empty">暂无邀请记录</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 佣金 -->
    <section v-else-if="tab === 'commission'">
      <div class="panel">
        <div class="panel-head">
          <h2>佣金结算</h2>
          <span class="hint">共 {{ summary?.commissionCount ?? 0 }} 条；T+7 解冻后进入可提现</span>
        </div>
        <table class="table">
          <thead><tr><th>邀请人</th><th>被邀请人</th><th>类型</th><th class="num">金额</th><th>状态</th><th>解冻时间</th></tr></thead>
          <tbody>
            <tr v-for="row in commissions" :key="row.id">
              <td class="mono">{{ row.inviterId }}</td>
              <td class="mono">{{ row.inviteeId }}</td>
              <td>{{ row.type === 'FIRST' ? '首充' : '续充 6%' }}</td>
              <td class="num">¥{{ row.amount }}</td>
              <td><span class="chip">{{ row.status }}</span></td>
              <td class="muted">{{ short(row.unfreezeAt) }}</td>
            </tr>
            <tr v-if="!commissions.length"><td colspan="6" class="empty">暂无佣金记录</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 充值审批 -->
    <section v-else-if="tab === 'recharge'">
      <div class="panel">
        <div class="panel-head">
          <h2>充值审批</h2>
          <span class="hint">只有通过才会入账；驳回不产生任何流水</span>
          <select v-model="rechargeStatus" class="input status-filter" @change="loadRechargeOrders">
            <option value="PENDING">待审批</option>
            <option value="PAID">已通过</option>
            <option value="REJECTED">已驳回</option>
            <option value="">全部</option>
          </select>
        </div>
        <table class="table rch-table">
          <thead>
            <tr><th>姓名</th><th>用户 ID</th><th class="num">金额（元）</th><th class="num">积分</th><th>状态</th><th>提交时间</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="o in rechargeOrders" :key="o.id">
              <td class="who">{{ o.userName || '—' }}</td>
              <td class="mono small">{{ o.userId }}</td>
              <td class="num">¥{{ o.amountCny }}</td>
              <td class="num">{{ o.points }}</td>
              <td>
                <span :class="['chip', o.status === 'PAID' ? 'ok' : o.status === 'REJECTED' ? 'bad' : 'warn']">
                  {{ orderStatus(o.status) }}
                </span>
              </td>
              <td class="muted">{{ short(o.createdAt) }}</td>
              <td>
                <template v-if="o.status === 'PENDING'">
                  <button class="ghost mini-btn" @click="reviewRecharge(o.id, true)">通过</button>
                  <button class="ghost mini-btn" @click="reviewRecharge(o.id, false)">驳回</button>
                </template>
                <span v-else class="muted">已处理</span>
              </td>
            </tr>
            <tr v-if="!rechargeOrders.length">
              <td colspan="7" class="empty">{{ rechargeStatus === 'PENDING' ? '没有待处理的充值申请' : '该状态下没有充值申请' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 团队与审批 -->
    <section v-else>
      <div class="panel">
        <div class="panel-head">
          <h2>额度申请审批</h2>
          <span class="hint">仅平台管理员可批；通过后额度直接进团队池</span>
        </div>
        <table class="table apps-table">
          <thead><tr><th>申请额度</th><th>用途</th><th>期望到账</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="app in applications" :key="app.id">
              <td class="num">{{ app.quota }}</td>
              <td>{{ app.purpose }}</td>
              <td class="muted">{{ app.expectDate || '—' }}</td>
              <td><span :class="['chip', app.status === 'APPROVED' ? 'ok' : app.status === 'REJECTED' ? 'bad' : 'warn']">{{ appStatus(app.status) }}</span></td>
              <td>
                <template v-if="app.status === 'PENDING'">
                  <button class="ghost mini-btn" @click="review(app.id, true)">通过</button>
                  <button class="ghost mini-btn" @click="review(app.id, false)">驳回</button>
                </template>
                <span v-else class="muted">已处理</span>
              </td>
            </tr>
            <tr v-if="!applications.length"><td colspan="5" class="empty">暂无额度申请</td></tr>
          </tbody>
        </table>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>团队</h2>
          <span class="hint">创建团队时需指定团队管理员（该账号会成为 team_admin 并占一个成员名额）</span>
        </div>
        <div class="grant">
          <input v-model="teamForm.name" class="input" placeholder="团队名称" />
          <input v-model="teamForm.adminUserId" class="input" placeholder="团队管理员用户 ID（UUID，不是用户名）" />
          <input v-model="teamForm.term" class="input" placeholder="期次，如 2026 秋季" />
          <input v-model.number="teamForm.quotaTotal" type="number" class="input" placeholder="初始额度" />
          <button class="solid" @click="createTeam">创建团队</button>
        </div>
        <table class="table" style="margin-top: 14px">
          <thead><tr><th>团队</th><th>邀请码</th><th class="num">总额度</th><th class="num">池内</th><th class="num">已消费</th><th>管理员</th></tr></thead>
          <tbody>
            <tr v-for="t in teams" :key="String(t.id)">
              <td class="who">{{ t.name }}</td>
              <td class="mono">{{ t.inviteCode }}</td>
              <td class="num">{{ t.quotaTotal }}</td>
              <td class="num pool">{{ t.pool }}</td>
              <td class="num">{{ t.quotaUsed }}</td>
              <td class="mono small">{{ t.adminUserId }}</td>
            </tr>
            <tr v-if="!teams.length"><td colspan="6" class="empty">还没有团队</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import SiteNav from '@/components/site/SiteNav.vue'
import {
  memberAdminApi,
  type AdminSummary,
  type QuotaApplication,
  type RechargeOrder,
  type RuleItem,
} from '@/api/member'

type TabKey = 'ledger' | 'rules' | 'invite' | 'commission' | 'recharge' | 'team'

const router = useRouter()

const tab = ref<TabKey>('ledger')
const tabs: { key: TabKey; label: string }[] = [
  { key: 'ledger', label: '积分台账' },
  { key: 'rules', label: '积分配置' },
  { key: 'invite', label: '邀请风控' },
  { key: 'commission', label: '佣金结算' },
  { key: 'recharge', label: '充值审批' },
  { key: 'team', label: '团队审批' },
]

interface AdminLedgerRow {
  id: string
  userId: string
  type: string
  delta: number
  balanceAfter: number
  remark: string | null
  operator: string | null
  createdAt: string
}

const summary = ref<AdminSummary | null>(null)
const ledger = ref<AdminLedgerRow[]>([])
const rules = ref<RuleItem[]>([])
const invites = ref<Record<string, string>[]>([])
const commissions = ref<Record<string, string>[]>([])
const applications = ref<QuotaApplication[]>([])
const teams = ref<Record<string, unknown>[]>([])
const rechargeOrders = ref<RechargeOrder[]>([])
/** 充值审批列表的筛选：默认只看待审批，处理完的留在「已通过 / 已驳回」里可查 */
const rechargeStatus = ref('PENDING')

const ruleDrafts = reactive<Record<string, number>>({})
const ruleReasons = reactive<Record<string, string>>({})

const grantForm = reactive({ userId: '', points: 0, reason: '' })
const teamForm = reactive({ name: '', adminUserId: '', term: '', quotaTotal: 20000 })

/** 用户 ID 一律是 UUID：团队管理员填用户名会建出无人可登录的 team_admin 记录 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/* 人工调账的幂等单号：同一次提交（双击 / 重试）复用，成功后换新 */
let grantRequestId = crypto.randomUUID()

const msg = ref('')
const isError = ref(false)

function notify(text: string, error = false): void {
  msg.value = text
  isError.value = error
  window.setTimeout(() => {
    if (msg.value === text) msg.value = ''
  }, 4000)
}

function short(value: string | null | undefined): string {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 16)
}

function inviteStatus(status: string): string {
  if (status === 'ACTIVE') return '已发放'
  if (status === 'PENDING') return '待复核'
  if (status === 'BLOCKED') return '已拦截'
  return status
}

function appStatus(status: string): string {
  if (status === 'PENDING') return '待审批'
  if (status === 'APPROVED') return '已通过'
  if (status === 'REJECTED') return '已驳回'
  return status
}

async function loadSummary(): Promise<void> {
  summary.value = await memberAdminApi.summary()
}

async function loadLedger(): Promise<void> {
  const data = await memberAdminApi.ledger(80)
  ledger.value = data.items
}

async function loadRules(): Promise<void> {
  rules.value = await memberAdminApi.rules()
  for (const rule of rules.value) ruleDrafts[rule.key] = rule.value
}

async function loadInvites(): Promise<void> {
  invites.value = (await memberAdminApi.invites()).items
}

async function loadCommissions(): Promise<void> {
  commissions.value = (await memberAdminApi.commissions()).items
}

async function loadTeamTab(): Promise<void> {
  applications.value = await memberAdminApi.applications()
  teams.value = await memberAdminApi.teams()
}

async function loadRechargeOrders(): Promise<void> {
  try {
    const result = await memberAdminApi.rechargeOrders(rechargeStatus.value)
    rechargeOrders.value = result.items
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载充值申请失败', true)
  }
}

/** 审批充值：通过即入账（后端同一套入账逻辑），驳回不动余额 */
async function reviewRecharge(id: string, approve: boolean): Promise<void> {
  try {
    await memberAdminApi.reviewRecharge(id, approve)
    await Promise.all([loadRechargeOrders(), loadSummary()])
    notify(approve ? '已通过，积分已入账' : '已驳回')
  } catch (e) {
    notify(e instanceof Error ? e.message : '审批失败', true)
  }
}

function orderStatus(status: string): string {
  if (status === 'PENDING') return '待审批'
  if (status === 'PAID') return '已到账'
  if (status === 'REJECTED') return '已驳回'
  if (status === 'REFUNDED') return '已退款'
  return status
}

async function switchTab(next: TabKey): Promise<void> {
  tab.value = next
  try {
    if (next === 'ledger') await loadLedger()
    if (next === 'rules') await loadRules()
    if (next === 'invite') await loadInvites()
    if (next === 'commission') await loadCommissions()
    if (next === 'recharge') await loadRechargeOrders()
    if (next === 'team') await loadTeamTab()
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载失败', true)
  }
}

async function doGrant(): Promise<void> {
  if (!grantForm.userId.trim() || !grantForm.reason.trim()) {
    notify('目标用户与原因都必须填写', true)
    return
  }
  try {
    const result = await memberAdminApi.grant({
      userId: grantForm.userId.trim(),
      points: grantForm.points,
      reason: grantForm.reason.trim(),
      requestId: grantRequestId,
    })
    notify(`已调整，目标余额 ${result.balance}`)
    grantForm.points = 0
    grantForm.reason = ''
    /* 提交成功后换新幂等单号：下一次调账是独立的一笔 */
    grantRequestId = crypto.randomUUID()
    await Promise.all([loadSummary(), loadLedger()])
  } catch (e) {
    notify(e instanceof Error ? e.message : '调账失败', true)
  }
}

async function saveRule(rule: RuleItem): Promise<void> {
  const reason = (ruleReasons[rule.key] ?? '').trim()
  if (!reason) {
    notify('修改配置必须填写原因', true)
    return
  }
  try {
    await memberAdminApi.updateRule(rule.key, ruleDrafts[rule.key], reason)
    ruleReasons[rule.key] = ''
    await loadRules()
    notify('已保存，对之后的行为生效')
  } catch (e) {
    notify(e instanceof Error ? e.message : '保存失败', true)
  }
}

async function review(id: string, approve: boolean): Promise<void> {
  try {
    await memberAdminApi.review(id, approve)
    await loadTeamTab()
    await loadSummary()
    notify(approve ? '已通过，额度已进团队池' : '已驳回')
  } catch (e) {
    notify(e instanceof Error ? e.message : '审批失败', true)
  }
}

async function createTeam(): Promise<void> {
  if (!teamForm.name.trim() || !teamForm.adminUserId.trim()) {
    notify('团队名称与管理员 ID 必填', true)
    return
  }
  /* 管理员必须填用户 UUID：填成用户名会建出一条永远对不上登录身份的 team_admin 记录 */
  if (!UUID_RE.test(teamForm.adminUserId.trim())) {
    notify('团队管理员要填用户 UUID（形如 8ec7797c-…），不能填用户名', true)
    return
  }
  try {
    const result = await memberAdminApi.createTeam({
      name: teamForm.name.trim(),
      adminUserId: teamForm.adminUserId.trim(),
      term: teamForm.term,
      quotaTotal: teamForm.quotaTotal,
    })
    notify(`团队已创建，邀请码 ${result.inviteCode}`)
    teamForm.name = ''
    teamForm.adminUserId = ''
    await loadTeamTab()
  } catch (e) {
    notify(e instanceof Error ? e.message : '创建失败', true)
  }
}

onMounted(async () => {
  try {
    await loadSummary()
    await Promise.all([loadLedger(), loadRules()])
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载失败', true)
  }
})
</script>

<style scoped>
.admin-page {
  min-height: 100vh;
  padding: 96px 40px 64px;
  max-width: 1240px;
  margin: 0 auto;
  color: #0b2e36;
  font-family: Inter, 'Microsoft YaHei', sans-serif;
}
.page-head {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  margin-bottom: 22px;
}
.page-head h1 {
  margin: 6px 0;
  font-size: 30px;
  font-weight: 800;
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 2px;
  color: #7c99a1;
  font-weight: 700;
}
.sub {
  margin: 0;
  font-size: 13.5px;
  color: #4a6572;
}
.page-head .ghost {
  margin-left: auto;
}
.tabs {
  display: flex;
  gap: 6px;
  margin: 18px 0;
  border-bottom: 1px solid #dcede0;
}
.tab {
  padding: 10px 16px;
  border: none;
  background: none;
  font-size: 14px;
  font-weight: 700;
  color: #4a6572;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  font-family: inherit;
}
.tab.on {
  color: #0b6e68;
  border-bottom-color: #12a594;
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.stat {
  background: #fff;
  border: 1px solid #dcede0;
  border-radius: 14px;
  padding: 16px;
}
.stat .k {
  font-size: 12.5px;
  color: #7c99a1;
}
.stat .v {
  font-size: 24px;
  font-weight: 800;
  margin-top: 4px;
}
.stat .v.pool {
  color: #12a594;
}
.stat .v.used {
  color: #1e9fc4;
}
.panel {
  background: #fff;
  border: 1px solid #dcede0;
  border-radius: 16px;
  padding: 20px;
  margin-bottom: 16px;
  box-shadow: 0 2px 8px rgba(11, 110, 104, 0.06);
}
.panel-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 12px;
}
.panel-head h2 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 800;
}
.hint {
  font-size: 12.5px;
  color: #7c99a1;
  line-height: 1.7;
}
.grant {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.table th {
  text-align: left;
  font-size: 12px;
  color: #7c99a1;
  font-weight: 700;
  padding: 8px 10px;
  border-bottom: 1px solid #eaf5f5;
}
.table td {
  padding: 10px;
  border-bottom: 1px solid #f3fafa;
}
.table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
/* 申请审批表：额度列按内容定宽，富余宽度留给「用途」；
   自动布局会把额度列撑到近 200px，数字右对齐后与表头离得很远 */
.apps-table {
  table-layout: fixed;
}
.apps-table th:nth-child(1) {
  width: 120px;
}
.apps-table th:nth-child(3) {
  width: 130px;
}
.apps-table th:nth-child(4) {
  width: 110px;
}
.apps-table th:nth-child(5) {
  width: 160px;
}
.apps-table td.num {
  text-align: left;
}
.apps-table td {
  overflow-wrap: anywhere;
}
/* 充值审批：右侧状态筛选 + 按内容定宽，金额不再被撑出一大截空档 */
.status-filter {
  margin-left: auto;
  flex: 0 0 auto;
  max-width: 140px;
}
.rch-table {
  table-layout: fixed;
}
/* 列布局：姓名（定宽）+ 用户 ID（弹性，放得下完整 UUID）+ 两个窄数值列 + 状态 / 时间 / 操作 */
.rch-table th:nth-child(1) {
  width: 150px;
}
.rch-table th:nth-child(3) {
  width: 80px;
}
.rch-table th:nth-child(4) {
  width: 62px;
}
/* 两个数值列居中：表头与数值都不贴边，窄列看起来才不空 */
.rch-table th:nth-child(3),
.rch-table th:nth-child(4),
.rch-table td.num {
  text-align: center;
}
.rch-table th:nth-child(5) {
  width: 82px;
}
.rch-table th:nth-child(6) {
  width: 140px;
}
/* 操作列要能并排放下「通过 / 驳回」两个按钮，窄了就会折成两行 */
.rch-table th:nth-child(7) {
  width: 148px;
}
.rch-table td:nth-child(7) {
  white-space: nowrap;
}
.rch-table td {
  overflow-wrap: anywhere;
}
.muted {
  color: #7c99a1;
}
.mono {
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px;
}
.small {
  font-size: 11.5px;
}
.who {
  font-weight: 700;
}
.plus {
  color: #1f8a5f;
  font-weight: 700;
}
.minus {
  color: #d95c45;
  font-weight: 700;
}
.pool {
  color: #12a594;
  font-weight: 700;
}
.chip {
  display: inline-block;
  padding: 2px 9px;
  border-radius: 999px;
  background: #effaf8;
  color: #0b6e68;
  font-size: 12px;
  font-weight: 700;
}
.chip.ok {
  background: #eaf7ee;
  color: #1f8a5f;
}
.chip.bad {
  background: #fdf1ee;
  color: #a8402b;
}
.chip.warn {
  background: #fff8e6;
  color: #8a6116;
}
.empty {
  text-align: center;
  color: #a9bec2;
  padding: 24px 0;
}
.input {
  flex: 1;
  min-width: 160px;
  padding: 10px 12px;
  border: 1px solid #dcede0;
  border-radius: 10px;
  font-size: 13.5px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}
.input:focus {
  border-color: #12a594;
}
.mini {
  width: 92px;
  padding: 6px 8px;
  border: 1px solid #dcede0;
  border-radius: 8px;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
}
.mini.wide {
  width: 180px;
}
.mini-btn {
  padding: 6px 10px;
  font-size: 12px;
  margin-right: 6px;
}
.solid {
  padding: 10px 18px;
  border: none;
  border-radius: 10px;
  background: linear-gradient(120deg, #12a594, #1e9fc4);
  color: #fff;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
}
.ghost {
  padding: 8px 14px;
  border: 1px solid #dcede0;
  border-radius: 10px;
  background: #fff;
  color: #0b6e68;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
}
.notice {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 13px;
  margin-bottom: 14px;
  background: #effaf8;
  border: 1px solid #b8e8e2;
  color: #0b6e68;
}
.notice.error {
  background: #fdf1ee;
  border-color: #f0c0b5;
  color: #a8402b;
}
@media (max-width: 900px) {
  .admin-page {
    padding: 88px 18px 48px;
  }
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  /* 窄屏放不下固定列宽：回到自动布局 */
  .apps-table,
  .rch-table {
    table-layout: auto;
  }
  .apps-table th:nth-child(n),
  .rch-table th:nth-child(n) {
    width: auto;
  }
}
</style>
