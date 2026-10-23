<template>
  <div class="case-admin">
    <div class="case-admin-head">
      <div>
        <div class="eyebrow">OUTSOURCED CASE LIBRARY</div>
        <h1>案例管理</h1>
        <p>管理用于对外展示的完整案例，与智能体运行结果库隔离。</p>
      </div>
      <div class="head-actions">
        <button class="btn secondary" @click="goHome">返回主站</button>
        <button class="btn primary" @click="openNew">提交案例</button>
      </div>
    </div>

    <div v-if="flash" class="notice ok">{{ flash }}</div>
    <div v-if="error" class="notice error">{{ error }}</div>
    <div v-if="!isAdmin" class="notice warn">当前账号没有 admin:access 权限，只能返回主站；提交、替换和删除需要管理员账号。</div>

    <div class="case-grid">
      <article v-for="item in cases" :key="item.protoId" class="case-card" :class="{ 'is-pinned': item.pinned }">
        <div class="case-card-top">
          <span class="case-id">{{ item.protoId }}</span>
          <span class="card-flags">
            <span v-if="item.pinned" class="pin-flag">置顶</span>
            <span class="status" :class="item.status.toLowerCase()">{{ statusText(item.status) }}</span>
          </span>
        </div>
        <h2>{{ item.title }}</h2>
        <p class="meta">{{ metaLine(item) }}</p>
        <div class="section-chips">
          <span v-for="section in sectionList" :key="section.key" :class="{ empty: !sectionValue(item, section.key) }">
            {{ section.label }} {{ sectionValue(item, section.key) ? '已录入' : '空白' }}
          </span>
        </div>
        <div class="card-actions">
          <button class="btn secondary" :disabled="!!pinBusy" :title="isAdmin ? '' : '需要管理员权限'" @click="togglePin(item)">
            {{ pinBusy === item.protoId ? '处理中…' : item.pinned ? '取消置顶' : '置顶到轮播' }}
          </button>
          <button class="btn secondary" @click="openEdit(item)">编辑 / 替换</button>
          <button class="text-danger" @click="removeCase(item)">删除</button>
        </div>
      </article>
      <div v-if="!cases.length && !loading" class="empty">暂无外包案例。</div>
    </div>

    <div v-if="dialogOpen" class="modal-backdrop" @click.self="closeDialog">
      <form class="case-form" @submit.prevent="submit">
        <div class="form-head">
          <div>
            <div class="eyebrow">CASE SUBMISSION</div>
            <h2>{{ editing ? '编辑案例' : '提交案例' }}</h2>
          </div>
          <button type="button" class="close" @click="closeDialog">×</button>
        </div>

        <!-- 只有这块滚动：头部与底部按钮始终可见 -->
        <div class="form-scroll">
          <div class="form-grid">
            <div class="field">
              <span class="field-label">题目编号</span>
              <div class="static-field" :class="{ muted: !editing }">{{ editing ? form.protoId : `自动分配 · ${nextProtoId}` }}</div>
              <small class="hint">按案例库顺序生成，与数据库一一对应，无需手填</small>
            </div>
            <label class="field">
              <span class="field-label">案例名称</span>
              <input v-model.trim="form.title" required maxlength="200" placeholder="例如：SEM 广告投放策略优化" />
            </label>

            <label class="field">
              <span class="field-label">年份</span>
              <input
                v-model.trim="form.year"
                maxlength="4"
                inputmode="numeric"
                placeholder="例如：2026"
                :class="{ invalid: !!yearError }"
                @blur="validateYear()"
              />
              <small v-if="yearError" class="err">{{ yearError }}</small>
              <small v-else class="hint">{{ dicts.yearMin }}–{{ dicts.yearMax }}；最早为 {{ dicts.yearMin }} 年美赛，上限随当前年份自动更新</small>
            </label>
            <div class="field">
              <span class="field-label">题号</span>
              <SiteSelect v-model="form.problemCode" :options="dicts.problemCodes" placeholder="不选择题号" allow-empty empty-label="不选择题号" />
              <small class="hint">选填，取自字典表 PROBLEM_CODE</small>
            </div>

            <div class="field">
              <span class="field-label">赛别</span>
              <div v-if="manual.category" class="manual-row">
                <input
                  v-model.trim="form.category"
                  maxlength="80"
                  placeholder="例如：国赛本科"
                  :class="{ invalid: !!dictError.category }"
                  @blur="validateDict('category')"
                />
                <button type="button" class="link-btn" @click="backToDict('category')">从选项选</button>
              </div>
              <SiteSelect
                v-else
                v-model="form.category"
                :options="dicts.categories"
                placeholder="选择赛别"
                allow-custom
                custom-label="手动输入赛别"
                @custom="manual.category = true"
              />
              <small v-if="dictError.category" class="err">{{ dictError.category }}</small>
              <small v-else class="hint">字典表 CATEGORY；手动输入的赛别也必须已在表中</small>
            </div>
            <div class="field">
              <span class="field-label">题型</span>
              <div v-if="manual.problemType" class="manual-row">
                <input
                  v-model.trim="form.problemType"
                  maxlength="80"
                  placeholder="例如：优化决策"
                  :class="{ invalid: !!dictError.problemType }"
                  @blur="validateDict('problemType')"
                />
                <button type="button" class="link-btn" @click="backToDict('problemType')">从选项选</button>
              </div>
              <SiteSelect
                v-else
                v-model="form.problemType"
                :options="dicts.problemTypes"
                placeholder="选择题型"
                allow-custom
                custom-label="手动输入题型"
                @custom="manual.problemType = true"
              />
              <small v-if="dictError.problemType" class="err">{{ dictError.problemType }}</small>
              <small v-else class="hint">字典表 PROBLEM_TYPE；手动输入的题型也必须已在表中</small>
            </div>
          </div>

          <div class="pin-row" :class="{ on: form.pinned }">
            <button
              type="button"
              class="switch"
              :class="{ on: form.pinned }"
              role="switch"
              :aria-checked="form.pinned"
              aria-label="置顶到首页轮播"
              @click="form.pinned = !form.pinned"
            >
              <i></i>
            </button>
            <div class="pin-text">
              <b>置顶到首页轮播</b>
              <small>{{ form.pinned ? '会出现在首页顶部轮播位，同时也留在「全部赛题」里' : '只在首页下方「全部赛题」展示，不进轮播' }}</small>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>实训指导书</strong><small>HTML / Markdown / TXT，上传后会在案例中按文档预览</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('guide') }">{{ sectionState('guide') }}</span>
            </div>
            <label class="upload-zone" @dragover.prevent @drop.prevent="dropSectionFiles($event, 'guide')">
              <input type="file" multiple accept=".html,.htm,.md,.txt,text/html,text/plain,text/markdown" @change="readSectionFiles($event, 'guide')" />
              <span class="upload-icon">↑</span><span class="upload-main">点击选择或拖入指导书文件</span><span class="upload-sub">支持同时选择多个 HTML、Markdown、TXT 文件</span>
            </label>
            <div v-if="formFiles.guide.length" class="selected-file-list">
              <div v-for="(file, index) in formFiles.guide" :key="`${file.name}-${index}`" class="selected-file">
                <span>文件</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                <button type="button" @click="removeSectionFile('guide', index)">移除</button>
              </div>
            </div>
          </div>

          <div class="upload-section animation-upload">
            <div class="upload-section-head">
              <div><strong>可视化演示</strong><small>每段上传一个独立 HTML，案例页会直接运行预览，不显示源码</small></div>
              <button type="button" class="btn secondary" @click="addAnimationSegment">＋ 添加问题章节</button>
            </div>
            <div v-for="(segment, index) in animationSegments" :key="segment.id" class="animation-segment">
              <div class="segment-head">
                <div class="segment-index">{{ String(index + 1).padStart(2, '0') }}</div>
                <input v-model="segment.label" :aria-label="`第 ${index + 1} 段标题`" placeholder="全局分析 / 问题一" />
                <button v-if="animationSegments.length > 1" type="button" class="text-danger" @click="removeAnimationSegment(segment.id)">移除</button>
              </div>
              <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropAnimationFile($event, segment.id)">
                <input type="file" accept=".html,.htm,text/html" @change="readAnimationFile($event, segment.id)" />
                <span class="upload-icon">◇</span><span class="upload-main">{{ segment.fileName || '选择本段 HTML 文件' }}</span><span class="upload-sub">支持独立 HTML、内嵌 CSS / JavaScript</span>
              </label>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>代码</strong><small>PY / TXT / R / M / JS / TS，案例页按代码编辑器样式展示</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('code') }">{{ sectionState('code') }}</span>
            </div>
            <label class="upload-zone" @dragover.prevent @drop.prevent="dropSectionFiles($event, 'code')">
              <input type="file" multiple accept=".py,.txt,.r,.m,.js,.ts,text/plain" @change="readSectionFiles($event, 'code')" />
              <span class="upload-icon">&lt;/&gt;</span><span class="upload-main">点击选择或拖入代码文件</span><span class="upload-sub">支持同时选择多个代码文件，提交后按文件分别展示</span>
            </label>
            <div v-if="formFiles.code.length" class="selected-file-list">
              <div v-for="(file, index) in formFiles.code" :key="`${file.name}-${index}`" class="selected-file">
                <span>代码</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                <button type="button" @click="removeSectionFile('code', index)">移除</button>
              </div>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>成果</strong><small>默认提交论文；表格 / 代码 / 图片成果按需添加入口</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('result') }">{{ sectionState('result') }}</span>
            </div>

            <div v-for="cat in enabledResultCategories" :key="cat.key" class="result-category">
              <div class="result-category-head">
                <b>{{ cat.label }}</b>
                <small>{{ cat.hint }} · 单文件不超过 {{ cat.maxMB }}MB</small>
                <span class="grow"></span>
                <button
                  v-if="cat.key !== 'paper'"
                  type="button"
                  class="link-btn"
                  @click="removeResultCategory(cat.key)"
                >移除该入口</button>
              </div>
              <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropResultFiles($event, cat.key)">
                <input type="file" multiple :accept="cat.accept" @change="pickResultFiles($event, cat.key)" />
                <span class="upload-icon">▤</span>
                <span class="upload-main">点击选择或拖入{{ cat.label }}文件</span>
                <span class="upload-sub">{{ cat.hint }}，可多选；选完即上传到暂存区，提交时归入本案例</span>
              </label>
              <div v-if="resultFilesOf(cat.key).length" class="selected-file-list">
                <div v-for="file in resultFilesOf(cat.key)" :key="file.key" class="selected-file">
                  <span>{{ cat.label }}</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                  <i v-if="file.uploading" class="uploading">上传中…</i>
                  <button type="button" :disabled="file.uploading" @click="removeResultFile(file.key)">移除</button>
                </div>
              </div>
            </div>

            <div class="result-add-row">
              <button
                v-for="cat in addableResultCategories"
                :key="cat.key"
                type="button"
                class="btn secondary"
                @click="addResultCategory(cat.key)"
              >＋ 添加{{ cat.label }}入口</button>
              <span class="result-total">
                已选 {{ formFiles.result.length }} 个文件<template v-if="resultTotalSize">，合计 {{ formatBytes(resultTotalSize) }}</template>
              </span>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>复现</strong><small>单个 HTML，案例页「在平台复现一遍」会全屏运行该交互演示</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('replay') }">{{ sectionState('replay') }}</span>
            </div>
            <label class="upload-zone" @dragover.prevent @drop.prevent="dropSectionFiles($event, 'replay')">
              <input type="file" accept=".html,.htm,text/html" @change="readSectionFiles($event, 'replay')" />
              <span class="upload-icon">⟳</span><span class="upload-main">点击选择或拖入复现 HTML</span><span class="upload-sub">支持独立 HTML、内嵌 CSS / JavaScript 的完整交互复现页</span>
            </label>
            <div v-if="formFiles.replay.length" class="selected-file-list">
              <div v-for="(file, index) in formFiles.replay" :key="`${file.name}-${index}`" class="selected-file">
                <span>复现</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                <button type="button" @click="removeSectionFile('replay', index)">移除</button>
              </div>
            </div>
          </div>

          <div v-if="formError" class="notice error form-error">{{ formError }}</div>
        </div>

        <!-- 冻结在弹窗底部：滚到哪都能点保存 -->
        <div class="form-actions">
          <span class="form-tip">{{ editing ? '编辑时未重新上传的板块会保留库里原文件' : '五个板块都至少上传 1 个文件后才能创建案例' }}</span>
          <div class="grow"></div>
          <button type="button" class="btn secondary" @click="closeDialog">取消</button>
          <button class="btn primary" :disabled="saving">{{ saving ? '保存中…' : '保存案例' }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import SiteSelect from '@/components/common/SiteSelect.vue'
import {
  outsourcedCaseApi,
  type CaseDicts,
  type CaseSection,
  type OutsourcedCase,
  type ResultCategory,
} from '@/api/outsourcedCases'
import {
  loadCaseDicts,
  loadOutsourcedCases,
  outsourcedCaseState,
  reloadOutsourcedCases,
} from '@/stores/outsourcedCases'
import { useUserStore } from '@/stores/user'
import { type AnimationSegmentSeed } from '@/data/outsourcedCaseSeeds'

const router = useRouter()
const userStore = useUserStore()
const state = outsourcedCaseState()
const cases = computed(() => state.cases.value)
const loading = computed(() => state.loading.value)
const error = computed(() => state.error.value)
const isAdmin = computed(
  () =>
    userStore.user?.permissions?.includes('admin:access') ||
    userStore.user?.role?.toLowerCase().includes('admin') ||
    false,
)

/** 后端字典没取到时的兜底：与 smyy_case_dict 的初始值一致，保证表单可用 */
const FALLBACK_DICTS: CaseDicts = {
  categories: ['国赛本科', '国赛专科', '美赛MCM', '美赛ICM'],
  problemTypes: ['机理建模', '优化决策', '数据分析', '组合优化', '搜索仿真', '评价预测'],
  problemCodes: ['A', 'B', 'C', 'D', 'E', 'F'],
  yearMin: 1985,
  yearMax: new Date().getFullYear(),
}
const dicts = reactive<CaseDicts>({ ...FALLBACK_DICTS })

const sectionList: { key: CaseSection; label: string }[] = [
  { key: 'guide', label: '实训指导书' },
  { key: 'animation', label: '可视化演示' },
  { key: 'code', label: '代码' },
  { key: 'result', label: '成果' },
  { key: 'replay', label: '复现' },
]

const dialogOpen = ref(false)
const editing = ref<OutsourcedCase | null>(null)
const saving = ref(false)
const formError = ref('')
const flash = ref('')
const pinBusy = ref('')
const yearError = ref('')
const dictError = reactive({ category: '', problemType: '' })
const manual = reactive({ category: false, problemType: false })

type UploadFile = { name: string; text: string; size: number }
type UploadSection = Exclude<CaseSection, 'animation' | 'result'>

/**
 * 成果分类定义（2026-10-23）。
 *
 * 与后端 SmyyCaseAssetService 的 ALLOWED_EXTENSIONS / MAX_BYTES 严格对应；
 * 论文常开，表格 / 代码 / 图片按需添加。单文件上限：表格 50MB，其余 30MB。
 */
interface ResultCategoryDef {
  key: ResultCategory
  label: string
  hint: string
  exts: string[]
  accept: string
  maxMB: number
}

const RESULT_CATEGORY_DEFS: ResultCategoryDef[] = [
  {
    key: 'paper',
    label: '论文',
    hint: 'PDF / HTML / TXT / Markdown / Word',
    exts: ['pdf', 'html', 'htm', 'txt', 'md', 'markdown', 'docx'],
    accept: '.pdf,.html,.htm,.txt,.md,.markdown,.docx',
    maxMB: 30,
  },
  {
    key: 'table',
    label: '表格成果',
    hint: 'Excel / CSV',
    exts: ['xlsx', 'xls', 'csv'],
    accept: '.xlsx,.xls,.csv',
    maxMB: 50,
  },
  {
    key: 'code',
    label: '代码成果',
    hint: 'PY / R / M / JS / TS / Java / IPYNB / SH',
    exts: ['py', 'r', 'm', 'js', 'ts', 'java', 'ipynb', 'sh', 'txt'],
    accept: '.py,.r,.m,.js,.ts,.java,.ipynb,.sh,.txt',
    maxMB: 30,
  },
  {
    key: 'image',
    label: '图片成果',
    hint: 'PNG / JPG / WEBP / GIF / SVG',
    exts: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'],
    accept: '.png,.jpg,.jpeg,.webp,.gif,.svg',
    maxMB: 30,
  },
]

/** 直接读成文本的扩展名；其余走二进制暂存上传。 */
const TEXT_EXTS = ['html', 'htm', 'txt', 'md', 'markdown']

/** 其他板块（指导书 / 代码 / 复现 / 演示）的单文件上限：与「单文件 30MB」一致。 */
const SECTION_MAX_MB = 30

/** 成果条目：text 用于文本类，token 用于本轮新上传的二进制，path 用于库里已有的文件。 */
interface ResultFile {
  key: string
  name: string
  size: number
  category: ResultCategory
  kind: 'text' | 'binary'
  text?: string
  token?: string
  path?: string
  url?: string
  mime?: string
  uploading?: boolean
}

const form = reactive({
  protoId: 'auto',
  title: '',
  year: String(FALLBACK_DICTS.yearMax),
  category: '',
  problemType: '',
  problemCode: '',
  pinned: false,
  sections: { guide: '', animation: '', code: '', result: '', replay: '' } as Record<CaseSection, string>,
})
const formFiles = reactive<{ guide: UploadFile[]; code: UploadFile[]; result: ResultFile[]; replay: UploadFile[] }>({
  guide: [],
  code: [],
  result: [],
  replay: [],
})
/** 已开启的成果入口，论文常开。 */
const enabledResultKeys = ref<ResultCategory[]>(['paper'])
const enabledResultCategories = computed(() =>
  RESULT_CATEGORY_DEFS.filter((cat) => enabledResultKeys.value.includes(cat.key)),
)
const addableResultCategories = computed(() =>
  RESULT_CATEGORY_DEFS.filter((cat) => !enabledResultKeys.value.includes(cat.key)),
)
const resultTotalSize = computed(() => formFiles.result.reduce((sum, file) => sum + (file.size || 0), 0))
/** 各板块数据库原值（打开编辑时记录），移除本次选择后回落到此，避免误清空已存内容 */
const originalSections = reactive<Record<UploadSection | 'result', string>>({ guide: '', code: '', result: '', replay: '' })
/** 各板块数据库是否已有内容，用于状态标签区分「已上传」与「已准备」 */
const stored = reactive<Record<UploadSection | 'result', boolean>>({ guide: false, code: false, result: false, replay: false })
const animationSegments = ref<(AnimationSegmentSeed & { id: number })[]>([
  { id: 1, key: 'global', label: '全局分析', fileName: '', html: '' },
])
let nextSegmentId = 2

/** 新建时后端分配的编号（取现有最大数字 + 1，仅用于展示与文件命名） */
const nextProtoId = computed(() => {
  let max = 0
  for (const item of cases.value) {
    const matched = /^p(\d+)$/.exec(item.protoId)
    if (matched) max = Math.max(max, Number(matched[1]))
  }
  return `p${max + 1}`
})

function flashFor(message: string) {
  flash.value = message
  window.setTimeout(() => {
    if (flash.value === message) flash.value = ''
  }, 3200)
}

async function loadDicts() {
  const remote = await loadCaseDicts()
  if (!remote) return
  dicts.categories = remote.categories?.length ? remote.categories : dicts.categories
  dicts.problemTypes = remote.problemTypes?.length ? remote.problemTypes : dicts.problemTypes
  dicts.problemCodes = remote.problemCodes?.length ? remote.problemCodes : dicts.problemCodes
  dicts.yearMin = remote.yearMin || dicts.yearMin
  dicts.yearMax = remote.yearMax || dicts.yearMax
  // 编辑态下重新判定「是否只能手动输入」：后端字典到位后，标准值应落回下拉
  if (editing.value) {
    manual.category = !!form.category && !dicts.categories.includes(form.category)
    manual.problemType = !!form.problemType && !dicts.problemTypes.includes(form.problemType)
  }
}

onMounted(async () => {
  if (!isAdmin.value) {
    void router.replace({ name: 'home' })
    return
  }
  await Promise.all([loadOutsourcedCases(true), loadDicts()])
})

function resetForm(item?: OutsourcedCase) {
  animationSegments.value = [{ id: 1, key: 'global', label: '全局分析', fileName: '', html: '' }]
  nextSegmentId = 2

  editing.value = item || null
  form.protoId = item?.protoId || 'auto'
  form.title = item?.title || ''
  form.year = item?.year || String(dicts.yearMax)
  form.category = item?.category || ''
  form.problemType = item?.problemType || ''
  form.problemCode = item?.problemCode || ''
  form.pinned = item ? !!item.pinned : false
  manual.category = !!item?.category && !dicts.categories.includes(item.category)
  manual.problemType = !!item?.problemType && !dicts.problemTypes.includes(item.problemType)
  yearError.value = ''
  dictError.category = ''
  dictError.problemType = ''

  form.sections.guide = item?.guideHtml || ''
  form.sections.animation = item?.animationHtml || ''
  form.sections.code = item?.codeText || ''
  form.sections.result = item?.resultHtml || ''
  form.sections.replay = item?.replayHtml || ''
  originalSections.guide = form.sections.guide
  originalSections.code = form.sections.code
  originalSections.result = form.sections.result
  originalSections.replay = form.sections.replay
  // 正文外置后 content 列多为 NULL，判断「已上传」必须同时看文件引用，否则编辑态会误显示「待上传」
  stored.guide = !!form.sections.guide || hasFilesJson(item?.guideFilesJson)
  stored.code = !!form.sections.code || hasFilesJson(item?.codeFilesJson)
  stored.result = !!form.sections.result || hasFilesJson(item?.resultFilesJson)
  stored.replay = !!form.sections.replay || !!item?.replayFileName
  formFiles.guide = []
  formFiles.code = []
  formFiles.replay = []
  restoreFiles(formFiles.guide, item?.guideFilesJson, item?.guideFileName, item?.guideHtml)
  restoreFiles(formFiles.code, item?.codeFilesJson, item?.codeFileName, item?.codeText)
  // 复现板块库里只存单个 HTML 文本（replayHtml），无独立列表字段，重建一个文件对象用于显示已上传文件名
  if (item?.replayHtml) {
    formFiles.replay = [{ name: item.replayFileName?.split('/').pop() || 'replay.html', text: item.replayHtml, size: item.replayHtml.length }]
  }
  restoreResultFiles(item)
  if (item?.animationSegmentsJson) {
    try {
      const parsed = JSON.parse(item.animationSegmentsJson) as AnimationSegmentSeed[]
      animationSegments.value = parsed.map((segment) => ({ ...segment, id: nextSegmentId++ }))
      form.sections.animation = animationSegments.value[0]?.html || form.sections.animation
    } catch {
      animationSegments.value = [
        { id: 1, key: 'global', label: '全局分析', fileName: item.animationFileName || '', html: form.sections.animation },
      ]
      nextSegmentId = 2
    }
  } else if (form.sections.animation) {
    animationSegments.value = [
      { id: 1, key: 'global', label: '全局分析', fileName: item?.animationFileName || '', html: form.sections.animation },
    ]
    nextSegmentId = 2
  }
  formError.value = ''
}

function backToDict(kind: 'category' | 'problemType') {
  manual[kind] = false
  dictError[kind] = ''
}

function validateYear(): boolean {
  const value = form.year.trim()
  if (!value) {
    yearError.value = '年份必填，例如 2026'
    return false
  }
  if (!/^\d{4}$/.test(value)) {
    yearError.value = '年份必须是 4 位数字，例如 2026'
    return false
  }
  const year = Number(value)
  if (year < dicts.yearMin || year > dicts.yearMax) {
    yearError.value = `年份必须在 ${dicts.yearMin} 至 ${dicts.yearMax} 之间（美赛最早 ${dicts.yearMin} 年，最晚不能超过今年），请重新输入`
    return false
  }
  yearError.value = ''
  return true
}

function validateDict(kind: 'category' | 'problemType'): boolean {
  const label = kind === 'category' ? '赛别' : '题型'
  const value = (kind === 'category' ? form.category : form.problemType).trim()
  const list = kind === 'category' ? dicts.categories : dicts.problemTypes
  const dictType = kind === 'category' ? 'CATEGORY' : 'PROBLEM_TYPE'
  if (!value) {
    dictError[kind] = `${label}必填，请从选项中选择或手动输入`
    return false
  }
  if (!list.includes(value)) {
    dictError[kind] = `${label}「${value}」不在字典表内，请从选项中选择，或先在 smyy_case_dict 增加 dict_type=${dictType} 的条目`
    return false
  }
  dictError[kind] = ''
  return true
}

function makeSegmentKey(index: number) {
  if (index === 0) return 'global'
  return `problem${index}`
}

function syncAnimationSection() {
  form.sections.animation = animationSegments.value[0]?.html || ''
}

function addAnimationSegment() {
  const index = animationSegments.value.length
  animationSegments.value.push({
    id: nextSegmentId++,
    key: makeSegmentKey(index),
    label: `问题${toChineseNumber(index)}`,
    fileName: '',
    html: '',
  })
}

function removeAnimationSegment(id: number) {
  animationSegments.value = animationSegments.value.filter((segment) => segment.id !== id)
  syncAnimationSection()
}

function toChineseNumber(value: number) {
  return ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][value] || String(value)
}

