<template>
  <div class="member-page">
    <!-- 与其他页面一致：顶部主菜单常驻，管理员在这里也能进「会员管理」 -->
    <SiteNav active="member-center" />

    <header class="page-head">
      <div>
        <div class="eyebrow">MEMBER CENTER</div>
        <h1>积分中心</h1>
        <p class="sub">
          站内只有一套价：<b>1 元 = {{ pointsPerCny }} 积分</b>。历年真题消耗
          {{ rules.price_paper ?? store.pricePaper }} 积分，案例资料打包下载消耗
          {{ rules.price_case_pack ?? store.priceCasePack }} 积分，新题演易消耗
          {{ rules.price_new ?? store.priceNew }} 积分。
        </p>
      </div>
      <button class="ghost" @click="goHome">返回首页</button>
    </header>

    <div v-if="error" class="notice error">{{ error }}</div>

    <!-- 余额 -->
    <section class="wallet">
      <div class="wallet-main">
        <div class="lab">个人总积分</div>
        <div class="num">{{ store.totalBalance }}<small>积分</small></div>
        <div class="tip">余额　个人 {{ store.balance }} · 团队 {{ store.teamBalance }}</div>
        <div class="tip">累计获得　个人 {{ store.overview?.earned ?? 0 }} · 团队 {{ store.teamBalance + store.teamSpent }}</div>
        <div class="tip">累计消耗　个人 {{ store.personalSpent }} · 团队 {{ store.teamSpent }}</div>
      </div>
      <div class="wallet-acts">
        <button class="solid" @click="switchTab('recharge')">去充值</button>
        <button class="ghost-light" @click="switchTab('invite')">邀请用户</button>
      </div>
    </section>

    <!-- tabs -->
    <nav ref="tabsEl" class="tabs">
      <button
        v-for="item in tabs"
        :key="item.key"
        :class="['tab', { on: tab === item.key }]"
        @click="switchTab(item.key)"
      >
        {{ item.label }}
      </button>
    </nav>

    <!-- 积分明细 -->
    <section v-if="tab === 'ledger'" class="panel">
      <div class="panel-head">
        <h2>积分明细</h2>
      </div>
      <table class="table">
        <thead>
          <tr>
            <th>时间</th>
            <th>类型</th>
            <th class="num">个人积分</th>
            <th class="num">团队积分</th>
            <th class="num">个人余额</th>
            <th>来路</th>
            <th>操作人</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in ledger" :key="row.id">
            <td class="muted">{{ formatTime(row.createdAt) }}</td>
            <td><span class="chip">{{ row.type }}</span></td>
            <td class="num" :class="row.delta > 0 ? 'plus' : row.delta < 0 ? 'minus' : 'zero'">{{ signed(row.delta) }}</td>
            <td class="num" :class="row.teamDelta > 0 ? 'plus' : row.teamDelta < 0 ? 'minus' : 'zero'">{{ signed(row.teamDelta, true) }}</td>
            <td class="num">{{ row.balanceAfter }}</td>
            <td class="muted">{{ ledgerRemarkText(row.remark) || '—' }}</td>
            <td class="muted">{{ row.operator || '系统' }}</td>
          </tr>
          <tr v-if="!ledger.length">
            <td colspan="7" class="empty">还没有积分流水，登录即送 100 积分</td>
          </tr>
        </tbody>
      </table>
      <SimplePager
        :page="ledgerPage"
        :page-count="ledgerPageCount"
        :total="ledgerTotal"
        @change="gotoLedgerPage"
      />
    </section>

    <!-- 充值 -->
    <section v-else-if="tab === 'recharge'" class="panel">
      <div class="panel-head">
        <h2>充值积分</h2>
      </div>
      <p v-if="rechargeMsg" class="notice ok">{{ rechargeMsg }}</p>

      <!-- 支付中：展示收银台链接/二维码，并轮询到账结果 -->
      <div v-if="paying && payParams" class="rcard pay-wait">
        <div class="rate">待支付 ¥{{ payParams.amountCny }}</div>
        <div class="req">到账 {{ payParams.points }} 积分 · {{ channelLabel(payParams.channel) }}</div>
        <p class="dev-note">{{ payParams.hint }}</p>
        <a
          v-if="payParams.payUrl"
          class="solid wide pay-open"
          :href="payParams.payUrl"
          target="_blank"
          rel="noopener"
        >
          打开收银台继续支付
        </a>
        <div v-if="payParams.qrCode" class="pay-code">
          <img v-if="qrImage" class="pay-qr" :src="qrImage" alt="微信支付二维码" />
          <p v-else class="muted small">二维码生成失败，请刷新页面重试</p>
        </div>
        <p class="muted small">
          支付完成后本页会自动刷新到账结果（{{ polling ? '正在等待渠道确认…' : '已停止轮询' }}）；也可以稍后回来看「我的充值订单」。
        </p>
        <button class="ghost" @click="cancelPay">取消支付</button>
      </div>

      <div v-else class="recharge">
        <div class="rcard">
          <div class="rate">1 元 = {{ pointsPerCny }} 积分</div>
          <div class="rmoney">¥{{ amount }}</div>
          <div class="req">到账 {{ estimatedPoints }} 积分</div>
          <label class="fl">充值金额（元）</label>
          <input v-model.number="amount" type="number" :min="rechargeMin" step="0.01" class="input" />
          <div class="quick">
            <button v-for="v in quickAmounts" :key="v" class="ghost" @click="amount = v">
              ¥{{ v }}
            </button>
          </div>
          <!-- 渠道由后端按配置下发：未开通时 payChannels 为空，自动退回人工审批流程 -->
          <template v-if="payChannels.length">
            <label class="fl">支付方式</label>
            <div class="quick">
              <button
                v-for="c in payChannels"
                :key="c.code"
                :class="['ghost', { on: payChannel === c.code }]"
                @click="payChannel = c.code"
              >
                {{ c.label }}
              </button>
            </div>
          </template>
          <button class="solid wide" :disabled="!canRecharge || submitting" @click="doRecharge">
            {{ submitLabel }}
          </button>
          <p v-if="payChannels.length" class="dev-note">
            支付成功后积分立即到账；未支付或支付失败不产生任何流水。
          </p>
          <!-- 未开通在线支付：充值必须由平台管理员审批，不能点一下就到自己账上 -->
          <p v-else class="dev-note">
            提交后进入「待审批」，平台管理员通过后积分才到账；驳回不产生任何流水。
          </p>
        </div>
        <div class="rcard side">
          <h3>充值说明</h3>
          <dl>
            <dt>金额</dt><dd>支持两位小数，最低 {{ rechargeMin }} 元；积分四舍五入取整</dd>
            <dt>{{ payChannels.length ? '到账' : '审批' }}</dt>
            <dd>{{ payChannels.length ? '支付成功后积分立即到账' : '提交后由平台管理员审批，通过即到账' }}</dd>
            <dt>换算</dt><dd>1 元 = {{ pointsPerCny }} 积分</dd>
            <dt>用途</dt><dd>真题 {{ rules.price_paper ?? store.pricePaper }} 积分/道；案例资料打包下载 {{ rules.price_case_pack ?? store.priceCasePack }} 积分/例；新题演易 {{ rules.price_new ?? store.priceNew }} 积分/道</dd>
            <dt>有效期</dt><dd>积分永不过期</dd>
            <dt>不可提现</dt><dd>只兑换站内服务，不可转让</dd>
            <dt>退款</dt><dd>订单退款同步追回该笔积分与激励</dd>
            <dt>失败</dt>
            <dd>{{ payChannels.length ? '未支付或支付失败不产生任何流水' : '未通过审批不产生任何流水' }}</dd>
          </dl>
        </div>
      </div>

      <table class="table" style="margin-top: 16px">
        <thead>
          <tr>
            <th>我的充值订单</th><th class="num">金额（元）</th><th class="num">积分</th>
            <th>方式</th><th>状态</th><th>提交时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in orders" :key="o.id">
            <td class="mono small">{{ o.id.slice(0, 8) }}</td>
            <td class="num">¥{{ o.amountCny }}</td>
            <td class="num">{{ o.points }}</td>
            <td>{{ o.payChannel ? channelLabel(o.payChannel) : '人工审批' }}</td>
            <td>
              <span :class="['chip', o.status === 'PAID' ? 'ok' : o.status === 'REJECTED' ? 'bad' : '']">
                {{ orderStatusText(o) }}
              </span>
            </td>
            <td class="muted">{{ formatLocalMinute(o.createdAt) }}</td>
            <td>
              <button
                v-if="o.status === 'PENDING' && o.payChannel && payChannels.length"
                class="ghost small"
                @click="resumePay(o)"
              >
                继续支付
              </button>
            </td>
          </tr>
          <tr v-if="!orders.length"><td colspan="7" class="empty">还没有充值订单</td></tr>
        </tbody>
      </table>
      <!-- 分页：充值是持续行为，订单会越积越多，不能一次性铺满整页 -->
      <SimplePager
        :page="ordersPage"
        :page-count="ordersPageCount"
        :total="ordersTotal"
        @change="gotoOrdersPage"
      />
    </section>

    <!-- 邀请 -->
    <section v-else-if="tab === 'invite'" class="panel">
      <div class="panel-head">
        <h2>邀请用户</h2>
        <span class="hint">一级邀请，无入门费。{{ inviteRewardText }}</span>
      </div>
      <div class="invite" v-if="invite">
        <div class="code-box">
          <div class="lab">我的专属邀请码</div>
          <div class="code">{{ invite.code }}</div>
          <button class="solid" @click="copyInvite">复制邀请链接</button>
        </div>
        <div class="prog">
          <div class="prog-top">
            <span>已邀请 {{ invite.invited }} 人</span>
            <span>本月剩余自动发放 {{ invite.monthRemaining }} / {{ invite.monthCap }} 人</span>
          </div>
          <div class="bar"><i :style="{ width: pct + '%' }" /></div>
        </div>
        <div class="share">
          {{ invite.shareText }}<br />
          邀请链接：<span class="share-link">{{ inviteRegisterUrl }}</span>
        </div>
        <p v-if="copyMsg" class="bind-msg">{{ copyMsg }}</p>
        <p class="hint">邀请码请在注册时填写；已注册用户不能再被邀请。</p>

        <div class="invite-list">
          <h3 class="sub-title">邀请清单</h3>
          <table class="table">
            <thead>
              <tr><th>被邀请人</th><th>状态</th><th>邀请时间</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in inviteRecords" :key="row.inviteeId">
                <td>{{ row.displayName || row.inviteeId }}</td>
                <td><span class="chip">{{ inviteStatusText(row.status) }}</span></td>
                <td class="muted">{{ formatLocalMinute(row.createdAt) }}</td>
              </tr>
              <tr v-if="!inviteRecords.length">
                <td colspan="3" class="empty">还没有邀请记录，把邀请链接发给同学吧</td>
              </tr>
            </tbody>
          </table>
          <SimplePager
            :page="invitePage"
            :page-count="invitePageCount"
            :total="inviteTotal"
            @change="gotoInvitePage"
          />
        </div>
      </div>
    </section>

    <!-- 佣金 -->
    <section v-else-if="tab === 'commission'" class="panel">
      <div class="panel-head">
        <h2>佣金与提现</h2>
        <span class="hint">被邀请人首充佣金按充值金额的 {{ firstChargeCommissionRate }}% 计，续充按 {{ repeatCommissionRate }}%；T+{{ commissionUnfreezeDays }} 解冻后可提</span>
      </div>
      <div class="stats" v-if="commission">
        <div class="stat"><div class="k">可提现</div><div class="v able">¥{{ commission.able.toFixed(2) }}</div><div class="s">门槛 ¥{{ commission.withdrawMin }}</div></div>
        <div class="stat"><div class="k">待解冻</div><div class="v">¥{{ commission.frozen.toFixed(2) }}</div><div class="s">T+{{ commissionUnfreezeDays }} 后可提</div></div>
        <div class="stat"><div class="k">已提现</div><div class="v">¥{{ commission.paid.toFixed(2) }}</div><div class="s">本月已提 {{ commission.withdrawTimesThisMonth }} / {{ commission.withdrawMonthLimit }} 次</div></div>
      </div>
      <button class="solid" @click="doWithdraw">申请提现</button>
      <table class="table">
        <thead>
          <tr><th>类型</th><th class="num">金额</th><th>状态</th><th>解冻时间</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in commissionPageRows" :key="row.id">
            <td>{{ row.type === 'FIRST' ? '首充佣金' : '续充佣金' }}</td>
            <td class="num">¥{{ row.amount.toFixed(2) }}</td>
            <td><span class="chip">{{ statusText(row.status) }}</span></td>
            <td class="muted">{{ row.unfreezeAt ? formatTime(row.unfreezeAt) : '—' }}</td>
          </tr>
          <tr v-if="!commissionRecords.length">
            <td colspan="4" class="empty">还没有佣金记录，邀请用户并等他完成首充</td>
          </tr>
        </tbody>
      </table>
      <!-- 佣金接口是全量返回，本地切片分页即可；等后端加 page/size 再换服务端分页 -->
      <SimplePager
        :page="commissionPage"
        :page-count="commissionPageCount"
        :total="commissionRecords.length"
        @change="gotoCommissionPage"
      />
    </section>

    <!-- 规则 -->
    <section v-else class="panel">
      <div class="panel-head">
        <h2>规则公示</h2>
      </div>
      <div class="rules">
        <h3>积分</h3>
        <p>积分是站内唯一货币，只兑换站内服务。<b>1 元 = {{ pointsPerCny }} 积分</b>，全站唯一换算率。</p>
        <h3>获得</h3>
        <ul>
          <li>注册成功：+{{ rules.register_bonus ?? 100 }} 积分（一次性）</li>
          <li>{{ inviteRewardText }}</li>
          <li>充值：1 元 = {{ pointsPerCny }} 积分</li>
          <li>被邀请人首充：邀请人额外 +{{ rules.first_charge_bonus ?? 200 }} 积分与首充金额 {{ rules.first_charge_commission ?? 20 }}% 佣金</li>
        </ul>
        <h3>消耗</h3>
        <ul>
          <li>历年真题：{{ rules.price_paper ?? 50 }} 积分/道，<b>解锁后无限次重做</b></li>
          <li>新题演易：{{ rules.price_new ?? 800 }} 积分/道，扣点在「读懂」走完、开始「拆解」的那一刻</li>
          <li>「读懂」免费：题意拆解、数据与约束、演示一都不扣积分，且不产出可导出成果</li>
        </ul>
        <h3>限制</h3>
        <p>积分永不过期；不可提现、不可转让、不可交易；任何情况下余额不会被扣成负数。</p>
        <p class="warn">积分与现金是两套东西：积分只换站内服务，现金佣金走提现通道。</p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import SiteNav from '@/components/site/SiteNav.vue'
