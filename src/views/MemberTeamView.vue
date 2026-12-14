<template>
  <div class="team-page">
    <!-- 原型：进站点就带顶部主菜单，团队管理为高亮项 -->
    <SiteNav active="member-team" />

    <header class="page-head">
      <div>
        <div class="eyebrow">TEAM QUOTA</div>
        <h1>团队额度</h1>
        <p class="sub">
          团队额度由平台发放，管理员分配到成员；成员消费<b>不扣个人积分</b>，两条账互不影响。
        </p>
      </div>
      <button class="ghost" @click="goHome">返回首页</button>
    </header>

    <div v-if="msg" :class="['notice', { error: isError }]">{{ msg }}</div>

    <!-- 未入队 -->
    <section v-if="!team || !team.id" class="panel empty-panel">
      <h2>还没有加入团队</h2>
      <p class="hint">向团队管理员要一个团队邀请码，输入后即可入队。入队不会自动获得积分，额度由管理员分配。</p>
      <div class="join-row">
        <input v-model="joinCode" class="input" placeholder="TEAM-XXXXXX" />
        <input v-model="joinName" class="input" placeholder="你的姓名（可选）" />
        <button class="solid" :disabled="!joinCode" @click="doJoin">加入团队</button>
      </div>
      <p v-if="isPlatform" class="hint" style="margin-top: 14px">
        你是平台管理员：请到「会员管理后台 → 团队」创建团队并指定团队管理员。
      </p>
    </section>

    <template v-else>
      <!-- 概览 -->
      <section class="panel">
        <div class="team-head">
          <div>
            <h2>{{ team.name }}</h2>
            <div class="meta">
              <span>{{ team.term || '未设期次' }}</span>
              <span class="dot">·</span>
              <span>{{ team.members.length }} 名成员</span>
              <span class="dot">·</span>
              <span class="role">{{ roleText }}</span>
            </div>
          </div>
          <div v-if="canManage" class="invite-code">
            <div class="lab">团队邀请码（发给同学即可入队）</div>
            <div class="code-line">
              <b>{{ team.inviteCode }}</b>
              <button class="ghost" @click="copyCode">复制</button>
            </div>
          </div>
        </div>

        <div class="stats">
          <div class="stat"><div class="k">本期总额度</div><div class="v">{{ team.quotaTotal }}</div></div>
          <div class="stat"><div class="k">池内可分配</div><div class="v pool">{{ team.pool }}</div></div>
          <div class="stat"><div class="k">已分配未用</div><div class="v">{{ team.allocated }}</div></div>
          <div class="stat"><div class="k">已消费</div><div class="v used">{{ team.quotaUsed }}</div></div>
        </div>

        <div v-if="team.me" class="mine">
          我的额度：<b>{{ team.me.quota }}</b> ，已用 <b>{{ team.me.used }}</b> ，剩余
          <b class="pool">{{ team.me.remaining }}</b>
        </div>

        <!-- 原型：追加额度申请入口放在本期团队额度卡片底部 -->
        <div v-if="canManage" class="panel-foot">
          <button v-if="canApply" class="ghost" @click="openApply">申请追加额度</button>
          <p v-else class="hint apply-hint">
            追加额度只能由团队管理员提交，平台管理员只做审批。请让 {{ teamAdminName }} 提交申请。
          </p>
        </div>
      </section>

      <!-- 成员表 -->
      <section class="panel">
        <div class="panel-head">
          <h2>成员与额度</h2>
          <div v-if="canManage" class="acts">
            <button class="ghost" @click="openImport">批量导入成员</button>
            <button class="ghost" :disabled="!team.pool" @click="doAverage">池内平均分配</button>
          </div>
        </div>

        <div class="team-table-scroll" role="region" aria-label="成员与额度" tabindex="0">
        <table class="table">
          <thead>
            <tr>
              <th>成员</th>
              <th>身份</th>
              <th class="num">分配额度</th>
              <th class="num">已用额度</th>
              <th class="num">剩余额度</th>
              <th v-if="canAllocate" class="adjust-col">调整</th>
              <th v-if="canManage" class="num">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in team.members" :key="m.id">
              <td>
                <!-- 成员列只放「谁」（姓名 / 占位），身份列才是角色；
                     以前 name 为空时直接把 user_id 顶上来，用户名与 UUID 混在一起看，很容易误读成两个管理员 -->
                <div class="who">
                  {{ m.name || '未命名成员' }}
                  <span v-if="team.me && m.id === team.me.id" class="me-tag">我</span>
                </div>
                <div v-if="m.studentNo" class="muted small">{{ m.studentNo }}</div>
              </td>
              <td><span class="chip">{{ m.role === 'team_admin' ? '团队管理员' : '成员' }}</span></td>
              <td class="num">{{ m.quota }}</td>
              <td class="num">{{ m.used }}</td>
              <td class="num remain">{{ m.remaining }}</td>
              <td v-if="canAllocate" class="adjust-col">
                <div class="adjust">
                  <input v-model.number="drafts[m.id]" type="number" min="0" class="mini" />
                  <button class="ghost mini-btn" @click="doAllocate(m)">保存</button>
                </div>
              </td>
              <td v-if="canManage" class="num">
                <button
                  v-if="m.role !== 'team_admin'"
                  class="ghost mini-btn danger"
                  :disabled="removingId === m.id"
                  @click="doRemoveMember(m)"
                >
                  {{ removingId === m.id ? '移除中…' : '移除' }}
                </button>
              </td>
            </tr>
            <tr v-if="!team.members.length">
              <td :colspan="canManage ? (canAllocate ? 7 : 6) : 5" class="empty">还没有成员，把团队邀请码发给同学</td>
            </tr>
          </tbody>
        </table>
        </div>
        <p v-if="canAllocate" class="hint" style="margin: 10px 0 0">
          约束：额度和不得低于该成员已用的 {{ ' ' }}积分；调高从池内扣，调低退回池内；池内为 0 时先把其他成员额度调低。
        </p>
      </section>

      <!-- 申请追加：按原型做成弹窗 -->
      <Transition name="module-modal">
      <div v-if="canManage && showApply" class="modal-mask" @click.self="showApply = false">
        <div class="modal" role="dialog" aria-modal="true" aria-label="申请追加团队额度">
          <h2>申请追加团队额度</h2>
          <p class="modal-sub">本期额度不足时提交申请，审批结果在本页与管理后台同步。</p>

          <label class="fl" for="apply-quota">申请额度（积分）<i class="req">*</i></label>
          <input
            id="apply-quota"
            v-model.number="applyForm.quota"
            type="number"
            :min="minQuota"
            step="100"
            class="input apply-input"
          />

          <label class="fl" for="apply-purpose">用途说明<i class="req">*</i></label>
          <textarea
            id="apply-purpose"
            v-model="applyForm.purpose"
            class="input area apply-input"
            rows="3"
            :maxlength="PURPOSE_MAX_LENGTH"
            placeholder="例如：2026 秋季集训的新题演易"
            @input="applyError = ''"
          ></textarea>
          <div class="field-count" :class="{ limit: applyForm.purpose.length >= PURPOSE_MAX_LENGTH }">
            {{ applyForm.purpose.length }} / {{ PURPOSE_MAX_LENGTH }}
          </div>

          <div class="ro-row">
            <span class="ro-lab">团队名称</span>
            <div class="ro-val">{{ team.name }}</div>
          </div>
          <div class="ro-row">
            <span class="ro-lab">团队编号</span>
            <div class="ro-val">{{ team.inviteCode }}</div>
          </div>
          <div class="ro-row">
            <span class="ro-lab">联系人</span>
            <div class="ro-val">{{ contactName }}</div>
          </div>

          <p v-if="applyError" class="modal-err">{{ applyError }}</p>

          <div class="modal-acts">
            <span class="req-hint"><i class="req">*</i> 为必填项</span>
            <div class="acts-right">
              <button class="ghost" @click="showApply = false">取消</button>
              <button class="solid" @click="doApply">提交申请</button>
            </div>
          </div>
        </div>
      </div>
      </Transition>

      <!-- 移除成员确认：与站内弹窗同风格，不用浏览器原生 confirm -->
      <div v-if="confirmRemove" class="modal-mask" @click.self="confirmRemove = null">
        <div class="modal modal-confirm" role="dialog" aria-modal="true" aria-label="移除成员确认">
          <h2>移除成员</h2>
          <p class="modal-sub">
            确定移除「{{ confirmRemove.name }}」吗？其未使用的额度将退回团队池。
          </p>
          <div class="modal-acts">
            <span class="req-hint">已消费的额度不会退回</span>
            <div class="acts-right">
              <button class="ghost" @click="confirmRemove = null">取消</button>
              <button class="solid danger" @click="confirmRemove && doRemoveConfirmed()">确定移除</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 批量导入成员：Excel/CSV → 认证平台校验/开户 → smyy 入队 -->
      <Transition name="module-modal">
      <div v-if="canManage && showImport" class="modal-mask" @click.self="closeImport">
        <div class="modal" role="dialog" aria-modal="true" aria-label="批量导入成员" style="max-width: 620px">
          <h2>批量导入成员</h2>
          <p class="modal-sub">
            上传 Excel/CSV（列：用户名、手机号、邮箱、密码、别名）。已存在的用户直接加入团队；
            不存在的用户将先在统一认证平台开户再加入团队。
            <button type="button" class="link-btn" @click="downloadTemplate">下载模板</button>
          </p>

          <label class="upload-zone"
                 :class="{ 'uploading': importBusy }"
                 @dragover.prevent
                 @drop.prevent="onImportDrop">
            <input type="file" accept=".xlsx,.xls,.csv" :disabled="importBusy" @change="onImportFile" hidden />
            <span class="upload-icon">＋</span>
            <span>{{ importFileName || '点击选择或拖拽 Excel / CSV 文件（.xlsx / .csv）' }}</span>
          </label>

          <label class="fl" for="import-default-pwd" style="margin-top: 10px">
            新用户统一密码（表中密码列留空时使用）
          </label>
          <input id="import-default-pwd" v-model="defaultPassword" type="text" class="input apply-input"
                 placeholder="例如 Abcd1234!" />

          <div v-if="importBusy" class="import-progress">
            <div class="bar"><span :style="{ width: importProgress + '%' }"></span></div>
            <p>{{ importStep }}（{{ importDone }}/{{ importTotal }}）</p>
          </div>

          <div v-if="importSummary" class="import-summary">
            <p>
              <b>导入完成</b>：新增 {{ importSummary.added }}
              <template v-if="importSummary.skipped">，未新增 {{ importSummary.skipped }}</template>
              <template v-if="importSummary.failed">，失败 {{ importSummary.failed }}</template>。
            </p>
            <ul class="import-detail">
              <li v-for="(r, i) in importSummary.rows" :key="i" :class="r.level">
                <span class="who">{{ r.label }}</span>
                <span class="what">{{ r.text }}</span>
              </li>
            </ul>
          </div>
          <p v-if="importError" class="modal-err">{{ importError }}</p>

          <div class="modal-acts">
            <span class="req-hint">导入前请确认名单准确，重复用户会自动跳过</span>
            <div class="acts-right">
              <button class="ghost" @click="downloadTemplate">下载模板</button>
              <button class="ghost" :disabled="importBusy" @click="closeImport">关闭</button>
            </div>
          </div>
        </div>
      </div>

      </Transition>
      <!-- 申请记录 -->
      <section class="panel">
        <div class="panel-head"><h2>额度申请记录</h2></div>
        <table class="table apps-table">
          <thead>
            <tr><th>申请额度</th><th>用途</th><th>期望到账</th><th>状态</th><th>提交时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="a in pagedApplications" :key="a.id">
              <td class="num">{{ a.quota }}</td>
              <td>{{ a.purpose }}</td>
              <td class="muted">{{ a.expectDate || '—' }}</td>
              <td><span :class="['chip', statusClass(a.status)]">{{ statusText(a.status) }}</span></td>
              <td class="muted">{{ formatLocalMinute(a.createdAt) }}</td>
            </tr>
            <tr v-if="!applications.length">
              <td colspan="5" class="empty">还没有申请记录</td>
            </tr>
          </tbody>
        </table>
        <SimplePager
          :page="appPage"
          :page-count="appPageCount"
          :total="applications.length"
          @change="gotoAppPage"
        />
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import { memberApi, type BatchImportResult, type QuotaApplication, type TeamInfo } from '@/api/member'
import { readXlsxPreview, parseDelimited } from '@/utils/sandbox/sheetPreview'
import { downloadMemberImportTemplate } from '@/utils/memberImportTemplate'
import { formatLocalMinute } from '@/utils/datetime'
import { useMemberStore } from '@/stores/member'
import { useUserStore } from '@/stores/user'
import SiteNav from '@/components/site/SiteNav.vue'
import SimplePager from '@/components/common/SimplePager.vue'