function restoreFiles(
  target: UploadFile[],
  json: string | null | undefined,
  fallbackName: string | null | undefined,
  fallbackText: string | null | undefined,
) {
  if (json) {
    try {
      const parsed = JSON.parse(json) as UploadFile[]
      if (Array.isArray(parsed)) target.push(...parsed.filter((file) => file?.name && typeof file.text === 'string'))
    } catch {
      // 旧数据格式不影响编辑
    }
  }
  if (!target.length && fallbackName && fallbackText) target.push({ name: fallbackName, text: fallbackText, size: fallbackText.length })
}

async function applySectionFiles(files: UploadFile[], section: UploadSection) {
  // 复现只认单个 HTML：多选/多拖时只取第一个，避免库里出现半截数据
  if (section === 'replay') {
    if (!files.length) return
    formFiles.replay = [files[0]]
    form.sections.replay = files[0].text
    return
  }
  formFiles[section].push(...files)
  form.sections[section] = formFiles[section][0]?.text || ''
}

/** 非成果板块的体积闸门：单文件 30MB（与后端 MAX_SECTION_CHARS 对齐）。 */
function acceptWithinSectionLimit(files: File[]): File[] {
  const limit = SECTION_MAX_MB * 1024 * 1024
  const accepted: File[] = []
  const errors: string[] = []
  for (const file of files) {
    if (file.size > limit) {
      errors.push(`「${file.name}」${formatBytes(file.size)}，超过 ${SECTION_MAX_MB}MB 上限`)
    } else {
      accepted.push(file)
    }
  }
  if (errors.length) formError.value = errors.join('；')
  return accepted
}