import SimplePager from '@/components/common/SimplePager.vue'
import { preserveStickyNavScroll } from '@/utils/tabScroll'
import {
  memberApi,
  type CommissionInfo,
  type InviteInfo,
  type InviteRecord,
  type LedgerItem,
  type PayChannelOption,
  type PayParams,
  type RechargeOrder,
} from '@/api/member'
import { useMemberStore } from '@/stores/member'
import { ensurePublicCaseTitles } from '@/stores/outsourcedCases'
import { caseIdsInRemarks, ledgerRemarkText } from '@/utils/caseTitle'
import { formatLocalMinute } from '@/utils/datetime'
import { createInviteRegisterUrl } from '@/utils/memberInvite'

type TabKey = 'ledger' | 'recharge' | 'invite' | 'commission' | 'rules'

const router = useRouter()
const route = useRoute()
const store = useMemberStore()

const tab = ref<TabKey>('ledger')
const tabsEl = ref<HTMLElement | null>(null)
const tabs: { key: TabKey; label: string }[] = [
  { key: 'ledger', label: '积分明细' },
  { key: 'recharge', label: '充值' },
  { key: 'invite', label: '邀请' },
  { key: 'commission', label: '佣金提现' },
  { key: 'rules', label: '规则' },
]

const error = computed(() => store.error)