const router = useRouter()
const memberStore = useMemberStore()
const userStore = useUserStore()

/** 与其他会员页一致：右上角「返回首页」 */
function goHome(): void {
  void router.push({ name: 'home' })
}

const team = ref<TeamInfo | null>(null)
const applications = ref<QuotaApplication[]>([])

/* 申请记录分页：后端 /team/applications 返回团队全量记录（单团队量小），
   前端本地切片分页，每页 10 条，与后台管理页的 SimplePager 风格一致 */
const APP_PAGE_SIZE = 10
const appPage = ref(0)
const appPageCount = computed(() => Math.max(1, Math.ceil(applications.value.length / APP_PAGE_SIZE)))
const pagedApplications = computed(() =>
  applications.value.slice(appPage.value * APP_PAGE_SIZE, (appPage.value + 1) * APP_PAGE_SIZE),
)

function gotoAppPage(next: number): void {
  if (next < 0 || next >= appPageCount.value) return
  appPage.value = next
}

const drafts = reactive<Record<string, number>>({})
/** 正在移除的成员 id：防连点，同时在该行显示进行中状态 */
const removingId = ref('')
const joinCode = ref('')
const joinName = ref('')
const msg = ref('')
const isError = ref(false)
const showApply = ref(false)
/** 弹窗内的校验/提交错误：必须显示在弹窗里，页面级 notice 会被遮罩挡住 */
const applyError = ref('')
const minQuota = ref(1000)

