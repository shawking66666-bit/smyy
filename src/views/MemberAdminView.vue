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

    <nav v-if="tabs.length" ref="tabsEl" class="tabs">
      <button
        v-for="item in tabs"
        :key="item.key"
        :class="['tab', { on: tab === item.key }]"
        @click="switchTab(item.key)"
      >
        {{ item.label }}
      </button>
    </nav>
    <div v-else class="notice warn">
      当前账号没有任何会员后台查看权限（member:ledger:view / member:rule:view / member:invite:view /
      member:commission:view / member:recharge:view / member:team:view），请联系管理员授权。
    </div>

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
          <button v-if="canOrAdmin(PERM.MEMBER_LEDGER_GRANT)" class="solid" @click="doGrant">提交</button>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>最近流水</h2>
          <span class="hint">支持按用户 ID 前缀与流水类型过滤，可组合使用</span>
        </div>
        <!-- 查询条件：点「查询」才生效，输入即查会让手慢的用户看到中间态结果 -->
        <div class="ledger-filter">
          <input
            v-model="ledgerQuery.userId"
            class="input"
            placeholder="用户 ID 前缀（可留空）"
            @keyup.enter="searchLedger"
          />
          <select v-model="ledgerQuery.type" class="input">
            <option value="">全部类型</option>
            <option v-for="t in memberAdminApi.ledgerTypes" :key="t" :value="t">{{ t }}</option>
          </select>
          <button class="solid" @click="searchLedger">查询</button>
          <button class="ghost" @click="resetLedgerFilter">重置</button>
        </div>
        <table class="table">
          <thead>
            <tr><th>时间</th><th>姓名</th><th>用户 ID</th><th>类型</th><th class="num">个人积分</th><th class="num">团队积分</th><th class="num">个人余额</th><th>操作人</th><th>备注</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in ledger" :key="row.id">
              <td class="muted">{{ short(row.createdAt) }}</td>
              <td class="who">{{ row.userName || '—' }}</td>
              <td class="mono small">{{ row.userId }}</td>
              <td><span class="chip">{{ row.type }}</span></td>
              <td class="num" :class="row.delta > 0 ? 'plus' : row.delta < 0 ? 'minus' : 'muted'">{{ signed(row.delta) }}</td>
              <td class="num" :class="(row.teamDelta ?? 0) > 0 ? 'plus' : (row.teamDelta ?? 0) < 0 ? 'minus' : 'muted'">{{ signed(row.teamDelta ?? 0, true) }}</td>
              <td class="num">{{ row.balanceAfter }}</td>
              <td class="muted">{{ row.operator || '系统' }}</td>
              <td class="muted">{{ ledgerRemarkText(row.remark) || '—' }}</td>
            </tr>
            <tr v-if="!ledger.length"><td colspan="9" class="empty">暂无符合条件的流水</td></tr>
          </tbody>
        </table>
        <FullPager
          :page="ledgerPage"
          :page-size="ledgerSize"
          :total="ledgerTotal"
          @change="gotoLedgerPage"
          @size-change="onLedgerSizeChange"
        />
      </div>
    </section>

    <!-- 规则配置 -->
    <section v-else-if="tab === 'rules'">
      <div class="panel">
        <div class="panel-head">
          <h2>积分配置</h2>
          <span class="hint">
            改价只影响之后的行为，已解锁真题 / 已解锁资料打包下载 / 已扣费新题不追溯；充值换算率调整也只影响之后的新订单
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
              <td>
            <button v-if="canOrAdmin(PERM.MEMBER_RULE_UPDATE)" class="ghost mini-btn" @click="saveRule(rule)">保存</button>
            <span v-else class="hint">只读</span>
          </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 配置修改历史：只列真正发生变化的项，便于倒查谁在何时改了什么 -->
      <div class="panel">
        <div class="panel-head">
          <h2>修改历史</h2>
          <span class="hint">仅记录实际发生变化的配置项</span>
        </div>
        <table class="table">
          <thead>
            <tr><th>配置项</th><th class="num">改前</th><th class="num">改后</th><th>操作人</th><th>原因</th><th>时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="log in ruleLogs" :key="`${log.key}-${log.createdAt}-${log.after}`">
              <td>
                <div class="who">{{ log.label }}</div>
                <div class="mono small">{{ log.key }}</div>
              </td>
              <td class="num muted">{{ log.before ?? '—' }}</td>
              <td class="num">{{ log.after ?? '—' }}</td>
              <td class="who">{{ log.operatorName || log.operator || '—' }}</td>
              <td class="muted">{{ log.reason || '—' }}</td>
              <td class="muted">{{ formatLocalMinute(log.createdAt) }}</td>
            </tr>
            <tr v-if="!ruleLogs.length">
              <td colspan="6" class="empty">还没有配置修改记录</td>
            </tr>
          </tbody>
        </table>
        <FullPager
          :page="ruleLogPage"
          :page-size="ruleLogSize"
          :total="ruleLogTotal"
          @change="gotoRuleLogPage"
          @size-change="onRuleLogSizeChange"
        />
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
              <td class="who">{{ row.inviterName || row.inviterId }}</td>
              <td class="who">{{ row.inviteeName || row.inviteeId }}</td>
              <td class="mono">{{ row.code }}</td>
              <td><span :class="['chip', row.status === 'BLOCKED' ? 'bad' : row.status === 'PENDING' ? 'warn' : 'ok']">{{ inviteStatus(row.status) }}</span></td>
            </tr>
            <tr v-if="!invites.length"><td colspan="5" class="empty">暂无邀请记录</td></tr>
          </tbody>
        </table>
        <FullPager
          :page="invitesPage"
          :page-size="invitesSize"
          :total="invitesTotal"
          @change="gotoInvitesPage"
          @size-change="onInvitesSizeChange"
        />
      </div>
    </section>

    <!-- 佣金 -->
    <section v-else-if="tab === 'commission'">
      <div class="panel">
        <div class="panel-head">
          <h2>佣金结算</h2>
          <span class="hint">共 {{ summary?.commissionCount ?? 0 }} 条；T+{{ commissionUnfreezeDays }} 解冻后进入可提现</span>
        </div>
        <table class="table">
          <thead><tr><th>邀请人</th><th>被邀请人</th><th>类型</th><th class="num">金额</th><th>状态</th><th>解冻时间</th></tr></thead>
          <tbody>
            <tr v-for="row in commissions" :key="row.id">
              <td class="who">{{ row.inviterName || row.inviterId }}</td>
              <td class="who">{{ row.inviteeName || row.inviteeId }}</td>
              <td>{{ row.type === 'FIRST' ? '首充' : `续充 ${repeatCommissionRate}%` }}</td>
              <td class="num">¥{{ row.amount }}</td>
              <td><span class="chip">{{ row.status }}</span></td>
              <td class="muted">{{ short(row.unfreezeAt) }}</td>
            </tr>
            <tr v-if="!commissions.length"><td colspan="6" class="empty">暂无佣金记录</td></tr>
          </tbody>
        </table>
        <FullPager
          :page="commissionsPage"
          :page-size="commissionsSize"
          :total="commissionsTotal"
          @change="gotoCommissionsPage"
          @size-change="onCommissionsSizeChange"
        />
      </div>
    </section>

    <!-- 充值审批 -->
    <section v-else-if="tab === 'recharge'">
      <div class="panel">
        <div class="panel-head">
          <h2>充值记录</h2>
          <span class="hint">默认展示全部订单便于对账；待审批可手动通过/驳回，已到账可发起平台内退款</span>
          <select v-model="rechargeStatus" class="input status-filter" @change="loadRechargeOrders(0)">
            <option value="">全部</option>
            <option value="PENDING">待审批</option>
            <option value="PAID">已通过</option>
            <option value="REJECTED">已驳回</option>
            <option value="REFUNDED">已退款</option>
          </select>
          <button class="ghost mini-btn" :disabled="exporting" @click="exportRecharge">
            {{ exporting ? '导出中…' : '导出 CSV' }}
          </button>
        </div>
        <table class="table rch-table">
          <thead>
            <tr><th>姓名</th><th>用户 ID</th><th class="num">金额（元）</th><th class="num">积分</th><th>方式</th><th>状态</th><th>提交时间</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="o in rechargeOrders" :key="o.id">
              <td class="who">{{ o.userName || '—' }}</td>
              <td class="mono small">{{ o.userId }}</td>
              <td class="num">¥{{ o.amountCny }}</td>
              <td class="num">{{ o.points }}</td>
              <td class="small" :title="o.transactionId || ''">{{ o.payChannel ? channelText(o.payChannel) : '人工审批' }}</td>
              <td>
                <span :class="['chip', o.status === 'PAID' ? 'ok' : o.status === 'REJECTED' ? 'bad' : o.status === 'REFUNDED' ? 'refunded' : 'warn']">
                  {{ orderStatus(o.status) }}
                </span>
              </td>
              <td class="muted">{{ short(o.createdAt) }}</td>
              <td>
                <template v-if="o.status === 'PENDING'">
                  <button v-if="canOrAdmin(PERM.MEMBER_RECHARGE_REVIEW)" class="ghost mini-btn approve-btn" @click="reviewRecharge(o.id, true)">通过</button>
                  <button v-if="canOrAdmin(PERM.MEMBER_RECHARGE_REVIEW)" class="ghost mini-btn reject-btn" @click="reviewRecharge(o.id, false)">驳回</button>
                </template>
                <button
                  v-else-if="o.status === 'PAID' && canOrAdmin(PERM.MEMBER_RECHARGE_REVIEW)"
                  class="ghost mini-btn refund-btn"
                  @click="openRefundDialog(o)"
                >
                  退款
                </button>
                <span v-else class="muted">已处理</span>
              </td>
            </tr>
            <tr v-if="!rechargeOrders.length">
              <td colspan="8" class="empty">{{ rechargeStatus === 'PENDING' ? '没有待处理的充值申请' : '该状态下没有充值申请' }}</td>
            </tr>
          </tbody>
        </table>
        <FullPager
          :page="rechargeOrdersPage"
          :page-size="rechargeOrdersSize"
          :total="rechargeOrdersTotal"
          @change="gotoRechargeOrdersPage"
          @size-change="onRechargeOrdersSizeChange"
        />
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
          <thead>
            <tr><th>申请团队</th><th>申请额度</th><th>用途</th><th>联系人</th><th>期望到账</th><th>状态</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in pagedApplicationRows" :key="row.app.id">
              <td>
                <template v-if="row.team">
                  <div class="team-cell">
                    <span class="who">{{ row.team.name }}</span>
                    <span class="mono small">邀请码 {{ row.team.inviteCode }}</span>
                  </div>
                </template>
                <span v-else class="muted">{{ row.app.teamId ? `未知团队 ${row.app.teamId.slice(0, 8)}` : '—' }}</span>
              </td>
              <td class="num">{{ row.app.quota }}</td>
              <td>{{ row.app.purpose }}</td>
              <td class="muted">{{ row.app.contact || '—' }}</td>
              <td class="muted">{{ row.app.expectDate || '—' }}</td>
              <td><span :class="['chip', row.app.status === 'APPROVED' ? 'ok' : row.app.status === 'REJECTED' ? 'bad' : 'warn']">{{ appStatus(row.app.status) }}</span></td>
              <td>
                <template v-if="row.app.status === 'PENDING'">
                  <button v-if="canOrAdmin(PERM.MEMBER_TEAM_REVIEW)" class="ghost mini-btn approve-btn" @click="review(row.app.id, true)">通过</button>
                  <button v-if="canOrAdmin(PERM.MEMBER_TEAM_REVIEW)" class="ghost mini-btn reject-btn" @click="review(row.app.id, false)">驳回</button>
                </template>
                <span v-else class="muted">已处理</span>
              </td>
            </tr>
            <tr v-if="!applicationRows.length"><td colspan="7" class="empty">暂无额度申请</td></tr>
          </tbody>
        </table>
        <FullPager
          :page="appPage"
          :page-size="appSize"
          :total="applicationRows.length"
          @change="gotoAppPage"
          @size-change="onAppSizeChange"
        />
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>团队</h2>
          <span class="hint">创建团队时需指定团队管理员（该账号会成为 team_admin 并占一个成员名额）</span>
        </div>
        <div class="grant">
          <input v-model="teamForm.name" class="input" placeholder="团队名称" />
          <input v-model="teamForm.adminUser" class="input" placeholder="团队管理员用户名" />
          <input v-model="teamForm.term" class="input" placeholder="期次，如 2026 秋季" />
          <input v-model.number="teamForm.quotaTotal" type="number" class="input" placeholder="初始额度" />
          <button v-if="canOrAdmin(PERM.MEMBER_TEAM_CREATE)" class="solid" :disabled="creatingTeam" @click="createTeam">{{ creatingTeam ? '创建中…' : '创建团队' }}</button>
        </div>
        <p v-if="teamCreateError" role="alert" class="notice error">{{ teamCreateError }}</p>
        <table class="table" style="margin-top: 14px">
          <thead><tr><th>团队</th><th>邀请码</th><th class="num">总额度</th><th class="num">池内</th><th class="num">已消费</th><th>管理员</th></tr></thead>
          <tbody>
            <tr v-for="t in pagedTeams" :key="String(t.id)">
              <td class="who">{{ t.name }}</td>
              <td class="mono">{{ t.inviteCode }}</td>
              <td class="num">{{ t.quotaTotal }}</td>
              <td class="num pool">{{ t.pool }}</td>
              <td class="num">{{ t.quotaUsed }}</td>
              <td>{{ t.adminName || t.adminUserId }}</td>
            </tr>
            <tr v-if="!teams.length"><td colspan="6" class="empty">还没有团队</td></tr>
          </tbody>
        </table>
        <FullPager
          :page="teamPage"
          :page-size="teamSize"
          :total="teams.length"
          @change="gotoTeamPage"
          @size-change="onTeamSizeChange"
        />
      </div>
    </section>

    <!-- 充值退款确认弹窗（平台内记账退款，原因必填） -->
    <div v-if="refundTarget" class="modal-mask" @click.self="closeRefundDialog">
      <div class="modal" role="dialog" aria-modal="true" aria-label="充值订单退款确认">
        <h2>确认充值退款</h2>
        <p class="modal-sub">
          将把订单状态改为「已退款」，按 <code>min(当前余额, 订单积分)</code> 扣回可用积分（绝不扣成负数），并将关联佣金标为线下追回。
        </p>
        <p v-if="refundTarget.payChannel" class="modal-warn">
          该订单通过「{{ channelText(refundTarget.payChannel) }}」付款，暂未接通渠道原路退款，请同步前往商户后台退回实际资金。
        </p>
        <div class="refund-summary">
          <div><span class="k">订单号</span><span class="mono small">{{ refundTarget.id }}</span></div>
          <div><span class="k">用户</span><span>{{ refundTarget.userName ? `${refundTarget.userName} (${refundTarget.userId})` : refundTarget.userId }}</span></div>
          <div><span class="k">金额 / 积分</span><span>¥{{ refundTarget.amountCny }} / {{ refundTarget.points }} 积分</span></div>
          <div><span class="k">方式</span><span>{{ refundTarget.payChannel ? channelText(refundTarget.payChannel) : '人工审批' }}</span></div>
        </div>
        <label class="fl" for="refund-reason">退款原因<i class="req">*</i></label>
        <textarea
          id="refund-reason"
          v-model="refundReason"
          class="input area"
          rows="3"
          :maxlength="REFUND_REASON_MAX"
          placeholder="例如：用户重复充值，财务已核对退回"
          @input="refundError = ''"
        ></textarea>
        <div class="field-count" :class="{ limit: refundReason.length >= REFUND_REASON_MAX }">
          {{ refundReason.length }} / {{ REFUND_REASON_MAX }}
        </div>
        <p v-if="refundError" class="modal-err">{{ refundError }}</p>
        <div class="modal-acts">
          <button class="ghost" :disabled="refunding" @click="closeRefundDialog">取消</button>
          <button class="solid danger" :disabled="refunding" @click="confirmRefund">
            {{ refunding ? '处理中…' : '确认退款' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import SiteNav from '@/components/site/SiteNav.vue'
import FullPager from '@/components/common/FullPager.vue'
import { PERM, type PermissionCode } from '@/config/permissions'
import { usePermission } from '@/hooks/usePermission'
import { preserveStickyNavScroll } from '@/utils/tabScroll'
import {
  memberApi,
  memberAdminApi,
  type AdminSummary,
  type AdminTeamRow,
  type QuotaApplication,
  type RechargeOrder,
  type RuleItem,
  type RuleLogItem,
} from '@/api/member'
import { ensurePublicCaseTitles } from '@/stores/outsourcedCases'
import { useMemberStore } from '@/stores/member'
import { caseIdsInRemarks, ledgerRemarkText } from '@/utils/caseTitle'
import { formatLocalMinute } from '@/utils/datetime'

type TabKey = 'ledger' | 'rules' | 'invite' | 'commission' | 'recharge' | 'team'

const router = useRouter()
const { canOrAdmin } = usePermission()

/**
 * 页签 = 二级菜单，逐个挂权限码（与 `docs/smyy-权限码清单.xlsx` 一致）。
 * 只渲染当前账号有 `*:view` 码的页签，一个都没有时页面给出「无权限」提示，
 * 不再靠角色名判断能不能进后台。
 */
const TAB_DEFS: { key: TabKey; label: string; permission: PermissionCode }[] = [
  { key: 'ledger', label: '积分台账', permission: PERM.MEMBER_LEDGER_VIEW },
  { key: 'rules', label: '积分配置', permission: PERM.MEMBER_RULE_VIEW },
  { key: 'invite', label: '邀请风控', permission: PERM.MEMBER_INVITE_VIEW },
  { key: 'commission', label: '佣金结算', permission: PERM.MEMBER_COMMISSION_VIEW },
  { key: 'recharge', label: '充值审批', permission: PERM.MEMBER_RECHARGE_VIEW },
  { key: 'team', label: '团队审批', permission: PERM.MEMBER_TEAM_VIEW },
]

const tabs = computed(() => TAB_DEFS.filter((item) => canOrAdmin(item.permission)))
/** 默认落在第一个有权限的页签；一个都没有时留空，靠模板的空态提示 */
const tab = ref<TabKey | ''>(TAB_DEFS.find((item) => canOrAdmin(item.permission))?.key ?? '')
const tabsEl = ref<HTMLElement | null>(null)

interface AdminLedgerRow {
  id: string
  userId: string
  /** 用户姓名：团队成员名优先，其次账户显示名，都没有时为空 */
  userName?: string
  type: string
  delta: number
  /** 团队额度侧消耗（负数），delta=0 时表示这笔走的是团队额度 */
  teamDelta?: number
  balanceAfter: number
  remark: string | null
  operator: string | null
  createdAt: string
}

const summary = ref<AdminSummary | null>(null)
const ledger = ref<AdminLedgerRow[]>([])
/* 台账分页与查询：ledgerQuery 是输入框草稿，ledgerApplied 是点「查询」后生效的条件，
   两者分开，避免用户输入到一半结果就开始变 */
const ledgerPage = ref(0)
const ledgerSize = ref(10)
const ledgerTotal = ref(0)
const ledgerPageCount = computed(() => Math.max(1, Math.ceil(ledgerTotal.value / ledgerSize.value)))
const ledgerQuery = reactive({ userId: '', type: '' })
const ledgerApplied = reactive({ userId: '', type: '' })
const rules = ref<RuleItem[]>([])
/* 只读规则快照：后台佣金页也要按配置显示比例与解冻天数，不能依赖是否打开过规则页 */
const publicRules = ref<Record<string, number>>({})
const repeatCommissionRate = computed(() => publicRules.value.repeat_commission_rate ?? 6)
const commissionUnfreezeDays = computed(() => publicRules.value.commission_unfreeze_days ?? 7)
/* 配置修改历史：服务端分页 */
const ruleLogs = ref<RuleLogItem[]>([])
const ruleLogPage = ref(0)
const ruleLogSize = ref(10)
const ruleLogTotal = ref(0)
const ruleLogPageCount = computed(() => Math.max(1, Math.ceil(ruleLogTotal.value / ruleLogSize.value)))
const invites = ref<Record<string, string>[]>([])
const commissions = ref<Record<string, string>[]>([])
const applications = ref<QuotaApplication[]>([])
const teams = ref<AdminTeamRow[]>([])
const rechargeOrders = ref<RechargeOrder[]>([])
/** 充值列表筛选：默认全部，便于对账；需要审批时可切到「待审批」 */
const rechargeStatus = ref('')
/** 导出中标记：防止连点重复下载 */
const exporting = ref(false)
/** 充值退款弹窗状态 */
const REFUND_REASON_MAX = 500
const refundTarget = ref<RechargeOrder | null>(null)
const refundReason = ref('')
const refundError = ref('')
const refunding = ref(false)

/* 列表分页：服务端分页默认 10 条/页，可通过 FullPager 切换 10/20/50/100 条/页 */
const invitesPage = ref(0)
const invitesSize = ref(10)
const invitesTotal = ref(0)
const invitesPageCount = computed(() => Math.max(1, Math.ceil(invitesTotal.value / invitesSize.value)))
const commissionsPage = ref(0)
const commissionsSize = ref(10)
const commissionsTotal = ref(0)
const commissionsPageCount = computed(() =>
  Math.max(1, Math.ceil(commissionsTotal.value / commissionsSize.value)),
)
const rechargeOrdersPage = ref(0)
const rechargeOrdersSize = ref(10)
const rechargeOrdersTotal = ref(0)
const rechargeOrdersPageCount = computed(() =>
  Math.max(1, Math.ceil(rechargeOrdersTotal.value / rechargeOrdersSize.value)),
)

/**
 * 额度申请审批表的行数据：申请单本身只存 teamId，
 * 团队名称/邀请码在同页签的团队列表里，这里预先拼好，模板里不用重复查表。
 */
const applicationRows = computed(() => {
  const byId = new Map(teams.value.map((team) => [team.id, team]))
  return applications.value.map((app) => ({
    app,
    team: app.teamId ? byId.get(app.teamId) ?? null : null,
  }))
})

/* 团队审批页两张表均使用前端全功能分页 */
const appPage = ref(0)
const appSize = ref(10)
const appPageCount = computed(() => Math.max(1, Math.ceil(applicationRows.value.length / appSize.value)))
const pagedApplicationRows = computed(() =>
  applicationRows.value.slice(appPage.value * appSize.value, (appPage.value + 1) * appSize.value),
)
watch(appPageCount, count => { if (appPage.value >= count) appPage.value = count - 1 })

const teamPage = ref(0)
const teamSize = ref(10)
const teamPageCount = computed(() => Math.max(1, Math.ceil(teams.value.length / teamSize.value)))
const pagedTeams = computed(() =>
  teams.value.slice(teamPage.value * teamSize.value, (teamPage.value + 1) * teamSize.value),
)
watch(teamPageCount, count => { if (teamPage.value >= count) teamPage.value = count - 1 })

const ruleDrafts = reactive<Record<string, number>>({})
const ruleReasons = reactive<Record<string, string>>({})

const grantForm = reactive({ userId: '', points: 0, reason: '' })
const teamCreateError = ref('')
const creatingTeam = ref(false)
const teamForm = reactive({ name: '', adminUser: '', term: '', quotaTotal: 20000 })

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
  return formatLocalMinute(value)
}

/** 台账拆分列：个人积分保留 0，团队积分没扣时显示破折号。 */
function signed(value: number, blankWhenZero = false): string {
  if (value === 0 && blankWhenZero) return '—'
  return value > 0 ? `+${value}` : String(value)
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
  // 台账汇总同样受 member:ledger:view 控制：没有该码的账号审批完顺带刷新汇总会拿到 403，
  // 把一个已经成功的审批渲染成报错，容易误导。
  if (!canOrAdmin(PERM.MEMBER_LEDGER_VIEW)) return
  summary.value = await memberAdminApi.summary()
}

async function loadLedger(page = ledgerPage.value): Promise<void> {
  const data = await memberAdminApi.ledger(page, ledgerSize.value, ledgerApplied.userId, ledgerApplied.type)
  ledger.value = data.items
  void ensurePublicCaseTitles(caseIdsInRemarks(data.items.map(item => item.remark))).catch(() => undefined)
  ledgerPage.value = page
  ledgerTotal.value = data.total
}

function gotoLedgerPage(next: number): void {
  if (next < 0 || next >= ledgerPageCount.value) return
  void loadLedger(next)
}

function onLedgerSizeChange(size: number): void {
  ledgerSize.value = size
  void loadLedger(0)
}

/** 应用查询条件并回第 1 页 */
function searchLedger(): void {
  ledgerApplied.userId = ledgerQuery.userId.trim()
  ledgerApplied.type = ledgerQuery.type
  void loadLedger(0)
}

/** 清空条件：草稿与生效值一起清，避免出现「输入框已空但结果还是过滤后的」 */
function resetLedgerFilter(): void {
  ledgerQuery.userId = ''
  ledgerQuery.type = ''
  ledgerApplied.userId = ''
  ledgerApplied.type = ''
  void loadLedger(0)
}

async function loadRules(): Promise<void> {
  rules.value = await memberAdminApi.rules()
  for (const rule of rules.value) ruleDrafts[rule.key] = rule.value
  await loadRuleLogs(0)
}

/** 用户端规则快照：后台佣金页显示的比例/解冻天数必须跟实际结算同源。 */
async function loadPublicRules(): Promise<void> {
  publicRules.value = await memberApi.rules()
}

async function loadRuleLogs(page = 0): Promise<void> {
  const result = await memberAdminApi.ruleLogs(page, ruleLogSize.value)
  ruleLogs.value = result.items
  ruleLogTotal.value = result.total
  ruleLogPage.value = page
}

function gotoRuleLogPage(next: number): void {
  if (next < 0 || next >= ruleLogPageCount.value) return
  void loadRuleLogs(next)
}

function onRuleLogSizeChange(size: number): void {
  ruleLogSize.value = size
  void loadRuleLogs(0)
}

async function loadInvites(page = invitesPage.value): Promise<void> {
  const result = await memberAdminApi.invites(page, invitesSize.value)
  invites.value = result.items
  invitesPage.value = page
  invitesTotal.value = result.total
}

function gotoInvitesPage(next: number): void {
  if (next < 0 || next >= invitesPageCount.value) return
  void loadInvites(next)
}

function onInvitesSizeChange(size: number): void {
  invitesSize.value = size
  void loadInvites(0)
}

async function loadCommissions(page = commissionsPage.value): Promise<void> {
  const result = await memberAdminApi.commissions(page, commissionsSize.value)
  commissions.value = result.items
  commissionsPage.value = page
  commissionsTotal.value = result.total
}

function gotoCommissionsPage(next: number): void {
  if (next < 0 || next >= commissionsPageCount.value) return
  void loadCommissions(next)
}

function onCommissionsSizeChange(size: number): void {
  commissionsSize.value = size
  void loadCommissions(0)
}

function gotoAppPage(next: number): void {
  if (next < 0 || next >= appPageCount.value) return
  appPage.value = next
}

function onAppSizeChange(size: number): void {
  appSize.value = size
  appPage.value = 0
}

function gotoTeamPage(next: number): void {
  if (next < 0 || next >= teamPageCount.value) return
  teamPage.value = next
}

function onTeamSizeChange(size: number): void {
  teamSize.value = size
  teamPage.value = 0
}

async function loadTeamTab(): Promise<void> {
  applications.value = await memberAdminApi.applications()
  teams.value = await memberAdminApi.teams()
}

/** 支付渠道文案：后台要能一眼看出这笔钱走的哪条路，未识别的原样显示 */
function channelText(code: string): string {
  if (code === 'alipay') return '支付宝'
  if (code === 'wechat') return '微信支付'
  if (code === 'mock') return '模拟支付'
  return code
}

async function loadRechargeOrders(page = rechargeOrdersPage.value): Promise<void> {
  try {
    const result = await memberAdminApi.rechargeOrders(rechargeStatus.value, page, rechargeOrdersSize.value)
    rechargeOrders.value = result.items
    rechargeOrdersPage.value = page
    rechargeOrdersTotal.value = result.total
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载充值申请失败', true)
  }
}

function gotoRechargeOrdersPage(next: number): void {
  if (next < 0 || next >= rechargeOrdersPageCount.value) return
  void loadRechargeOrders(next)
}

function onRechargeOrdersSizeChange(size: number): void {
  rechargeOrdersSize.value = size
  void loadRechargeOrders(0)
}

/** 导出充值订单：按当前筛选条件取全部行，与渠道账单逐笔核对 */
async function exportRecharge(): Promise<void> {
  if (exporting.value) return
  exporting.value = true
  try {
    await memberAdminApi.exportRechargeOrders(rechargeStatus.value)
    notify('充值订单已导出')
  } catch (e) {
    notify(e instanceof Error ? e.message : '导出失败', true)
  } finally {
    exporting.value = false
  }
}

/** 审批充值：通过即入账（后端同一套入账逻辑），驳回不动余额 */
async function reviewRecharge(id: string, approve: boolean): Promise<void> {
  if (!canOrAdmin(PERM.MEMBER_RECHARGE_REVIEW)) {
    notify('当前账号没有 member:recharge:review 权限，无法审批充值', true)
    return
  }
  try {
    await memberAdminApi.reviewRecharge(id, approve)
    /* 审批掉的行会从当前筛选里消失，回第 1 页避免停留在空页 */
    await Promise.all([loadRechargeOrders(0), loadSummary()])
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

function openRefundDialog(order: RechargeOrder): void {
  if (!canOrAdmin(PERM.MEMBER_RECHARGE_REVIEW)) {
    notify('当前账号没有 member:recharge:review 权限，无法操作退款', true)
    return
  }
  refundTarget.value = order
  refundReason.value = ''
  refundError.value = ''
}

function closeRefundDialog(): void {
  if (refunding.value) return
  refundTarget.value = null
  refundReason.value = ''
  refundError.value = ''
}

async function confirmRefund(): Promise<void> {
  if (!refundTarget.value || refunding.value) return
  const reason = refundReason.value.trim()
  if (!reason) {
    refundError.value = '请填写退款原因'
    return
  }
  if (reason.length > REFUND_REASON_MAX) {
    refundError.value = `退款原因不能超过 ${REFUND_REASON_MAX} 字`
    return
  }
  refunding.value = true
  refundError.value = ''
  try {
    const res = await memberAdminApi.refundRecharge(refundTarget.value.id, reason)
    refundTarget.value = null
    refundReason.value = ''
    await Promise.all([loadRechargeOrders(rechargeOrdersPage.value), loadSummary()])
    const tip = res.shortfall > 0
      ? `已退款：实际扣回 ${res.clawback} 积分（剩余 ${res.shortfall} 积分已消耗，请线下核对）`
      : `已退款，扣回 ${res.clawback} 积分`
    notify(tip)
  } catch (e) {
    refundError.value = e instanceof Error ? e.message : '退款失败'
  } finally {
    refunding.value = false
  }
}

async function switchTab(next: TabKey): Promise<void> {
  // 页签是权限码驱动的，无权限的页签既渲染不出来也切不进去
  if (!tabs.value.some((item) => item.key === next)) return
  tab.value = next
  await nextTick()
  preserveStickyNavScroll(tabsEl.value)
  try {
    /* 进入列表 tab 一律回第 1 页：审批动作随时可能发生，停留旧页会看不到最新数据 */
    if (next === 'ledger') await loadLedger()
    if (next === 'rules') await loadRules()
    if (next === 'invite') await loadInvites(0)
    if (next === 'commission') await loadCommissions(0)
    if (next === 'recharge') await loadRechargeOrders(0)
    if (next === 'team') await loadTeamTab()
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载失败', true)
  }
}

async function doGrant(): Promise<void> {
  if (!canOrAdmin(PERM.MEMBER_LEDGER_GRANT)) {
    notify('当前账号没有 member:ledger:grant 权限，无法人工调账', true)
    return
  }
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
  if (!canOrAdmin(PERM.MEMBER_RULE_UPDATE)) {
    notify('当前账号没有 member:rule:update 权限，无法修改积分配置', true)
    return
  }
  const reason = (ruleReasons[rule.key] ?? '').trim()
  if (!reason) {
    notify('修改配置必须填写原因', true)
    return
  }
  try {
    await memberAdminApi.updateRule(rule.key, ruleDrafts[rule.key], reason)
    ruleReasons[rule.key] = ''
    await loadRules()
    void useMemberStore().refresh()
    notify('已保存，对之后的行为生效')
  } catch (e) {
    notify(e instanceof Error ? e.message : '保存失败', true)
  }
}

async function review(id: string, approve: boolean): Promise<void> {
  if (!canOrAdmin(PERM.MEMBER_TEAM_REVIEW)) {
    notify('当前账号没有 member:team:review 权限，无法审批额度申请', true)
    return
  }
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
  if (creatingTeam.value) return
  teamCreateError.value = ''
  if (!canOrAdmin(PERM.MEMBER_TEAM_CREATE)) {
    notify('当前账号没有 member:team:create 权限，无法创建团队', true)
    return
  }
  if (!teamForm.name.trim() || !teamForm.adminUser.trim()) {
    teamCreateError.value = '团队名称与管理员用户名必填'
    return
  }
  creatingTeam.value = true
  try {
    const result = await memberAdminApi.createTeam({
      name: teamForm.name.trim(),
      adminUser: teamForm.adminUser.trim(),
      term: teamForm.term,
      quotaTotal: teamForm.quotaTotal,
    })
    notify(`团队已创建，邀请码 ${result.inviteCode}`)
    teamForm.name = ''
    teamForm.adminUser = ''
    await loadTeamTab().catch(() => notify('团队已创建，团队列表刷新失败', true))
  } catch (e) {
    teamCreateError.value = e instanceof Error ? e.message : '创建失败'
  } finally {
    creatingTeam.value = false
  }
}

onMounted(async () => {
  try {
    // 只拉有权限的页签数据：没有 member:ledger:view 还去请求台账，后端会 403，
    // 页面一进来就报错，反而盖住了「没有权限」这个真实原因。
    const jobs: Promise<void>[] = []
    jobs.push(loadPublicRules())
    if (canOrAdmin(PERM.MEMBER_LEDGER_VIEW)) {
      jobs.push(loadSummary(), loadLedger())
    }
    if (canOrAdmin(PERM.MEMBER_RULE_VIEW)) jobs.push(loadRules())
    await Promise.all(jobs)
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载失败', true)
  }
})
</script>

<style scoped>
.admin-page {
  min-height: 100vh;
  padding: 96px 40px 64px;
  /* 与 SiteNav 的 1680px 容器同宽，表格不再挤在中间 */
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
  position: sticky;
  top: 66px;
  z-index: 30;
  display: flex;
  gap: 6px;
  margin: 18px 0;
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
  font-family: inherit;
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
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.stat {
  background: linear-gradient(180deg, #ffffff 0%, #f8fcfb 100%);
  border: 1px solid var(--c-line);
  border-radius: 14px;
  padding: 16px 18px;
  box-shadow: var(--shadow-card);
}
.stat .k {
  font-size: 12.5px;
  color: #7c99a1;
}
.stat .v {
  font-size: 24px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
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
  border: 1px solid var(--c-line);
  border-radius: var(--radius-lg, 18px);
  padding: 22px 24px;
  margin-bottom: 16px;
  box-shadow: var(--shadow-card);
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
  color: #5c7a82;
  font-weight: 700;
  padding: 10px 12px;
  background: #f6fbfa;
  border-bottom: 1px solid #e3f1ef;
}
.table td {
  padding: 11px 12px;
  border-bottom: 1px solid #f0f8f7;
}
.table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
/* 申请审批表：除「用途」外都按内容定宽，富余宽度全留给用途；
   自动布局会把额度列撑到近 200px，数字右对齐后与表头离得很远 */
.apps-table {
  table-layout: fixed;
}
.apps-table th:nth-child(1) {
  width: 200px;
}
.apps-table th:nth-child(2) {
  width: 110px;
}
.apps-table th:nth-child(4) {
  width: 90px;
}
.apps-table th:nth-child(5) {
  width: 110px;
}
.apps-table th:nth-child(6) {
  width: 90px;
}
.apps-table th:nth-child(7) {
  width: 150px;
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
/* 台账查询条：与面板留白对齐，输入框加宽以便粘贴完整用户 ID */
.ledger-filter {
  display: flex;
  gap: 10px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}
.ledger-filter .input:first-child {
  flex: 1 1 280px;
}
.ledger-filter select {
  flex: 0 0 150px;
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
.who {
  font-weight: 700;
}
/* 申请审批表的团队列：团队名 + 邀请码上下两行，窄列里也读得清 */
.team-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.35;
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
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid #cbece6;
  background: #effaf8;
  color: #0b6e68;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.chip::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.chip.ok {
  border-color: #b8e6d8;
  background: #e7f7f2;
  color: #0b7a6c;
}
.chip.ok::before {
  background: #12a594;
}
.chip.bad {
  border-color: #f3c4be;
  background: #fdeeed;
  color: #b43b30;
}
.chip.bad::before {
  background: #d64545;
}
.chip.warn {
  border-color: #f0d8a8;
  background: #fdf6e7;
  color: #9c650e;
}
.chip.warn::before {
  background: #e0a04a;
}
.chip.refunded {
  border-color: #d4dfe3;
  background: #f1f5f6;
  color: #546c75;
}
.chip.refunded::before {
  background: #849ba3;
}
.empty {
  text-align: center;
  color: #a9bec2;
  padding: 24px 0;
}
.input {
  flex: 1;
  min-width: 160px;
  padding: 10px 14px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  font-size: 13.5px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}
.input:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgb(18 165 148 / 12%);
}
.mini {
  width: 92px;
  padding: 6px 10px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
}
.mini:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgb(18 165 148 / 12%);
}
.mini.wide {
  width: 180px;
}
.mini-btn {
  padding: 6px 12px;
  font-size: 12px;
  margin-right: 6px;
}
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(15, 34, 42, 0.42);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.modal {
  width: 100%;
  max-width: 480px;
  background: #fff;
  border: 1px solid var(--c-line);
  border-radius: var(--radius-xl, 20px);
  padding: 24px 26px;
  box-shadow: 0 24px 60px rgba(15, 34, 42, 0.22);
}
.modal h2 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 800;
}
.modal-sub {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: #5b7680;
}
.modal-warn {
  margin: 0 0 12px;
  padding: 9px 12px;
  border-radius: 12px;
  background: #fff8e6;
  border: 1px solid #f4dc9c;
  font-size: 12.5px;
  line-height: 1.5;
  color: #8a6116;
}
.refund-summary {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  margin-bottom: 12px;
  border-radius: 12px;
  background: #f6faf8;
  border: 1px solid #e3f1ec;
  font-size: 12.5px;
}
.refund-summary > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.refund-summary .k {
  color: #7c99a1;
  flex-shrink: 0;
}
.fl {
  display: block;
  margin-bottom: 6px;
  font-size: 12.5px;
  font-weight: 700;
  color: #3d5a57;
}
.req {
  margin-left: 2px;
  color: #e5484d;
  font-style: normal;
}
.area {
  width: 100%;
  resize: vertical;
  min-height: 82px;
  line-height: 1.6;
}
.field-count {
  margin-top: 4px;
  text-align: right;
  font-size: 11.5px;
  color: #7c99a1;
}
.field-count.limit {
  color: #d97706;
}
.modal-err {
  margin: 10px 0 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fdeceb;
  font-size: 12.5px;
  color: #d93a3f;
}
.modal-acts {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}
.solid.danger {
  background: #d93a3f;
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
  transition: background-color .16s ease, border-color .16s ease, color .16s ease, box-shadow .16s ease, transform .16s ease;
}
.ghost.mini-btn {
  padding: 5px 13px;
  font-size: 12px;
  line-height: 1.4;
}
.ghost.approve-btn {
  background: #12a594;
  border-color: #12a594;
  color: #fff;
  box-shadow: 0 3px 10px -2px rgb(18 165 148 / 34%);
}
.ghost.approve-btn:hover:not(:disabled) {
  background: #0e8f84;
  border-color: #0e8f84;
  color: #fff;
}
.ghost.reject-btn {
  background: #fff6f5;
  border-color: #f0c2bc;
  color: #c0392b;
}
.ghost.reject-btn:hover:not(:disabled) {
  background: #fde9e7;
  border-color: #d9534f;
  color: #a82e22;
}
.ghost.refund-btn {
  background: #d64545;
  border-color: #d64545;
  color: #fff;
  box-shadow: 0 3px 10px -2px rgb(214 69 69 / 34%);
}
.ghost.refund-btn:hover:not(:disabled) {
  background: #b93636;
  border-color: #b93636;
  color: #fff;
}
.notice {
  padding: 11px 16px;
  border-radius: 12px;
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
@media (max-width: 820px) {
  .tabs {
    top: 60px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .solid, .ghost, .tab { transition: none; }
  .solid:hover:not(:disabled) { transform: none; }
}
</style>