const ledger = ref<LedgerItem[]>([])
const ledgerTotal = ref(0)
const ledgerPage = ref(0)
const LEDGER_PAGE_SIZE = 10
const ledgerPageCount = computed(() =>
  Math.max(1, Math.ceil(ledgerTotal.value / LEDGER_PAGE_SIZE)),
)

const amount = ref(100)
const canRecharge = computed(() => {
  if (!Number.isFinite(amount.value)) return false
  // 按「分」比较，避开 0.1+0.2 这类浮点误差把 0.30 判成小于 0.3
  return Math.round(amount.value * 100) >= Math.round(rechargeMin.value * 100)
})
const submitting = ref(false)
/** 提交后的提示：区分「已到账」「等待支付」「等待审批」三种口径 */
const rechargeMsg = ref('')
const orders = ref<RechargeOrder[]>([])
/** 订单分页：后端已支持 page/size，前端按页拉取，避免订单多了铺满整页 */
const ordersPage = ref(0)
const ordersTotal = ref(0)
const ORDERS_PAGE_SIZE = 10
const ordersPageCount = computed(() => Math.max(1, Math.ceil(ordersTotal.value / ORDERS_PAGE_SIZE)))

/* ---------------- 在线支付 ---------------- */

/** 后端按配置下发的可用渠道；为空说明在线支付未启用，走人工审批 */
const payChannels = ref<PayChannelOption[]>([])
const payChannel = ref('')
/** 支付中面板：拿到支付参数后展示收银台/二维码，并开始轮询 */
const paying = ref(false)
const payParams = ref<PayParams | null>(null)
/** 微信 Native 支付链接的本地二维码 DataURL（不把链接发给外部二维码服务） */
const qrImage = ref('')
const polling = ref(false)
/** 轮询定时器与已轮询次数（约 5 分钟后放弃，避免用户离开页面还在后台打接口） */
let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollTicks = 0
let pollInFlight = false
/* 5 秒基线 + ±1 秒抖动：500 人同时支付时避免轮询在同一毫秒汇聚成峰值 */
const POLL_INTERVAL_MS = 5000
const POLL_JITTER_MS = 1000
const POLL_MAX_TICKS = 60