/* ── 批量导入成员 ── */
const showImport = ref(false)
const importBusy = ref(false)
const importFileName = ref('')
const defaultPassword = ref('')
const importStep = ref('')
const importDone = ref(0)
const importTotal = ref(0)
const importError = ref('')
const importSummary = ref<{
  added: number
  /** 未新增（已在团队中 / 名单内重复 / 达上限） */
  skipped: number
  /** 真正的失败（如已加入其他团队、开户失败） */
  failed: number
  /** level: ok=新增成功 / skip=已在团队中跳过 / bad=失败 */
  rows: Array<{ label: string; level: 'ok' | 'skip' | 'bad'; text: string }>
} | null>(null)
const importProgress = computed(() =>
  importTotal.value > 0 ? Math.round((importDone.value / importTotal.value) * 100) : 0,
)


function openImport(): void {
  importError.value = ''
  importSummary.value = null
  importFileName.value = ''
  showImport.value = true
}

function closeImport(): void {
  if (importBusy.value) return
  showImport.value = false
}

/** 下载导入模板（.xlsx，含表头与两行示例）。 */
async function downloadTemplate(): Promise<void> {
  try {
    await downloadMemberImportTemplate()
  } catch (e) {
    notify(e instanceof Error ? e.message : '模板生成失败', true)
  }
}