async function readSectionFiles(event: Event, section: UploadSection) {
  try {
    const input = event.target as HTMLInputElement
    const selected = acceptWithinSectionLimit(Array.from(input.files || []))
    input.value = ''
    await applySectionFiles(
      await Promise.all(selected.map(async (file) => ({ name: file.name, text: await file.text(), size: file.size }))),
      section,
    )
  } catch (e) {
    formError.value = e instanceof Error ? e.message : '文件读取失败'
  }
}

async function dropSectionFiles(event: DragEvent, section: UploadSection) {
  const selected = acceptWithinSectionLimit(Array.from(event.dataTransfer?.files || []))
  try {
    await applySectionFiles(
      await Promise.all(selected.map(async (file) => ({ name: file.name, text: await file.text(), size: file.size }))),
      section,
    )
  } catch (e) {
    formError.value = e instanceof Error ? e.message : '文件读取失败'
  }
}

async function applyAnimationFile(file: { name: string; text: string }, id: number) {
  const segment = animationSegments.value.find((item) => item.id === id)
  if (!segment) return
  segment.html = file.text
  segment.fileName = file.name
  syncAnimationSection()
}

async function readAnimationFile(event: Event, id: number) {
  try {
    const input = event.target as HTMLInputElement
    const selected = input.files?.[0]
    input.value = ''
    if (!selected) return
    if (!acceptWithinSectionLimit([selected]).length) return
    await applyAnimationFile({ name: selected.name, text: await selected.text() }, id)
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'HTML 文件读取失败'
  }
}