/**
 * 预估到账积分：与后端 BigDecimal.setScale(0, HALF_UP) 同口径。
 * 积分账户是整数，0.01 元按 1 元=10 积分算得 0.1，取整后为 0。
 */
const estimatedPoints = computed(() => Math.round(amount.value * pointsPerCny.value))

const submitLabel = computed(() => {
  if (submitting.value) return '处理中…'
  if (amount.value <= 0) return '请先填写充值金额'
  const points = estimatedPoints.value
  return payChannels.value.length
    ? `去支付 ¥${amount.value}（${points} 积分）`
    : `提交充值申请 ¥${amount.value}（${points} 积分）`
})

/** 渠道名称：后端下发的标签优先，列表未加载时退回渠道码 */
function channelLabel(code: string | null | undefined): string {
  if (!code) return '—'
  return payChannels.value.find((c) => c.code === code)?.label ?? code
}

/**
 * 订单状态文案。
 * PENDING 有两种含义：渠道支付单是「待支付」，人工审批单是「待审批」，
 * 靠 payChannel 是否有值区分——不区分会让用户以为付过钱还在等审核。
 */
function orderStatusText(order: RechargeOrder): string {
  if (order.status === 'PENDING') return order.payChannel ? '待支付' : '待审批'
  if (order.status === 'PAID') return '已到账'
  if (order.status === 'REJECTED') return '已驳回'
  if (order.status === 'REFUNDED') return '已退款'
  return order.status
}

/** 邀请关系状态：ACTIVE 正常 / PENDING 超月上限待复核 / BLOCKED 已冻结 */
function inviteStatusText(status: string): string {
  if (status === 'ACTIVE') return '已邀请'
  if (status === 'PENDING') return '待复核'
  if (status === 'BLOCKED') return '已冻结'
  return status
}

const invite = ref<InviteInfo | null>(null)
const inviteRegisterUrl = computed(() => {
  if (!invite.value) return ''
  return createInviteRegisterUrl(router, invite.value.code)
})
const copyMsg = ref('')

/* 邀请清单：后端服务端分页，避免邀请多了铺满整页 */
const INVITE_PAGE_SIZE = 10
const inviteRecords = ref<InviteRecord[]>([])
const invitePage = ref(0)
const inviteTotal = ref(0)
const invitePageCount = computed(() => Math.max(1, Math.ceil(inviteTotal.value / INVITE_PAGE_SIZE)))

const commission = ref<CommissionInfo | null>(null)
/* 佣金记录本地分页：接口全量返回、单用户条数有限，不值得为它加后端分页参数 */
const COMMISSION_PAGE_SIZE = 10
const commissionPage = ref(0)
const commissionRecords = computed(() => commission.value?.records ?? [])
const commissionPageCount = computed(() =>
  Math.max(1, Math.ceil(commissionRecords.value.length / COMMISSION_PAGE_SIZE)),
)
const commissionPageRows = computed(() =>
  commissionRecords.value.slice(
    commissionPage.value * COMMISSION_PAGE_SIZE,
    (commissionPage.value + 1) * COMMISSION_PAGE_SIZE,
  ),
)