function onImportDrop(e: DragEvent): void {
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleImportFile(file)
}

function onImportFile(e: Event): void {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) void handleImportFile(file)
}

const PURPOSE_MAX_LENGTH = 500

const applyForm = reactive({
  quota: 1000,
  purpose: '',
  expectDate: new Date().toISOString().slice(0, 10),
  note: '',
})

/** 平台管理员视角：由权限码 admin:access 决定，不看角色名 */
const isPlatform = computed(() => (userStore.user?.permissions ?? []).includes('admin:access'))

const canManage = computed(() => team.value?.mode === 'leader' || team.value?.mode === 'platform')

/** 成员额度调整列：数据侧允许（团队管理员/平台视角）即可 */
const canAllocate = computed(() => canManage.value)

/**
 * 能否提交追加额度申请：后端只认「本团队成员且 role=team_admin」（平台管理员只批不申）。
 * canManage 包含平台管理员，用它当申请入口会让平台管理员点进一个必然 403 的弹窗。
 */
const canApply = computed(() => team.value?.me?.role === 'team_admin')

/** 本团队的团队管理员姓名：非团队管理员时用它说明该找谁提交。 */
const teamAdminName = computed(
  () => team.value?.members.find((m) => m.role === 'team_admin')?.name || '团队管理员',
)

const roleText = computed(() => {
  if (team.value?.mode === 'leader') return '你是团队管理员'
  if (team.value?.mode === 'platform') return '平台管理员视角'
  return '成员（只读）'
})

/** 追加申请的联系人：优先团队管理员，取不到时回落到当前登录用户。 */
const contactName = computed(
  () => team.value?.members.find((m) => m.role === 'team_admin')?.name || userStore.displayName || '—',
)

function notify(text: string, error = false): void {
  msg.value = text
  isError.value = error
  window.setTimeout(() => {
    if (msg.value === text) msg.value = ''
  }, 4000)
}

function statusText(status: string): string {
  if (status === 'PENDING') return '待审批'
  if (status === 'APPROVED') return '已通过'
  if (status === 'REJECTED') return '已驳回'
  return status
}

function statusClass(status: string): string {
  if (status === 'APPROVED') return 'ok'
  if (status === 'REJECTED') return 'bad'
  return ''
}

async function load(): Promise<void> {
  try {
    const data = await memberApi.team()
    team.value = data
    if (data?.members) {
      for (const m of data.members) drafts[m.id] = m.quota
    }
    applications.value = []
    if (data?.id) {
      applications.value = await memberApi.myApplications()
      /* 记录刷新后回到第一页，避免停在已不存在的页码上看到空表 */
      appPage.value = 0
    }
  } catch (e) {
    notify(e instanceof Error ? e.message : '团队信息加载失败', true)
  }
}

async function doJoin(): Promise<void> {
  if (!joinCode.value) return
  try {
    await memberApi.joinTeam(joinCode.value.trim().toUpperCase(), joinName.value || undefined)
    joinCode.value = ''
    await load()
    notify('已加入团队，等待管理员分配额度')
  } catch (e) {
    notify(e instanceof Error ? e.message : '加入失败', true)
  }
}

async function doAllocate(member: { id: string; quota: number }): Promise<void> {
  const next = drafts[member.id]
  if (next === undefined || Number.isNaN(next)) return
  try {
    await memberApi.allocate(member.id, next)
    await load()
    notify('额度已调整')
  } catch (e) {
    notify(e instanceof Error ? e.message : '调整失败', true)
  }
}