async function dropAnimationFile(event: DragEvent, id: number) {
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  if (!acceptWithinSectionLimit([file]).length) return
  try {
    await applyAnimationFile({ name: file.name, text: await file.text() }, id)
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'HTML 文件读取失败'
  }
}

function removeSectionFile(section: UploadSection, index: number) {
  formFiles[section].splice(index, 1)
  form.sections[section] = formFiles[section][0]?.text || originalSections[section]
}

/* ── 成果分类（论文 / 表格 / 代码 / 图片）──────────────────────── */

function resultDef(key: ResultCategory): ResultCategoryDef {
  return RESULT_CATEGORY_DEFS.find((cat) => cat.key === key) ?? RESULT_CATEGORY_DEFS[0]
}

function resultFilesOf(key: ResultCategory): ResultFile[] {
  return formFiles.result.filter((file) => file.category === key)
}

function newResultKey(): string {
  return `rf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function addResultCategory(key: ResultCategory) {
  if (!enabledResultKeys.value.includes(key)) enabledResultKeys.value = [...enabledResultKeys.value, key]
}

function removeResultCategory(key: ResultCategory) {
  if (key === 'paper') return
  formFiles.result = formFiles.result.filter((file) => file.category !== key)
  enabledResultKeys.value = enabledResultKeys.value.filter((item) => item !== key)
}

function removeResultFile(key: string) {
  formFiles.result = formFiles.result.filter((file) => file.key !== key)
}

/**
 * 收下一个分类的文件：
 * - HTML / TXT / MD 直接读成文本（沿用原来的 JSON 通道）；
 * - PDF / Word / Excel / 图片走二进制暂存上传，拿到 token 等提交时归位。
 */
async function ingestResultFiles(files: File[], category: ResultCategory) {
  const def = resultDef(category)
  const limit = def.maxMB * 1024 * 1024
  const errors: string[] = []
  for (const file of files) {
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    if (!def.exts.includes(ext)) {
      errors.push(`「${file.name}」不是${def.label}支持的格式（${def.hint}）`)
      continue
    }
    if (file.size > limit) {
      errors.push(`「${file.name}」${formatBytes(file.size)}，超过 ${def.label} ${def.maxMB}MB 上限`)
      continue
    }
    const isText = TEXT_EXTS.includes(ext)
    formFiles.result.push({
      key: newResultKey(),
      name: file.name,
      size: file.size,
      category,
      kind: isText ? 'text' : 'binary',
    })
    const entry = formFiles.result[formFiles.result.length - 1]
    if (isText) {
      try {
        entry.text = await file.text()
      } catch (e) {
        formFiles.result = formFiles.result.filter((item) => item.key !== entry.key)
        errors.push(`「${file.name}」读取失败`)
      }
      continue
    }
    entry.uploading = true
    try {
      const staged = await outsourcedCaseApi.uploadResultAsset(file, category)
      entry.token = staged.token
      entry.mime = staged.mime
      entry.size = staged.size || entry.size
    } catch (e) {
      formFiles.result = formFiles.result.filter((item) => item.key !== entry.key)
      errors.push(e instanceof Error ? e.message : `「${file.name}」上传失败`)
    } finally {
      entry.uploading = false
    }
  }
  formError.value = errors.join('；')
}

async function pickResultFiles(event: Event, category: ResultCategory) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files || [])
  input.value = ''
  await ingestResultFiles(selected, category)
}

async function dropResultFiles(event: DragEvent, category: ResultCategory) {
  await ingestResultFiles(Array.from(event.dataTransfer?.files || []), category)
}

/** 编辑态：把库里 resultFilesJson 还原成带分类的条目，并打开对应入口。 */
function restoreResultFiles(item?: OutsourcedCase) {
  formFiles.result = []
  const raw = item?.resultFilesJson
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Array<Record<string, unknown>>
      parsed.forEach((file, index) => {
        const name = typeof file?.name === 'string' ? file.name : ''
        if (!name) return
        const rawCategory = typeof file.category === 'string' ? file.category : 'paper'
        const category = RESULT_CATEGORY_DEFS.some((def) => def.key === rawCategory)
          ? (rawCategory as ResultCategory)
          : 'paper'
        formFiles.result.push({
          key: `stored-${index}`,
          name,
          size: Number(file.size ?? 0),
          category,
          kind: file.kind === 'binary' ? 'binary' : 'text',
          text: typeof file.text === 'string' ? file.text : undefined,
          path: typeof file.path === 'string' ? file.path : undefined,
          url: typeof file.url === 'string' ? file.url : undefined,
          mime: typeof file.mime === 'string' ? file.mime : undefined,
        })
      })
    } catch {
      // 旧数据格式忽略
    }
  }
  if (!formFiles.result.length && item?.resultHtml) {
    formFiles.result.push({
      key: 'stored-0',
      name: item.resultFileName?.split('/').pop() || 'result.html',
      size: item.resultHtml.length,
      category: 'paper',
      kind: 'text',
      text: item.resultHtml,
    })
  }
  const existing = new Set(formFiles.result.map((file) => file.category))
  enabledResultKeys.value = [
    'paper',
    ...RESULT_CATEGORY_DEFS.map((def) => def.key).filter((key) => key !== 'paper' && existing.has(key)),
  ]
  stored.result = formFiles.result.length > 0
}

/** 提交用：文本带 text，新上传的二进制带 token，库里已有的带 path（后端按形态分流）。 */
function resultFilesPayload(): string {
  return JSON.stringify(
    formFiles.result.map((file) => {
      if (file.token) {
        return { name: file.name, category: file.category, kind: file.kind, token: file.token, size: file.size, mime: file.mime }
      }
      if (file.kind === 'text' && typeof file.text === 'string') {
        return { name: file.name, category: file.category, kind: 'text', text: file.text, size: file.size }
      }
      return { name: file.name, category: file.category, kind: file.kind, path: file.path, url: file.url, size: file.size, mime: file.mime }
    }),
  )
}

function formatBytes(size: number) {
  if (!size) return '0 B'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function openNew() {
  resetForm()
  dialogOpen.value = true
}

function openEdit(item: OutsourcedCase) {
  resetForm(item)
  dialogOpen.value = true
}

function closeDialog() {
  if (!saving.value) dialogOpen.value = false
}

function goHome() {
  void router.push('/')
}

function metaLine(item: OutsourcedCase) {
  const bits = [
    item.year,
    item.category,
    item.problemType,
    item.problemCode ? `题号 ${item.problemCode}` : '',
  ].filter(Boolean)
  return `${bits.length ? bits.join(' · ') : '元数据未填写'} · v${item.version}`
}

/** 文件引用集合是否非空：正文外置后 content 列可能是 NULL，真正内容在 *FilesJson 里 */
function hasFilesJson(json: string | null | undefined): boolean {
  if (!json) return false
  try {
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) && parsed.length > 0
  } catch {
    return false
  }
}

/** 板块是否有内容：内联正文优先，其次看文件引用（含成果的文件集合） */
function sectionValue(item: OutsourcedCase, section: CaseSection) {
  const inlineOrFiles = (inline?: string | null, filesJson?: string | null) =>
    inline || (hasFilesJson(filesJson) ? 'files' : null)
  switch (section) {
    case 'guide':
      return inlineOrFiles(item.guideHtml, item.guideFilesJson)
    case 'animation':
      return inlineOrFiles(item.animationHtml, item.animationSegmentsJson)
    case 'code':
      return inlineOrFiles(item.codeText, item.codeFilesJson)
    case 'result':
      return inlineOrFiles(item.resultHtml, item.resultFilesJson)
    case 'replay':
      return item.replayHtml || item.replayFileName || null
  }
}

function statusText(status: string) {
  return status === 'PUBLISHED' ? '已发布' : status === 'BLANK' ? '空白' : '草稿'
}

/** 板块上传状态：本次新选文件→已准备；数据库已有内容→已上传；都没有→待上传 */
function sectionState(section: UploadSection | 'result'): string {
  if (section === 'result') {
    if (formFiles.result.length) return '已准备'
    return stored.result ? '已上传' : '待上传'
  }
  if (formFiles[section].length) return '已准备'
  if (stored[section]) return '已上传'
  return '待上传'
}

function sectionReady(section: UploadSection | 'result'): boolean {
  if (section === 'result') return formFiles.result.length > 0 || stored.result
  return formFiles[section].length > 0 || stored[section]
}

/** 新建案例的完整性闸门：五个板块都要有内容（对应后端 requireAllSections） */
function missingSections(): string[] {
  const missing: string[] = []
  if (!formFiles.guide.length && !stored.guide) missing.push('实训指导书')
  if (!animationSegments.value.some((segment) => (segment.html || '').trim())) missing.push('可视化演示')
  if (!formFiles.code.length && !stored.code) missing.push('代码')
  if (!formFiles.result.length && !stored.result) missing.push('成果')
  if (!formFiles.replay.length && !stored.replay) missing.push('复现')
  return missing
}

function slugPreview() {
  return (
    form.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'case'
  )
}

/** 标签不再手填：由 年份 + 赛别 + 题号 自动拼（与存量 '2026国赛C题' 同形） */
function composeTag(): string | null {
  const year = form.year.trim()
  const category = form.category.trim()
  const prefix = category.startsWith('美赛') ? '美赛' : category.startsWith('国赛') ? '国赛' : category
  const code = form.problemCode ? `${form.problemCode}题` : ''
  const tag = `${year}${prefix}${code}`.trim()
  return tag || null
}

function sortCases(list: OutsourcedCase[]) {
  const seq = (protoId: string) => {
    const matched = /^p(\d+)$/.exec(protoId)
    return matched ? Number(matched[1]) : Number.MAX_SAFE_INTEGER
  }
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || seq(a.protoId) - seq(b.protoId))
}

async function togglePin(item: OutsourcedCase) {
  if (pinBusy.value) return
  // 原来这里静默 return，点了完全没反应也无提示；权限不足要说清楚
  if (!isAdmin.value) {
    state.error.value = '当前账号没有管理员权限，无法修改置顶状态'
    return
  }
  pinBusy.value = item.protoId
  state.error.value = ''
  try {
    const updated = await outsourcedCaseApi.pin(item.protoId, !item.pinned)
    state.cases.value = sortCases(
      state.cases.value.map((row) => (row.protoId === updated.protoId ? { ...row, pinned: updated.pinned } : row)),
    )
    flashFor(updated.pinned ? `「${item.title}」已置顶到首页轮播` : `「${item.title}」已取消置顶`)
  } catch (e) {
    // alert 在部分内嵌场景会被拦，同时写到页面顶部红条，避免再次「点了没反应」
    const message = e instanceof Error ? e.message : '置顶操作失败'
    state.error.value = `置顶失败：${message}`
    window.alert(message)
  } finally {
    pinBusy.value = ''
  }
}

async function submit() {
  if (!isAdmin.value) {
    formError.value = '当前账号没有管理员权限'
    return
  }
  formError.value = ''
  const problems: string[] = []
  if (!form.title.trim()) problems.push('案例名称不能为空')
  if (!validateYear()) problems.push(yearError.value)
  if (!validateDict('category')) problems.push(dictError.category)
  if (!validateDict('problemType')) problems.push(dictError.problemType)
  if (!editing.value) {
    const missing = missingSections()
    if (missing.length) problems.push(`${missing.join('、')}还没有上传文件（五个板块都提交后才能创建案例）`)
  }
  if (formFiles.result.some((file) => file.uploading)) {
    problems.push('成果文件还在上传中，请等上传完成后再保存')
  }
  if (formFiles.result.some((file) => !file.token && !file.path && file.kind === 'binary')) {
    problems.push('有成果文件没有上传成功，请移除后重新选择')
  }
  if (problems.length) {
    formError.value = problems.join('；')
    return
  }

  saving.value = true
  try {
    syncAnimationSection()
    const namePrefix = editing.value ? form.protoId : nextProtoId.value
    const version = (editing.value?.version || 0) + 1
    const slug = slugPreview()
    const animationSegmentsJson = JSON.stringify(
      animationSegments.value.map((segment, index) => ({
        key: segment.key,
        label: segment.label,
        fileName: segment.fileName
          ? `${namePrefix}_${slug}_animation_${segment.key || `seg${index + 1}`}_v${version}.html`
          : '',
        html: segment.html,
      })),
    )
    const filesPayload = (section: UploadSection) =>
      JSON.stringify(
        formFiles[section].map((file, index) => ({
          ...file,
          name: `${namePrefix}_${slug}_${section}_${String(index + 1).padStart(2, '0')}_v${version}.${
            file.name.split('.').pop() || (section === 'code' ? 'py' : 'html')
          }`,
        })),
      )

    await outsourcedCaseApi.upsert({
      protoId: editing.value ? form.protoId : 'auto',
      title: form.title.trim(),
      tag: composeTag(),
      year: form.year.trim(),
      category: form.category.trim(),
      problemType: form.problemType.trim(),
      problemCode: form.problemCode || null,
      summary: editing.value?.summary ?? null,
      pinned: form.pinned,
      sections: {
        animation: form.sections.animation || null,
        animationSegments: animationSegmentsJson,
        guideFiles: filesPayload('guide'),
        codeFiles: filesPayload('code'),
        resultFiles: resultFilesPayload(),
        guide: form.sections.guide || null,
        code: form.sections.code || null,
        // 成果正文改由 resultFiles 承载（分类 + 二进制），不再写单个 result 文件
        result: null,
        replay: form.sections.replay || null,
      },
    })
    const created = !editing.value
    await reloadOutsourcedCases(true)
    dialogOpen.value = false
    flashFor(created ? '案例已创建，已同步到首页案例库' : '案例已更新')
  } catch (e) {
    formError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function removeCase(item: OutsourcedCase) {
  if (!isAdmin.value) return
  const ok = window.confirm(
    `确认删除「${item.title}」？\n会同时删除数据库记录（含 entries 子表）与 public/cases/${item.protoId} 下的全部文件，不可恢复。`,
  )
  if (!ok) return
  try {
    await outsourcedCaseApi.remove(item.protoId)
    await reloadOutsourcedCases(true)
    if (state.cases.value.some((row) => row.protoId === item.protoId)) {
      throw new Error('后端返回成功，但该案例仍在列表中；请检查 agents-backend-smyy 日志')
    }
    flashFor(`案例「${item.title}」已删除（数据库与本地文件）`)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}
</script>

<style scoped>
.case-admin {
  min-height: 100vh;
  background:
    radial-gradient(circle at top left, rgba(18, 165, 148, 0.12), transparent 34%),
    linear-gradient(180deg, #f7fbfb 0%, #eef5f4 100%);
  color: #15333a;
  padding: 42px clamp(20px, 5vw, 72px);
  font-family: Inter, "Microsoft YaHei", sans-serif;
}
.case-admin-head {
  max-width: 1200px;
  margin: 0 auto 30px;
  display: flex;
  justify-content: space-between;
  gap: 24px;
  align-items: flex-end;
}
.eyebrow {
  font-size: 11px;
  letter-spacing: .14em;
  color: #0f9f91;
  font-weight: 800;
}
.case-admin h1 {
  margin: 8px 0;
  font-size: 34px;
  color: #102f36;
}
.case-admin-head p {
  margin: 0;
  color: #647b83;
}
.head-actions,
.card-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.btn {
  border: 1px solid #cddddd;
  border-radius: 10px;
  padding: 10px 16px;
  background: #ffffff;
  color: #25464d;
  cursor: pointer;
  font-weight: 800;
  box-shadow: 0 6px 16px rgba(18, 50, 56, .06);
}
.btn.primary {
  background: #12a594;
  border-color: #12a594;
  color: #ffffff;
}
.btn.primary:disabled {
  opacity: .62;
  cursor: not-allowed;
}
.btn.secondary:hover {
  border-color: #12a594;
  color: #0b887b;
}
.btn:disabled {
  opacity: .6;
  cursor: not-allowed;
}
.case-grid {
  max-width: 1200px;
  margin: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}
.case-card {
  background: rgba(255, 255, 255, .92);
  border: 1px solid #d9e8e7;
  border-radius: 16px;
  padding: 20px;
  box-shadow: 0 14px 32px rgba(28, 67, 72, .08);
}
.case-card.is-pinned {
  border-color: #9ed5ce;
  box-shadow: 0 14px 32px rgba(18, 165, 148, .14);
}
.case-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.card-flags {
  display: flex;
  gap: 6px;
  align-items: center;
}
.case-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #0f8f83;
  font-size: 12px;
  font-weight: 800;
}
.pin-flag {
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 99px;
  background: #12a594;
  color: #fff;
  font-weight: 800;
}
.status {
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 99px;
  background: #dcf8f1;
  color: #08796f;
  font-weight: 800;
}
.status.blank {
  background: #fff5d6;
  color: #9b6500;
}
.status.draft {
  background: #eee7ff;
  color: #6550ad;
}
.case-card h2 {
  font-size: 19px;
  margin: 18px 0 8px;
  color: #163940;
}
.meta {
  color: #70868d;
  font-size: 13px;
}
.section-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 18px 0;
}
.section-chips span {
  font-size: 11px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #e1f7f2;
  color: #08796f;
  font-weight: 700;
}
.section-chips span.empty {
  background: #eef2f3;
  color: #809098;
}
.text-danger {
  border: 0;
  background: transparent;
  color: #d84f5b;
  cursor: pointer;
  font-weight: 800;
}
.empty {
  grid-column: 1 / -1;
  padding: 60px;
  text-align: center;
  color: #83969d;
  background: rgba(255, 255, 255, .78);
  border: 1px dashed #ccdcdb;
  border-radius: 16px;
}
.notice {
  max-width: 1200px;
  margin: 0 auto 18px;
  padding: 12px 15px;
  border-radius: 10px;
  border: 1px solid transparent;
}
.notice.error {
  background: #fff0f2;
  color: #b9303e;
  border-color: #ffd1d8;
}
.notice.warn {
  background: #fff8e5;
  color: #8b6518;
  border-color: #f7df9f;
}
.notice.ok {
  background: #e6f9f3;
  color: #0a7a6e;
  border-color: #b6e9dc;
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 38, 43, .42);
  display: grid;
  place-items: center;
  padding: 24px;
  z-index: 50;
  backdrop-filter: blur(6px);
}
.case-form {
  width: min(980px, 96vw);
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
  border: 1px solid #d9e8e7;
  border-radius: 20px;
  box-shadow: 0 24px 80px rgba(17, 50, 56, .22);
}
.form-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 22px 24px 14px;
  flex: none;
}
.form-head h2 {
  margin: 8px 0 0;
  color: #173940;
}
.close {
  border: 0;
  background: #f2f7f7;
  color: #547078;
  border-radius: 10px;
  width: 36px;
  height: 36px;
  font-size: 24px;
  cursor: pointer;
}
.form-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px 24px 8px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin: 8px 0 18px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: #34565e;
  font-size: 13px;
  font-weight: 800;
  min-width: 0;
}
.field-label {
  display: block;
}
.case-form input,
.case-form select,
.case-form textarea {
  background: #fbfefe;
  border: 1px solid #cfe0df;
  border-radius: 10px;
  color: #15333a;
  padding: 10px 12px;
  font: inherit;
  font-weight: 600;
  outline: none;
  width: 100%;
}
.case-form input:focus,
.case-form select:focus,
.case-form textarea:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgba(18, 165, 148, .14);
}
.case-form input.invalid {
  border-color: #e08b94;
  background: #fff8f9;
}
.case-form input.invalid:focus {
  border-color: #d84f5b;
  box-shadow: 0 0 0 3px rgba(216, 79, 91, .12);
}
.static-field {
  padding: 10px 12px;
  border: 1px dashed #9ed5ce;
  border-radius: 10px;
  background: #f4fbfa;
  color: #08796f;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  font-weight: 800;
}
.static-field.muted {
  color: #0b887b;
}
.hint {
  color: #7f959b;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.5;
}
.err {
  color: #c0392f;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.5;
}
.manual-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.manual-row input {
  flex: 1;
  min-width: 0;
}
.link-btn {
  flex: none;
  border: 0;
  background: transparent;
  color: #0b887b;
  font-weight: 800;
  font-size: 12px;
  cursor: pointer;
  padding: 6px 2px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.pin-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  margin-bottom: 18px;
  border: 1px solid #dbe9e8;
  border-radius: 14px;
  background: #fbfefe;
}
.pin-row.on {
  border-color: #9ed5ce;
  background: #f3fbf9;
}
.switch {
  flex: none;
  width: 46px;
  height: 26px;
  border-radius: 999px;
  border: 1px solid #cddddd;
  background: #eef2f3;
  padding: 2px;
  cursor: pointer;
  display: flex;
  align-items: center;
  transition: background .16s ease, border-color .16s ease;
}
.switch i {
  display: block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(20, 50, 55, .22);
  transition: transform .16s ease;
}
.switch.on {
  background: #12a594;
  border-color: #12a594;
  justify-content: flex-end;
}
.pin-text b {
  display: block;
  color: #173940;
  font-size: 14px;
}
.pin-text small {
  display: block;
  margin-top: 3px;
  color: #789096;
  font-size: 12px;
  font-weight: 500;
}
.upload-section {
  margin-top: 18px;
  padding: 16px;
  border: 1px solid #dbe9e8;
  border-radius: 16px;
  background: #fbfefe;
}
.upload-section-head,
.segment-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.upload-section-head strong {
  display: block;
  color: #173940;
  font-size: 15px;
}
.upload-section-head small {
  display: block;
  margin-top: 4px;
  color: #789096;
  font-size: 12px;
  font-weight: 500;
}
.upload-state {
  flex: none;
  border-radius: 999px;
  padding: 5px 10px;
  background: #eef2f3;
  color: #7d8e94;
  font-size: 12px;
  font-weight: 800;
}
.upload-state.ready {
  background: #ddf8f1;
  color: #08796f;
}
.upload-zone {
  position: relative;
  min-height: 96px;
  border: 1px dashed #9ed5ce;
  border-radius: 14px;
  background: linear-gradient(180deg, #f7fdfc, #edf8f6);
  display: grid;
  place-items: center;
  gap: 4px;
  padding: 18px;
  text-align: center;
  cursor: pointer;
}
.upload-zone.compact {
  min-height: 78px;
  margin-bottom: 10px;
}
.upload-zone:hover {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgba(18, 165, 148, .1);
}
.upload-zone input[type="file"] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.upload-icon {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: #12a594;
  color: #fff;
  font-weight: 900;
}
.upload-main {
  color: #213f46;
  font-weight: 900;
}
.upload-sub {
  color: #789096;
  font-size: 12px;
}
.selected-file {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 10px 0;
  padding: 9px 11px;
  border-radius: 10px;
  background: #f1f8f7;
  color: #49666d;
  font-size: 12px;
}
.selected-file b {
  color: #0f8f83;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow-wrap: anywhere;
}
.selected-file em {
  color: #82949a;
  font-style: normal;
  white-space: nowrap;
}
.selected-file-list {
  display: grid;
  gap: 6px;
  margin-top: 10px;
}
.selected-file button {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: #d84f5b;
  cursor: pointer;
  font-weight: 800;
}
.selected-file button:disabled {
  color: #b9c6c9;
  cursor: progress;
}
.selected-file .uploading {
  color: #0f8f83;
  font-style: normal;
  font-weight: 700;
  white-space: nowrap;
}
/* 成果分类：论文 / 表格 / 代码 / 图片 */
.result-category {
  margin-top: 12px;
  padding: 12px 14px;
  border: 1px solid #d9e8e7;
  border-radius: 14px;
  background: #ffffff;
}
.result-category-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 8px;
}
.result-category-head b {
  color: #0f7d72;
  font-size: 13px;
}
.result-category-head small {
  color: #789096;
  font-size: 12px;
}
.result-category-head .grow {
  flex: 1;
}
.result-add-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
.result-total {
  margin-left: auto;
  color: #789096;
  font-size: 12px;
}
.animation-segment {
  margin-top: 12px;
  padding: 14px;
  border: 1px solid #d9e8e7;
  border-radius: 14px;
  background: #ffffff;
}
.segment-index {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: #e1f7f2;
  color: #08796f;
  font-weight: 900;
  flex: none;
}
.segment-head input {
  flex: 1;
}
.form-error {
  max-width: none;
  margin: 4px 0 12px;
}
.form-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 24px;
  border-top: 1px solid #e2eeed;
  background: #ffffff;
  box-shadow: 0 -8px 20px rgba(17, 50, 56, .06);
}
.form-tip {
  color: #8095a0;
  font-size: 12px;
  font-weight: 500;
}
.grow {
  flex: 1;
}
@media (max-width: 760px) {
  .case-admin-head {
    align-items: flex-start;
    flex-direction: column;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
  .head-actions {
    flex-wrap: wrap;
  }
  .form-tip {
    display: none;
  }
}
</style>