function gotoCommissionPage(next: number): void {
  if (next < 0 || next >= commissionPageCount.value) return
  commissionPage.value = next
}
const rules = ref<Record<string, number>>({})
const inviteRewardText = computed(() => {
  const { invite_bonus_inviter: inviter, invite_bonus_invitee: invitee } = rules.value
  if (inviter == null || invitee == null) return '邀请积分以当前奖励规则为准'
  return inviter === invitee ? `完成邀请注册，双方各得 ${inviter} 积分`
    : `完成邀请注册，邀请人得 ${inviter} 积分，新用户得 ${invitee} 积分`
})

/*
 * 金额与比例全部来自后端规则快照（GET /member/rules），前端不再写死 10 / 1 / 6 / 7 这类数字：
 * - points_per_cny：充值换算率；
 * - recharge_min：可配的整元门槛，值 <=1 时与后端一致按 0.01 元执行；
 * - first_charge_commission / repeat_commission_rate：佣金比例（百分比整数）；
 * - commission_unfreeze_days：佣金解冻天数（T+N）。
 * 这里的缺省值只是接口还没回来时的占位，与后端默认值保持一致。
 */
const pointsPerCny = computed(() => rules.value.points_per_cny ?? 10)
const firstChargeCommissionRate = computed(() => rules.value.first_charge_commission ?? 20)
const repeatCommissionRate = computed(() => rules.value.repeat_commission_rate ?? 6)
const commissionUnfreezeDays = computed(() => rules.value.commission_unfreeze_days ?? 7)
const rechargeMin = computed(() => {
  const configured = rules.value.recharge_min ?? 1
  return configured > 1 ? configured : 0.01
})
/** 快捷充值档位：低于门槛的档位直接不显示，免得点一个必然被拒的按钮 */
const quickAmounts = computed(() => {
  const list = [0.01, 10, 50, 100, 300, 800].filter((v) => v >= rechargeMin.value)
  return list.length ? list : [rechargeMin.value]
})

const pct = computed(() => {
  if (!invite.value || !invite.value.monthCap) return 0
  return Math.min(100, Math.round((invite.value.monthInvited / invite.value.monthCap) * 100))
})

function formatTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 明细分列：个人积分保留 0，团队积分没扣时显示破折号，负数按原样展示。 */
function signed(value: number, blankWhenZero = false): string {
  if (value === 0 && blankWhenZero) return '—'
  return value > 0 ? `+${value}` : String(value)
}

function statusText(status: string): string {
  if (status === 'FROZEN') return '待解冻'
  if (status === 'AVAILABLE') return '可提现'
  if (status === 'WITHDRAWN') return '已提现'
  if (status === 'PENDING') return '处理中'
  return status
}

/** 积分明细改为整页翻页：流水会持续累积，「加载更多」翻几页后顶部就找不到了 */
async function loadLedger(page = ledgerPage.value): Promise<void> {
  try {
    const result = await memberApi.ledger(page, LEDGER_PAGE_SIZE)
    ledger.value = result.items
    void ensurePublicCaseTitles(caseIdsInRemarks(result.items.map(item => item.remark))).catch(() => undefined)
    ledgerPage.value = page
    ledgerTotal.value = result.total
  } catch (e) {
    store.error = e instanceof Error ? e.message : '流水加载失败'
  }
}

function gotoLedgerPage(next: number): void {
  if (next < 0 || next >= ledgerPageCount.value) return
  void loadLedger(next)
}

async function loadInvite(): Promise<void> {
  invite.value = await memberApi.invite()
}

async function loadInviteList(page = 0): Promise<void> {
  const result = await memberApi.inviteList(page, INVITE_PAGE_SIZE)
  inviteRecords.value = result.items
  inviteTotal.value = result.total
  invitePage.value = page
}

function gotoInvitePage(next: number): void {
  if (next < 0 || next >= invitePageCount.value) return
  void loadInviteList(next)
}

async function loadCommission(): Promise<void> {
  commission.value = await memberApi.commission()
}

async function loadRules(): Promise<void> {
  rules.value = await memberApi.rules()
}

async function switchTab(next: TabKey): Promise<void> {
  tab.value = next
  await nextTick()
  preserveStickyNavScroll(tabsEl.value)
  /* 进入列表 tab 一律回第 1 页：积分明细/充值订单是持续产生新数据的，停留旧页会误以为没到账 */
  if (next === 'ledger') await loadLedger(0)
  if (next === 'recharge') await Promise.all([loadOrders(0), loadChannels()])
  if (next === 'invite') {
    await loadInvite()
    await loadInviteList(0)
  }
  if (next === 'commission') await loadCommission()
  if (next === 'rules') await loadRules()
}

/**
 * 提交充值：先建单，再决定走哪条路。
 * 有可用渠道 → 发起支付拿收银台参数；没有渠道 → 退回人工审批申请。
 * 两条路径都不在前端加积分：钱到账由后端校验渠道回调后写入。
 */
async function doRecharge(): Promise<void> {
  if (!canRecharge.value || submitting.value) return
  submitting.value = true
  rechargeMsg.value = ''
  try {
    const order = await memberApi.createOrder(amount.value)
    if (payChannels.value.length && payChannel.value) {
      await startPay(order.id, payChannel.value)
    } else {
      rechargeMsg.value = `已提交 ¥${amount.value}（${estimatedPoints.value} 积分）的充值申请，等待平台管理员审批`
      await loadOrders(0)
    }
  } catch (e) {
    store.error = e instanceof Error ? e.message : '提交充值订单失败'
  } finally {
    submitting.value = false
  }
}