async function doAverage(): Promise<void> {
  if (!team.value?.id) return
  try {
    await memberApi.allocateAverage(team.value.id)
    await load()
    notify('已平均分配')
  } catch (e) {
    notify(e instanceof Error ? e.message : '分配失败', true)
  }
}

/** 待确认移除的成员（非空时显示站内确认弹窗） */
const confirmRemove = ref<{ id: string; name: string } | null>(null)

/** 点击「移除」：先弹站内确认框，不直接调接口 */
function doRemoveMember(member: { id: string; name?: string | null; role: string }): void {
  if (removingId.value || member.role === 'team_admin') return
  confirmRemove.value = { id: member.id, name: member.name || '该成员' }
}

/** 确认后真正移除：后端会校验操作者身份并退回未用额度 */
async function doRemoveConfirmed(): Promise<void> {
  const target = confirmRemove.value
  if (!target || removingId.value) return
  confirmRemove.value = null
  const name = target.name
  removingId.value = target.id
  try {
    await memberApi.removeMember(target.id)
    delete drafts[target.id]
    await load()
    notify(`已移除「${name}」`)
  } catch (e) {
    notify(e instanceof Error ? e.message : '移除失败', true)
  } finally {
    removingId.value = ''
  }
}

/**
 * 解析导入文件为行数据。表头兼容中英文：用户名/username、手机号/phone、
 * 邮箱/email、密码/password、别名/userAlias。首行识别为表头则跳过。
 */
async function parseImportRows(file: File): Promise<Array<{
  rowNo: number
  username: string
  phone: string
  email: string
  password: string
  userAlias: string
}>> {
  let rows: string[][] = []
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.csv')) {
    const text = await file.text()
    rows = parseDelimited(text.replace(/^\uFEFF/, ''), ',', 5000).rows
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const preview = await readXlsxPreview(bytes, { maxRows: 5000, maxCols: 8, maxSheets: 1 })
    rows = preview.sheets[0]?.rows ?? []
  }
  if (!rows.length) return []

  const cells = rows[0].map((c) => c.trim().toLowerCase())
  const idxOf = (...keys: string[]): number =>
    cells.findIndex((c) => keys.some((k) => c === k || c.includes(k)))
  const iUser = idxOf('用户名', 'username', '账号')
  const iPhone = idxOf('手机号', '手机', 'phone')
  const iEmail = idxOf('邮箱', 'email')
  const iPwd = idxOf('密码', 'password')
  const iAlias = idxOf('别名', '姓名', 'useralias', 'alias')

  // 有表头（能识别到用户名字段）则从第 1 行开始，否则整张表都是数据
  const hasHeader = iUser >= 0
  const dataRows = hasHeader ? rows.slice(1) : rows
  const col = (v: number) => (v >= 0 ? v : -1)

  return dataRows
    .map((r, index) => {
      const pick = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
      return {
        // 表行号：有表头时数据从第 2 行开始，用于错误提示定位
        rowNo: hasHeader ? index + 2 : index + 1,
        username: pick(col(iUser) >= 0 ? iUser : 0),
        phone: pick(iPhone),
        email: pick(iEmail),
        password: pick(iPwd),
        userAlias: pick(iAlias),
      }
    })
    // 用户名 / 手机号 / 邮箱 三者有其一即可作为认证平台 principal
    .filter((u) => u.username || u.phone || u.email)
}

/**
 * 批量导入主流程：解析文件 → 交给后端一次完成「查存在 / 开户 / 入队」。
 *
 * 认证平台的管理接口只认服务端会话（浏览器跨站 Cookie 受 SameSite=lax 限制带不过去），
 * 所以开户与查编号由 agents-backend-smyy 代理，前端不直连认证平台。
 */
async function handleImportFile(file: File): Promise<void> {
  importError.value = ''
  importSummary.value = null
  if (!team.value?.id) {
    importError.value = '当前没有团队，无法导入成员'
    return
  }

  importBusy.value = true
  importFileName.value = file.name
  try {
    const users = await parseImportRows(file)
    if (!users.length) {
      importError.value = '未解析到有效用户，请检查文件格式与列名'
      return
    }
    importTotal.value = users.length
    importDone.value = 0
    importStep.value = '正在导入（校验 / 开户 / 入队）'

    const result: BatchImportResult = await memberApi.batchImportMembers({
      teamId: team.value.id,
      defaultPassword: defaultPassword.value.trim() || undefined,
      members: users.map((u) => ({
        // principal：用户名 → 手机号 → 邮箱，三者有其一即可（认证平台三种都能识别）
        username: u.username || u.phone || u.email,
        name: u.userAlias || u.username || u.phone || u.email,
        phone: u.phone,
        email: u.email,
        password: u.password,
      })),
    })

    importDone.value = users.length
    const rows = result.details.map((d) => {
      const level: 'ok' | 'skip' | 'bad' = d.status === 'ADDED'
        ? 'ok'
        : (d.status === 'SKIP' ? 'skip' : 'bad')
      // 身份标签：用户名（手机号 / 邮箱），名单只填一项时也能对上号
      const extras = [d.phone, d.email].filter((v): v is string => !!v && v.trim() !== '')
      const label = [d.username || d.name || '(未识别)', ...(extras.length ? [`（${extras.join(' / ')}）`] : [])]
        .join('')
      return {
        label,
        level,
        text: d.status === 'ADDED' ? '已加入团队' : (d.reason || '已跳过'),
      }
    })
    importSummary.value = {
      added: result.added,
      skipped: result.skipped,
      failed: rows.filter((r) => r.level === 'bad').length,
      rows,
    }
    await load()
  } catch (e) {
    importError.value = e instanceof Error ? e.message : '导入失败'
  } finally {
    importBusy.value = false
    importStep.value = ''
  }
}