/** 把微信 code_url 画成本地二维码；qrcode.min.js 由 index.html 引入，支付链接不出浏览器。 */
function renderPayQr(code: string | null): void {
  if (!code) {
    qrImage.value = ''
    return
  }
  try {
    const factory = (window as any).qrcode
    if (typeof factory !== 'function') {
      qrImage.value = ''
      return
    }
    const qr = factory(0, 'M')
    qr.addData(code)
    qr.make()
    qrImage.value = qr.createDataURL(5, 2)
  } catch {
    // 渲染失败时清空图片，模板会给出「刷新重试」提示，不再有复制链接兜底
    qrImage.value = ''
  }
}

/** 发起支付：拿到参数后展示收银台，并开始轮询到账 */
async function startPay(orderId: string, channel: string): Promise<void> {
  const params = await memberApi.prepay(orderId, channel)
  payParams.value = params
  renderPayQr(params.qrCode)
  paying.value = true
  rechargeMsg.value = ''
  // 支付宝给的是可直接打开的收银台链接；微信给的是二维码内容，留在页面上
  if (params.payUrl) window.open(params.payUrl, '_blank', 'noopener')
  startPolling(orderId)
}

function scheduleNextPoll(orderId: string): void {
  if (!polling.value) return
  const jitter = Math.floor(Math.random() * (POLL_JITTER_MS * 2)) - POLL_JITTER_MS
  pollTimer = setTimeout(() => {
    void pollOnce(orderId)
  }, Math.max(1000, POLL_INTERVAL_MS + jitter))
}

function startPolling(orderId: string): void {
  stopPolling()
  pollTicks = 0
  polling.value = true
  void pollOnce(orderId)
}

/** 轮询一次：到账即刷新余额，非 PENDING 即收摊 */
async function pollOnce(orderId: string): Promise<void> {
  if (!polling.value || pollInFlight) return
  pollInFlight = true
  try {
    pollTicks += 1
    if (pollTicks > POLL_MAX_TICKS) {
      stopPolling()
      return
    }
    const status = await memberApi.payStatus(orderId)
    if (status.status === 'PAID') {
      stopPolling()
      paying.value = false
      payParams.value = null
      qrImage.value = ''
      rechargeMsg.value = `支付成功，积分已到账（当前余额 ${status.balance}）`
      /* 到账必产生流水，积分明细同步回第 1 页，与充值订单的刷新行为保持一致 */
      await Promise.all([store.refresh(), loadOrders(0), loadLedger(0)])
      return
    }
    if (status.status !== 'PENDING') {
      stopPolling()
      paying.value = false
      payParams.value = null
      qrImage.value = ''
      rechargeMsg.value = '订单已关闭或已处理，请查看充值订单列表'
      await loadOrders(0)
    }
  } catch {
    /* 轮询失败按下一轮再试：网络抖动不该打断用户支付 */
  } finally {
    pollInFlight = false
    scheduleNextPoll(orderId)
  }
}

function stopPolling(): void {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
  polling.value = false
}

/** 取消支付：只停止本地轮询，订单仍是待支付，可稍后「继续支付」 */
function cancelPay(): void {
  stopPolling()
  paying.value = false
  payParams.value = null
  qrImage.value = ''
  void loadOrders(0)
}

/** 列表里继续支付：渠道沿用下单时选的那个 */
async function resumePay(order: RechargeOrder): Promise<void> {
  if (!order.payChannel) return
  submitting.value = true
  try {
    await startPay(order.id, order.payChannel)
  } catch (e) {
    store.error = e instanceof Error ? e.message : '继续支付失败'
  } finally {
    submitting.value = false
  }
}

/** 可用渠道：拉不到按「未开通在线支付」处理，不让充值入口消失 */
async function loadChannels(): Promise<void> {
  try {
    const list = await memberApi.rechargeChannels()
    payChannels.value = list
    if (list.length && !payChannel.value) {
      payChannel.value = list[0].code
    }
  } catch (e) {
    // 静默降级为人工审批是产品口径，但控制台要留痕：渠道为空时最可能的原因是后端未开通/未重启
    console.warn('[member] 支付渠道拉取失败，退回人工审批流程', e)
    payChannels.value = []
  }
}

/**
 * 拉取充值订单：默认刷新当前页；建单/到账后传 0，让最新订单立刻可见。
 *
 * @param page 目标页码，从 0 开始，缺省保持当前页
 */
async function loadOrders(page = ordersPage.value): Promise<void> {
  try {
    const result = await memberApi.orders(page, ORDERS_PAGE_SIZE)
    orders.value = result.items
    ordersPage.value = page
    ordersTotal.value = result.total
  } catch {
    /* 列表拉不到不影响提交结果，静默即可 */
  }
}

/** 翻页：越界直接忽略，不用弹提示 */
function gotoOrdersPage(next: number): void {
  if (next < 0 || next >= ordersPageCount.value) return
  void loadOrders(next)
}

function copyInvite(): void {
  if (!invite.value) return
  // 只复制纯邀请链接（已带 invite 参数）；邀请码和说明文案仅作页面展示
  navigator.clipboard
    ?.writeText(inviteRegisterUrl.value)
    .then(() => {
      copyMsg.value = '邀请链接已复制，发给用户即可'
    })
    .catch(() => {
      copyMsg.value = '复制失败，请手动选择上方链接'
    })
}

async function doWithdraw(): Promise<void> {
  try {
    await memberApi.withdraw()
    /* 提现会产生新佣金记录，回第 1 页让用户立刻看到，与其他列表的刷新口径一致 */
    commissionPage.value = 0
    await loadCommission()
    await store.refresh()
  } catch (e) {
    store.error = e instanceof Error ? e.message : '提现失败'
  }
}

function goHome(): void {
  void router.push({ name: 'home' })
}

watch(
  () => store.overview?.balance,
  () => {
    /* 余额变化后佣金/邀请页无需立刻刷新，切 tab 时会重新拉 */
  },
)

onMounted(async () => {
  await store.refresh()
  const initialTab = tabs.find(item => item.key === route.query.tab)?.key ?? 'ledger'
  await Promise.all([switchTab(initialTab), loadRules(), loadChannels()])
})

/* 离开页面必须停掉轮询：否则用户走了还在按 3 秒一次打支付状态接口 */
onUnmounted(stopPolling)
</script>

<style scoped>
.member-page {
  min-height: 100vh;
  padding: 96px 40px 64px;
  /* 与 SiteNav 的 1680px 容器同宽，和团队额度/后台/案例管理保持一致 */
  max-width: 1680px;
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
  margin: 6px 0 6px;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.4px;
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
  line-height: 1.7;
}
.sub b {
  color: #0b6e68;
}
.page-head .ghost {
  margin-left: auto;
}
.wallet {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 26px 30px;
  border-radius: var(--radius-xl, 20px);
  background: linear-gradient(120deg, #12a594 0%, #1e9fc4 100%);
  color: #fff;
  box-shadow: 0 14px 36px -10px rgba(11, 110, 104, 0.28);
}
.wallet-main .lab {
  font-size: 13px;
  opacity: 0.9;
}
.wallet-main .num {
  font-size: 44px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
  letter-spacing: -1px;
}
.wallet-main .num small {
  font-size: 15px;
  font-weight: 600;
  margin-left: 6px;
  opacity: 0.85;
}
.wallet-main .tip {
  font-size: 12.5px;
  opacity: 0.9;
}
.wallet-acts {
  margin-left: auto;
  display: flex;
  gap: 10px;
}
.tabs {
  position: sticky;
  top: 66px;
  z-index: 30;
  display: flex;
  gap: 6px;
  margin: 22px 0 18px;
  padding-top: 4px;
  background: var(--c-bg, #f3fafa);
  border-bottom: 1px solid #dcede0;
  overflow-x: auto;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar {
  display: none;
}
.tab {
  padding: 10px 16px;
  border: none;
  border-radius: 10px 10px 0 0;
  background: none;
  font-size: 14px;
  font-weight: 700;
  color: #4a6572;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  white-space: nowrap;
  transition: color .16s ease, background-color .16s ease;
}
.tab:hover {
  color: #0b6e68;
  background: rgba(255, 255, 255, 0.6);
}
.tab.on {
  color: #0b6e68;
  border-bottom-color: #12a594;
}
.panel {
  background: #fff;
  border: 1px solid var(--c-line);
  border-radius: var(--radius-lg, 18px);
  padding: 22px 24px;
  box-shadow: var(--shadow-card);
}
.panel-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 14px;
}
.panel-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
}
.hint {
  font-size: 12.5px;
  color: #7c99a1;
  line-height: 1.7;
}
.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.table th {
  text-align: left;
  font-weight: 700;
  color: #5c7a82;
  font-size: 12px;
  padding: 10px 12px;
  background: #f6fbfa;
  border-bottom: 1px solid #e3f1ef;
}
.table td {
  padding: 12px;
  border-bottom: 1px solid #f0f8f7;
}
.table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.plus {
  color: #1f8a5f;
  font-weight: 700;
}
.minus {
  color: #d95c45;
  font-weight: 700;
}
.zero {
  color: #a9bec2;
}
.muted {
  color: #7c99a1;
}
.empty {
  text-align: center;
  color: #a9bec2;
  padding: 26px 0;
}
.chip {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid #cbece6;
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
/* 团队额度消耗标记：说明这笔扣的是团队额度、不是个人积分 */
.tag-team {
  margin-left: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #effaf8;
  color: #0b6e68;
  font-size: 10.5px;
  font-style: normal;
  font-weight: 700;
  vertical-align: 1px;
}
.mono {
  font-family: ui-monospace, Menlo, Consolas, monospace;
}
.small {
  font-size: 11.5px;
}
.more {
  margin-top: 12px;
  text-align: center;
}
.recharge {
  display: grid;
  /* 页面变宽后表单卡不再跟着拉长：左侧定宽 520，剩余给说明卡 */
  grid-template-columns: minmax(0, 520px) minmax(0, 1fr);
  gap: 16px;
}
.rcard {
  border: 1px solid var(--c-line);
  border-radius: 16px;
  padding: 22px;
  background: #fff;
}
.rcard.side {
  background: linear-gradient(180deg, #fafdfd 0%, #f4fbfa 100%);
}
.rcard.side h3 {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 800;
}
.rcard.side dl {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.9;
}
.rcard.side dt {
  color: #7c99a1;
  font-weight: 700;
}
.rcard.side dd {
  margin: 0 0 8px;
  color: #4a6572;
}
.rate {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 999px;
  background: #effaf8;
  color: #0b6e68;
  font-size: 12px;
  font-weight: 700;
}
.rmoney {
  margin-top: 14px;
  font-size: 34px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.5px;
}
.req {
  color: #12a594;
  font-weight: 700;
  margin-bottom: 14px;
}
.fl {
  display: block;
  font-size: 12.5px;
  font-weight: 700;
  color: #4a6572;
  margin-bottom: 6px;
}
.input {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 14px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  font-size: 14px;
  font-family: inherit;
  outline: none;
}
.input:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgb(18 165 148 / 12%);
}
.quick {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 12px 0 16px;
}
.solid {
  padding: 10px 20px;
  border: none;
  border-radius: 999px;
  background: linear-gradient(120deg, #12a594, #1e9fc4);
  color: #fff;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
  box-shadow: 0 4px 14px -2px rgb(18 165 148 / 32%);
  transition: transform .16s ease, box-shadow .16s ease;
}
.solid:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px -2px rgb(18 165 148 / 40%);
}
.solid:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.solid.wide {
  width: 100%;
}
.ghost {
  padding: 8px 16px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: #fff;
  color: #0b6e68;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
  transition: background-color .16s ease, border-color .16s ease, transform .16s ease;
}
.ghost-light {
  padding: 9px 18px;
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(6px);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  font-family: inherit;
  transition: background-color .16s ease, transform .16s ease;
}
.ghost-light:hover {
  background: rgba(255, 255, 255, 0.26);
  transform: translateY(-1px);
}
.dev-note {
  margin: 12px 0 0;
  font-size: 12px;
  color: #a9bec2;
  line-height: 1.7;
}
/* 支付方式选中态：与 quick 档位按钮共用骨架，只换配色 */
.ghost.on {
  border-color: #12a594;
  background: #effaf8;
  color: #0b6e68;
}
.ghost.small {
  padding: 4px 10px;
  font-size: 12px;
}
.pay-wait {
  max-width: 520px;
}
.pay-open {
  display: block;
  margin: 12px 0;
  text-align: center;
  text-decoration: none;
  line-height: 1.6;
}
.pay-code {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
  margin: 12px 0;
  padding: 14px;
  border: 1px dashed #b8e8e2;
  border-radius: 14px;
  background: #f7fbfb;
}
.pay-qr {
  width: 200px;
  height: 200px;
  image-rendering: pixelated;
}
.invite .code-box {
  border: 1px dashed #b8e8e2;
  border-radius: 16px;
  padding: 20px;
  background: #effaf8;
  text-align: center;
}
.invite .lab {
  font-size: 12.5px;
  color: #4a6572;
  font-weight: 700;
}
.invite .code {
  font-size: 26px;
  font-weight: 800;
  font-family: var(--font-mono);
  letter-spacing: 3px;
  color: #0b6e68;
  margin: 8px 0 12px;
}
.share-link {
  color: #0b6e68;
  word-break: break-all;
  user-select: all;
}
.invite-list {
  margin-top: 24px;
}
.invite-list .sub-title {
  font-size: 14px;
  font-weight: 700;
  margin: 0 0 10px;
}
.prog {
  margin-top: 16px;
}
.prog-top {
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  color: #7c99a1;
  margin-bottom: 6px;
}
.bar {
  height: 8px;
  border-radius: 999px;
  background: #eaf5f5;
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: linear-gradient(120deg, #12a594, #1e9fc4);
}
.share {
  margin-top: 16px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #f7fbfb;
  font-size: 12.5px;
  color: #4a6572;
  line-height: 1.8;
}
.bind {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px dashed #dcede0;
}
.bind h3 {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 800;
}
.bind-row {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.bind-msg {
  margin: 10px 0 0;
  font-size: 12.5px;
  color: #0b6e68;
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}
.stat {
  border: 1px solid var(--c-line);
  border-radius: 14px;
  padding: 16px 18px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fcfb 100%);
}
.stat .k {
  font-size: 12.5px;
  color: #7c99a1;
}
.stat .v {
  font-size: 24px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  margin: 4px 0;
}
.stat .v.able {
  color: #12a594;
}
.stat .s {
  font-size: 12px;
  color: #a9bec2;
}
.rules h3 {
  font-size: 15px;
  font-weight: 800;
  margin: 18px 0 6px;
}
.rules h3:first-child {
  margin-top: 0;
}
.rules p,
.rules li {
  font-size: 13px;
  color: #4a6572;
  line-height: 1.9;
}
.rules ul {
  margin: 0;
  padding-left: 20px;
}
.rules .warn {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #fff8e6;
  border: 1px solid #f0c36d;
  color: #8a6116;
  font-size: 12.5px;
}
.notice {
  padding: 11px 16px;
  border-radius: 12px;
  font-size: 13px;
  margin-bottom: 14px;
}
.notice.error {
  background: #fdf1ee;
  border: 1px solid #f0c0b5;
  color: #a8402b;
}
.notice.ok {
  background: #eaf7ee;
  border: 1px solid #bfe6cd;
  color: #1f8a5f;
}
@media (max-width: 900px) {
  .member-page {
    padding: 88px 18px 48px;
  }
  .recharge,
  .stats {
    grid-template-columns: 1fr;
  }
  .wallet {
    flex-direction: column;
    align-items: flex-start;
  }
  .wallet-acts {
    margin-left: 0;
  }
}
@media (max-width: 820px) {
  .tabs {
    top: 60px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .solid, .ghost, .ghost-light, .tab { transition: none; }
  .solid:hover:not(:disabled), .ghost-light:hover { transform: none; }
}
</style>