/** 打开追加额度弹窗：清空上一次的报错，避免旧提示残留。 */
function openApply(): void {
  applyError.value = ''
  showApply.value = true
}

async function doApply(): Promise<void> {
  applyError.value = ''
  if (!Number.isFinite(applyForm.quota) || applyForm.quota < minQuota.value) {
    applyError.value = `申请额度不能低于 ${minQuota.value} 积分`
    return
  }
  const purpose = applyForm.purpose.trim()
  if (!purpose) {
    applyError.value = '请填写用途说明'
    return
  }
  if (purpose.length > PURPOSE_MAX_LENGTH) {
    applyError.value = `用途说明不能超过 ${PURPOSE_MAX_LENGTH} 字`
    return
  }
  try {
    await memberApi.applyQuota({
      quota: applyForm.quota,
      purpose,
      expectDate: applyForm.expectDate,
      note: applyForm.note,
    })
    applyForm.purpose = ''
    applyForm.note = ''
    applyError.value = ''
    showApply.value = false
    await load()
    notify('申请已提交，等待平台管理员审批')
  } catch (e) {
    /* 提交失败也留在弹窗里显示，不能甩到弹窗后面的页面提示上 */
    applyError.value = e instanceof Error ? e.message : '提交失败'
  }
}

function copyCode(): void {
  if (!team.value) return
  navigator.clipboard
    ?.writeText(team.value.inviteCode)
    .then(() => notify('团队邀请码已复制'))
    .catch(() => notify('复制失败，请手动选择', true))
}

onMounted(async () => {
  await memberStore.ensureLoaded()
  await load()
})
</script>

<style scoped>
.team-page {
  min-height: 100vh;
  padding: 96px 40px 64px;
  /* 与 SiteNav 的 1680px 容器同宽：大屏下内容不再缩在中间一小条 */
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
  line-height: 1.7;
}
.sub b {
  color: #0b6e68;
}
.page-head .ghost {
  margin-left: auto;
}
.panel {
  background: #fff;
  border: 1px solid var(--c-line);
  border-radius: var(--radius-lg, 18px);
  padding: 22px 24px;
  margin-bottom: 16px;
  box-shadow: var(--shadow-card);
}
.empty-panel h2 {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 800;
}
.team-head {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 18px;
}
.team-head h2 {
  margin: 0 0 6px;
  font-size: 20px;
  font-weight: 800;
}
.meta {
  font-size: 12.5px;
  color: #7c99a1;
}
.meta .dot {
  margin: 0 6px;
}
.meta .role {
  color: #0b6e68;
  font-weight: 700;
}
.invite-code {
  margin-left: auto;
  text-align: right;
}
.invite-code .lab {
  font-size: 12px;
  color: #7c99a1;
}
.code-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}
.code-line b {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--c-mint-wash, #effaf8);
  border: 1px solid var(--c-line);
  font-family: var(--font-mono);
  font-size: 15px;
  letter-spacing: 2px;
  color: #0b6e68;
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.stat {
  border: 1px solid var(--c-line);
  border-radius: 14px;
  padding: 14px 16px;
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
  margin-top: 4px;
}
.stat .v.pool {
  color: #12a594;
}
.stat .v.used {
  color: #1e9fc4;
}
.mine {
  margin-top: 14px;
  padding: 11px 15px;
  border-radius: 12px;
  border: 1px solid var(--c-line-soft, #eaf5f4);
  background: #effaf8;
  font-size: 13px;
  color: #4a6572;
}
.mine b {
  color: #0b6e68;
}
.mine b.pool {
  color: #12a594;
}
/* 额度卡片底部操作区（原型：追加额度申请入口左对齐、位于说明下方） */
.panel-foot {
  margin-top: 14px;
  display: flex;
  justify-content: flex-start;
}
/* 非团队管理员看到的说明：占位与原按钮同高，避免卡片底部跳动 */
.apply-hint {
  margin: 0;
  padding: 8px 0;
  font-size: 13px;
}

/* 追加额度弹窗（原型：居中卡片 + 半透明遮罩） */
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(12, 43, 42, 0.42);
  backdrop-filter: blur(4px);
}

.modal {
  width: 100%;
  max-width: 460px;
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  padding: 26px 28px 22px;
  border-radius: var(--radius-xl, 20px);
  border: 1px solid var(--c-line);
  background: #fff;
  box-shadow: 0 24px 60px rgba(12, 43, 42, 0.24);

  h2 {
    margin: 0 0 6px;
    font-size: 20px;
    font-weight: 800;
    text-align: center;
    color: #123b3a;
  }

  .modal-sub {
    margin: 0 0 18px;
    font-size: 12.5px;
    line-height: 1.6;
    text-align: center;
    color: #7c9490;
  }

  /* 按原型：字段名加粗、字号略大，必填星号紧跟其后 */
  .fl {
    display: block;
    margin: 18px 0 8px;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.4;
    color: #1d3532;
  }

  /* 按原型：输入框用浅薄荷底 + 浅绿描边，与白底弹窗区分 */
  .apply-input {
    display: block;
    width: 100%;
    padding: 12px 14px;
    border: 1px solid #d5e9de;
    border-radius: 10px;
    background: #eaf6ef;
    font-size: 14px;
    color: #22322f;
  }

  .apply-input::placeholder {
    color: #a8bdb7;
  }

  .apply-input:focus {
    border-color: #12a594;
    background: #eaf6ef;
  }

  .area {
    resize: vertical;
    min-height: 96px;
    line-height: 1.6;
    font-family: inherit;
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

  .ro-row {
    margin-top: 12px;

    .ro-lab {
      display: block;
      margin-bottom: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: #3d5a57;
    }

    .ro-val {
      padding: 10px 12px;
      border: 1px solid #dcede0;
      border-radius: 10px;
      background: #f6faf8;
      font-size: 13px;
      color: #4a6572;
    }
  }

  .modal-acts {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 22px;

    .acts-right {
      display: flex;
      gap: 10px;
    }
  }
}

/* 弹窗内的校验/提交错误 */
.modal-err {
  margin: 14px 0 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fdeceb;
  font-size: 12.5px;
  line-height: 1.5;
  color: #d93a3f;
}

/* 必填标记：红色星号 + 弹窗内提示 */
.req {
  margin-left: 2px;
  color: #e5484d;
  font-style: normal;
}

.req-hint {
  margin: 0;
  font-size: 12px;
  color: #7c9490;
}
.panel-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.panel-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
}
.acts {
  margin-left: auto;
  display: flex;
  gap: 8px;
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
  white-space: nowrap;
}
.table td {
  padding: 12px;
  border-bottom: 1px solid #f0f8f7;
  vertical-align: middle;
}
.table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.who {
  font-weight: 700;
}
/* 标出「这一行是我」，省得对着用户名猜哪个身份属于自己 */
.me-tag {
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #e6f4ff;
  color: #1e6fa8;
  font-size: 11px;
  font-weight: 700;
  vertical-align: 1px;
}
.small {
  font-size: 11.5px;
}
.muted {
  color: #7c99a1;
}
.remain {
  color: #12a594;
  font-weight: 700;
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
/* 申请记录表：额度列按内容定宽，多出来的横向空间留给「用途」，
   否则自动布局会把额度列撑到 200px，数字右对齐后与表头拉出很远一截。 */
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
  width: 170px;
}
/* 表头左对齐，金额也跟着左对齐，两者靠在一起才好读 */
.apps-table td.num {
  text-align: left;
}
.apps-table td {
  overflow-wrap: anywhere;
}
.chip.ok {
  background: #eaf7ee;
  color: #1f8a5f;
}
.chip.bad {
  background: #fdf1ee;
  color: #a8402b;
}
.table .adjust-col {
  text-align: center;
}
.adjust {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.mini {
  width: 90px;
  padding: 6px 10px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  font-family: inherit;
  font-size: 12.5px;
  outline: none;
}
.mini:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgb(18 165 148 / 12%);
}
.mini-btn {
  padding: 6px 12px;
  font-size: 12px;
}
.mini-btn.danger {
  color: #c0392b;
  border-color: #f0c2bc;
}
.mini-btn.danger:hover:not(:disabled) {
  background: #fdf1ef;
  border-color: #c0392b;
}
.empty {
  text-align: center;
  color: #a9bec2;
  padding: 24px 0;
}
.hint {
  font-size: 12.5px;
  color: #7c99a1;
  line-height: 1.7;
  margin: 0;
}
.join-row {
  display: flex;
  gap: 10px;
  margin-top: 14px;
  flex-wrap: wrap;
}
.input {
  flex: 1;
  min-width: 150px;
  padding: 10px 14px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  font-size: 14px;
  font-family: inherit;
  outline: none;
  box-sizing: border-box;
}
.input:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgb(18 165 148 / 12%);
}
.form {
  display: grid;
  gap: 8px;
  max-width: 520px;
}
.form label {
  font-size: 12.5px;
  font-weight: 700;
  color: #4a6572;
  margin-top: 6px;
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
  margin-top: 8px;
  box-shadow: 0 4px 14px -2px rgb(18 165 148 / 32%);
  transition: transform .16s ease, box-shadow .16s ease, filter .16s ease;
}
.solid:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px -2px rgb(18 165 148 / 40%);
}
.solid:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
/* 危险操作主按钮（移除成员等不可逆动作） */
.solid.danger {
  background: linear-gradient(120deg, #e5484d, #d93a3f);
}
/* 确认类弹窗：内容少，收窄并压缩留白，避免大卡片里只有两行字 */
.modal-confirm {
  max-width: 400px;
}
.modal-confirm .modal-acts {
  margin-top: 18px;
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
/* 操作提示做成固定浮层：页面可滚动后，提示原本挂在页头下方，
   滚到「成员与额度」区域时在视口外，会被当成「保存成功但没提示」 */
.notice {
  position: fixed;
  top: 78px; /* SiteNav 固定 66px 高，紧贴其下 */
  left: 50%;
  transform: translateX(-50%);
  z-index: 70; /* 高于弹窗遮罩(60)，弹窗内错误另走 applyError */
  max-width: min(92vw, 560px);
  padding: 10px 20px;
  border-radius: 999px;
  font-size: 13px;
  background: #effaf8;
  border: 1px solid #b8e8e2;
  color: #0b6e68;
  box-shadow: 0 10px 28px -12px rgba(11, 46, 54, 0.35);
  animation: noticeIn 0.2s ease;
}
@keyframes noticeIn {
  from { opacity: 0; transform: translate(-50%, -6px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}
.notice.error {
  background: #fdf1ee;
  border-color: #f0c0b5;
  color: #a8402b;
}
@media (max-width: 900px) {
  .team-page {
    padding: 88px 18px 48px;
  }
  /* 窄屏放不下固定列宽：回到自动布局，让内容自己撑 */
  .apps-table {
    table-layout: auto;
  }
  .apps-table th:nth-child(n) {
    width: auto;
  }
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .team-head {
    flex-direction: column;
  }
  .invite-code {
    margin-left: 0;
    text-align: left;
  }
}

/* ── 批量导入成员 ── */
.link-btn {
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: #1f8a70;
  font-size: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.link-btn:hover {
  color: #166b57;
}
.import-warn {
  margin: 0 0 12px;
  padding: 9px 12px;
  border-radius: 8px;
  background: #fff6e6;
  font-size: 12.5px;
  line-height: 1.5;
  color: #9a6b12;
}
.import-warn a {
  color: #1f8a70;
  text-decoration: underline;
}
.upload-zone {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 92px;
  border: 1.5px dashed #b9d4cc;
  border-radius: 14px;
  background: #f6fbf9;
  color: #4f6b64;
  font-size: 13px;
  cursor: pointer;
  transition: border-color .15s, background .15s;
}
.upload-zone:hover {
  border-color: #1f8a70;
  background: #eef8f4;
}
.upload-zone.uploading {
  cursor: not-allowed;
  opacity: .7;
}
.upload-icon {
  font-size: 22px;
  color: #1f8a70;
  line-height: 1;
}
.import-progress {
  margin-top: 14px;
}
.import-progress .bar {
  height: 7px;
  border-radius: 4px;
  background: #e6efec;
  overflow: hidden;
}
.import-progress .bar span {
  display: block;
  height: 100%;
  background: #1f8a70;
  transition: width .2s;
}
.import-progress p {
  margin: 6px 0 0;
  font-size: 12px;
  color: #6c857e;
}
.import-summary {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #f2f8f6;
  font-size: 12.5px;
  line-height: 1.6;
}
.import-summary p {
  margin: 0 0 6px;
}
.import-detail {
  margin: 0;
  padding-left: 18px;
  max-height: 180px;
  overflow-y: auto;
}
.import-detail li {
  display: flex;
  gap: 8px;
  align-items: baseline;
}
/* 身份部分（用户名 + 手机号/邮箱）：深色、等宽对齐，便于逐行核对 */
.import-detail .who {
  flex: 0 0 auto;
  color: #24403c;
  font-weight: 600;
}
.import-detail .what::before {
  content: '— ';
  color: #9db3ae;
}
.import-detail li.ok .what {
  color: #27805f;
}
/* 跳过（如已在团队中）：中性灰，不当作失败 */
.import-detail li.skip .what {
  color: #7c9490;
}
.import-detail li.bad .what {
  color: #c0392b;
}
@media (prefers-reduced-motion: reduce) {
  .solid, .ghost, .notice { transition: none; animation: none; }
  .solid:hover:not(:disabled) { transform: none; }
}
</style>
