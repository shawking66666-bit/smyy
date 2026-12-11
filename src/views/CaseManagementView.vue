<template>
  <div class="case-admin">
    <!-- 与站点其他页面一致：顶部主菜单，案例管理为高亮项 -->
    <SiteNav active="case-admin" />

    <div class="case-admin-head">
      <div>
        <div class="eyebrow">OUTSOURCED CASE LIBRARY</div>
        <h1>案例管理</h1>
        <p>管理用于对外展示的完整案例，与智能体运行结果库隔离。</p>
      </div>
      <div class="head-actions">
        <button v-if="canOrAdmin(PERM.CASE_CREATE)" class="btn primary" @click="openNew">提交案例</button>
      </div>
    </div>

    <div v-if="flash" class="notice ok">{{ flash }}</div>
    <div v-if="error" class="notice error">{{ error }}</div>
    <div v-if="!canManage" class="notice warn">
      当前账号只能查看案例：提交 / 编辑 / 删除 / 置顶需要对应的权限码（case:create、case:update、case:delete、case:pin）。
    </div>

    <section class="visibility-bar" aria-label="首页展示与类型控制">
      <div class="visibility-head">
        <div>
          <div class="vis-title">首页展示控制</div>
          <p class="vis-stats">
            共 {{ visibilityCounts.total }} 个案例 · 首页展示 {{ visibilityCounts.visible }} 个 · 已隐藏 {{ visibilityCounts.hidden }} 个
            <template v-if="hasActiveFilter"> · 当前筛选 {{ filteredCases.length }} 个</template>
          </p>
        </div>
        <div v-if="canOrAdmin(PERM.CASE_UPDATE)" class="visibility-batch-actions">
          <button
            type="button"
            class="btn secondary"
            :disabled="batchVisibilityBusy || !!visibilityBusy || !filteredCases.length"
            @click="batchToggleFiltered(true)"
          >
            {{ batchVisibilityBusy ? '处理中…' : `批量开启展示 (${filteredCases.length})` }}
          </button>
          <button
            type="button"
            class="btn secondary"
            :disabled="batchVisibilityBusy || !!visibilityBusy || !filteredCases.length"
            @click="batchToggleFiltered(false)"
          >
            {{ batchVisibilityBusy ? '处理中…' : `批量隐藏 (${filteredCases.length})` }}
          </button>
        </div>
      </div>

      <div class="visibility-filters">
        <div class="vis-pills" role="group" aria-label="展示状态筛选">
          <button
            type="button"
            class="vis-pill"
            :class="{ on: filterVisibility === 'all' }"
            @click="filterVisibility = 'all'"
          >
            全部 ({{ visibilityCounts.total }})
          </button>
          <button
            type="button"
            class="vis-pill"
            :class="{ on: filterVisibility === 'visible' }"
            @click="filterVisibility = 'visible'"
          >
            展示中 ({{ visibilityCounts.visible }})
          </button>
          <button
            type="button"
            class="vis-pill"
            :class="{ on: filterVisibility === 'hidden' }"
            @click="filterVisibility = 'hidden'"
          >
            已隐藏 ({{ visibilityCounts.hidden }})
          </button>
        </div>
        <label class="admin-filter-search">
          <span>案例名称</span>
          <input
            v-model.trim="filterTitle"
            type="search"
            placeholder="输入案例名称查询"
            aria-label="按案例名称查询"
          />
        </label>
        <button v-if="hasActiveFilter" type="button" class="link-btn" @click="resetAdminFilters">重置筛选</button>
      </div>

      <div class="admin-filter-rows" aria-label="案例条件筛选">
        <div class="admin-filter-row">
          <span class="lbl">赛别</span>
          <div class="opts">
            <button type="button" class="admin-filter-chip" :class="{ on: !filterCategory }" @click="filterCategory = ''">全部</button>
            <button
              v-for="option in filterCategories"
              :key="option"
              type="button"
              class="admin-filter-chip"
              :class="{ on: filterCategory === option }"
              @click="filterCategory = option"
            >{{ option }}</button>
          </div>
        </div>
        <div class="admin-filter-row">
          <span class="lbl">题型</span>
          <div class="opts">
            <button type="button" class="admin-filter-chip" :class="{ on: !filterProblemType }" @click="filterProblemType = ''">全部</button>
            <button
              v-for="option in filterProblemTypes"
              :key="option"
              type="button"
              class="admin-filter-chip"
              :class="{ on: filterProblemType === option }"
              @click="filterProblemType = option"
            >{{ option }}</button>
          </div>
        </div>
        <div class="admin-filter-row">
          <span class="lbl">年份</span>
          <div class="opts">
            <button type="button" class="admin-filter-chip" :class="{ on: !filterYear }" @click="filterYear = ''">全部</button>
            <button
              v-for="option in filterYears"
              :key="option"
              type="button"
              class="admin-filter-chip"
              :class="{ on: filterYear === option }"
              @click="filterYear = option"
            >{{ option }}</button>
          </div>
        </div>
      </div>

      <div v-if="groupSummaries.length" class="visibility-groups">
        <div class="vis-group-tabs" role="group" aria-label="按类型批量开关">
          <button
            type="button"
            class="vis-group-tab"
            :class="{ on: batchGroupField === 'category' }"
            @click="batchGroupField = 'category'"
          >
            按赛别开关
          </button>
          <button
            type="button"
            class="vis-group-tab"
            :class="{ on: batchGroupField === 'problemType' }"
            @click="batchGroupField = 'problemType'"
          >
            按题型开关
          </button>
        </div>
        <div class="vis-group-list">
          <button
            v-for="group in groupSummaries"
            :key="group.label"
            type="button"
            class="group-toggle"
            :class="{ all: group.allVisible, partial: group.visibleCount > 0 && !group.allVisible }"
            :disabled="!canOrAdmin(PERM.CASE_UPDATE) || batchVisibilityBusy || !!visibilityBusy"
            :title="canOrAdmin(PERM.CASE_UPDATE) ? `点击切换「${group.label}」全部案例首页展示状态` : '需要 case:update 权限'"
            @click="toggleGroupVisibility(group)"
          >
            <span class="mini-switch" :class="{ on: group.allVisible, partial: group.visibleCount > 0 && !group.allVisible }"><i></i></span>
            <span class="group-name">{{ group.label }}</span>
            <span class="group-count">{{ group.visibleCount }}/{{ group.total }}</span>
          </button>
        </div>
      </div>
    </section>

    <div class="case-grid">
      <article
        v-for="item in pageItems"
        :key="item.protoId"
        class="case-card"
        :class="{ 'is-pinned': item.pinned, 'is-hidden': !isCaseVisible(item) }"
      >
        <div class="case-card-cover">
          <img
            v-if="caseCoverOf(item) && !brokenCovers.has(item.protoId)"
            :key="caseCoverOf(item)"
            :src="coverThumbnail(caseCoverOf(item)).src"
            :srcset="coverThumbnail(caseCoverOf(item)).srcset"
            :alt="`${item.title} 封面`"
            loading="lazy"
            decoding="async"
            @load="($event.target as HTMLImageElement).classList.add('is-loaded')"
            @error="onCardCoverError($event, item)"
          />
          <div v-else class="cover-empty">无封面</div>
          <span v-if="!item.coverImage && caseCoverOf(item)" class="cover-badge">内置封面</span>
        </div>
        <div class="case-card-top">
          <span class="case-id">{{ item.protoId }}</span>
          <span class="card-flags">
            <span class="vis-flag" :class="{ hidden: !isCaseVisible(item) }">{{ isCaseVisible(item) ? '首页展示' : '已隐藏' }}</span>
            <span v-if="item.pinned" class="pin-flag">置顶</span>
            <span class="status" :class="item.status.toLowerCase()">{{ statusText(item.status) }}</span>
          </span>
        </div>
        <h2 :title="item.title">{{ item.title }}</h2>
        <p class="meta">{{ metaLine(item) }}</p>
        <p class="summary" :class="{ missing: !item.summary }">
          {{ item.summary || '未填写简介 —— 编辑案例补上，首页卡片会显示这句' }}
        </p>
        <div class="section-chips">
          <span v-for="section in orderedSections(item)" :key="section.key" :class="caseSectionState(item, section.key)">
            {{ section.label }} {{ caseSectionStateText(item, section.key) }}
          </span>
        </div>
        <div class="card-actions">
          <button
            v-if="canOrAdmin(PERM.CASE_UPDATE)"
            type="button"
            class="card-vis-toggle"
            :class="{ on: isCaseVisible(item) }"
            role="switch"
            :aria-checked="isCaseVisible(item)"
            :aria-label="`切换「${item.title}」首页展示`"
            :disabled="!!visibilityBusy || batchVisibilityBusy"
            @click="toggleVisibility(item)"
          >
            <span class="switch small" :class="{ on: isCaseVisible(item) }"><i></i></span>
            <span>{{ visibilityBusy === item.protoId ? '处理中…' : isCaseVisible(item) ? '首页展示' : '已隐藏' }}</span>
          </button>
          <button
            v-if="canOrAdmin(PERM.CASE_PIN)"
            class="btn secondary"
            :disabled="!!pinBusy"
            @click="togglePin(item)"
          >
            {{ pinBusy === item.protoId ? '处理中…' : item.pinned ? '取消置顶' : '置顶到轮播' }}
          </button>
          <button v-if="canOrAdmin(PERM.CASE_UPDATE)" class="btn secondary" @click="openEdit(item)">编辑/替换</button>
          <button v-if="canOrAdmin(PERM.CASE_DELETE)" class="text-danger" @click="removeCase(item)">删除</button>
        </div>
      </article>
      <div v-if="!cases.length && !loading" class="empty">暂无外包案例。</div>
      <div v-else-if="!sortedCases.length && !loading" class="empty">当前筛选条件下没有匹配的案例。</div>
    </div>

    <nav v-if="totalPages > 1" class="case-pager">
      <button class="btn secondary" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
      <span class="pager-info">
        第 {{ page }} / {{ totalPages }} 页 · 共 {{ sortedCases.length }} 条（每页 {{ PAGE_SIZE }} 条）
      </span>
      <button class="btn secondary" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
    </nav>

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
              <input
                ref="titleInputRef"
                v-model.trim="form.title"
                required
                placeholder="例如：SEM 广告投放策略优化"
                @compositionstart="titleComposing = true"
                @compositionend="onTitleCompositionEnd"
                @input="onTitleInput"
              />
            </label>

            <label class="field span-2">
              <span class="field-label">简介 <em class="required">必填</em></span>
              <textarea
                v-model="form.summary"
                rows="3"
                maxlength="500"
                placeholder="一两句话说明这道题要解决什么，会显示在首页案例卡片上"
              ></textarea>
              <small class="hint">
                首页每张案例卡片都显示这句简介，之前没有这个输入框，库里 11 条案例全是空的 —— 现在已经补全存量。
                还可以输入 {{ 500 - form.summary.length }} 字
              </small>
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
              <div v-if="manual.problemCode" class="manual-row">
                <input
                  v-model.trim="form.problemCode"
                  maxlength="8"
                  placeholder="例如：G"
                  :class="{ invalid: !!dictError.problemCode }"
                  @blur="validateProblemCode"
                />
                <button type="button" class="link-btn" @click="backToDict('problemCode')">从选项选</button>
              </div>
              <SiteSelect
                v-else
                v-model="form.problemCode"
                :options="dicts.problemCodes"
                placeholder="不选择题号"
                allow-empty
                empty-label="不选择题号"
                allow-custom
                custom-label="手动输入题号"
                :removable="canOrAdmin(PERM.CASE_DICT_UPDATE)"
                @remove="removeDict('PROBLEM_CODE', $event)"
                @custom="manual.problemCode = true"
              />
              <small v-if="dictError.problemCode" class="err">{{ dictError.problemCode }}</small>
              <small v-else class="hint">选填，可从选项选择或手动输入，保存案例成功后自动加入选项</small>
            </div>

            <div class="field">
              <span class="field-label">赛别</span>
              <div v-if="manual.category" class="manual-row">
                <input
                  v-model.trim="categorySelection"
                  maxlength="80"
                  placeholder="例如：国赛"
                  :class="{ invalid: !!dictError.category }"
                  @blur="validateCategory"
                />
                <button type="button" class="link-btn" @click="backToDict('category')">从选项选</button>
              </div>
              <SiteSelect
                v-else
                v-model="categorySelection"
                :options="categoryOptions"
                placeholder="选择赛别"
                allow-custom
                custom-label="手动输入赛别"
                :removable="canOrAdmin(PERM.CASE_DICT_UPDATE)"
                @remove="removeDict('CATEGORY', $event)"
                @custom="manual.category = true"
              />
              <small v-if="dictError.category" class="err">{{ dictError.category }}</small>
              <small v-else class="hint">可从选项选择，也可手动输入其他赛别，保存案例成功后自动加入选项</small>
            </div>
            <div class="field">
              <span class="field-label">主题型</span>
              <div v-if="manual.problemType" class="manual-row">
                <input
                  v-model.trim="form.problemType"
                  maxlength="40"
                  placeholder="例如：优化决策"
                  :class="{ invalid: !!dictError.problemType }"
                  @blur="validateProblemType"
                />
                <button type="button" class="link-btn" @click="backToDict('problemType')">从选项选</button>
              </div>
              <SiteSelect
                v-else
                v-model="form.problemType"
                :options="dicts.problemTypes"
                placeholder="选择一个主题型"
                allow-custom
                custom-label="手动输入题型"
                :removable="canOrAdmin(PERM.CASE_DICT_UPDATE)"
                @remove="removeDict('PROBLEM_TYPE', $event)"
                @custom="manual.problemType = true"
              />
              <small v-if="dictError.problemType" class="err">{{ dictError.problemType }}</small>
              <small v-else class="hint">按整道题的核心目标选择或手动输入主题型，保存案例成功后自动加入选项</small>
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

          <div class="pin-row" :class="{ on: form.visible }">
            <button
              type="button"
              class="switch"
              :class="{ on: form.visible }"
              role="switch"
              :aria-checked="form.visible"
              aria-label="首页对外展示"
              @click="form.visible = !form.visible"
            >
              <i></i>
            </button>
            <div class="pin-text">
              <b>首页对外展示</b>
              <small>{{ form.visible ? '会在首页（轮播或全部赛题）中展示' : '仅在首页隐藏，不出现在轮播和全部赛题中；通过详情直链仍可访问' }}</small>
            </div>
          </div>

          <div class="cover-section">
            <div class="cover-preview">
              <Transition name="cover-fade">
                <img
                  v-if="coverPreview && !coverBroken"
                  :key="coverPreview"
                  :src="coverPreview"
                  alt="案例封面预览"
                  @error="coverBroken = true"
                />
                <div v-else class="cover-empty">暂无封面</div>
              </Transition>
              <Transition name="cover-fade">
                <span v-if="coverPreview && !form.coverImage" class="cover-badge">内置封面</span>
              </Transition>
            </div>
            <div class="cover-info">
              <strong>首页封面</strong>
              <small>上传本地图片，或按题目重新生成首页卡片封面</small>
              <p v-if="coverPreview && !form.coverImage" class="hint ok-hint">
                当前显示的是内置封面，上传或生成后会换成新图。
              </p>
              <div class="cover-actions">
                <label v-if="canOrAdmin(PERM.CASE_COVER_UPLOAD)" class="btn secondary" :class="{ disabled: coverBusy || coverGenBusy }">
                  {{ coverBusy ? '上传中…' : '上传图片' }}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" :disabled="coverBusy || coverGenBusy" hidden @change="pickCover" />
                </label>
                <button
                  v-if="canOrAdmin(PERM.CASE_COVER_GENERATE)"
                  type="button"
                  class="btn secondary"
                  :disabled="coverGenBusy || coverBusy || !editing || !coverModel.checked || !coverModel.available"
                  @click="regenerateCover"
                >
                  {{ coverGenBusy ? '预览图生成中…' : '重新生成封面' }}
                </button>
              </div>
              <p v-if="coverError" class="err">{{ coverError }}</p>
              <p v-else-if="!editing" class="hint">新案例要先保存一次才能上传或生成封面（封面落在 <code>&lt;编号&gt;/cover/</code>）。</p>
              <p v-else-if="!coverGenBusy && coverModel.checked && !coverModel.available && canOrAdmin(PERM.CASE_COVER_GENERATE)" class="hint">{{ coverModel.hint }}</p>
            </div>
          </div>

          <CaseVideoUpload v-model="videoFile" v-model:busy="videoBusy" v-model:error="videoError" :disabled="saving" />

          <div class="upload-section">
            <div class="upload-section-head">
              <div>
                <strong>原题</strong>
                <small>上传原始赛题，支持 PDF 与 HTML</small>
              </div>
              <span class="upload-state" :class="{ ready: sectionReady('original') }">{{ sectionState('original') }}</span>
            </div>
            <label class="upload-zone" @dragover.prevent @drop.prevent="dropOriginalFiles($event)">
              <input type="file" multiple accept=".pdf,.html,.htm,application/pdf,text/html" @change="pickOriginalFiles" />
              <span class="upload-icon">◎</span>
              <span class="upload-main">点击选择或拖入原题文件</span>
            </label>
            <div v-if="formFiles.original.length" class="selected-file-list">
              <template v-for="file in formFiles.original" :key="file.key">
                <div class="selected-file">
                  <span>原题</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                  <i v-if="file.uploading" class="uploading">上传中…</i>
                  <span v-else-if="file.error" class="file-error" role="status">{{ file.error }}</span>
                  <button v-if="file.text !== undefined" type="button" class="file-preview-button" :aria-expanded="previewFile === file"
                    @click="previewFile = previewFile === file ? null : file">
                    {{ previewFile === file ? '收起预览' : '预览' }}
                  </button>
                  <button type="button" :disabled="file.uploading" @click="removeOriginalFile(file.key)">移除</button>
                </div>
                <Transition name="file-preview">
                  <CaseDocumentPreview v-if="previewFile === file && file.text !== undefined"
                    :name="file.name" :text="file.text" section="original" />
                </Transition>
              </template>
            </div>
            <p v-else-if="stored.original" class="hint">库里已有原题，本次不选则保持原样。</p>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>实训教程</strong><small>支持 HTML / Markdown / TXT，推荐为公式添加 LaTeX 标记</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('guide') }">{{ sectionState('guide') }}</span>
            </div>
            <label class="upload-zone" @dragover.prevent @drop.prevent="dropSectionFiles($event, 'guide')">
              <input type="file" multiple accept=".html,.htm,.md,.markdown,.txt,text/html,text/plain,text/markdown" @change="readSectionFiles($event, 'guide')" />
              <span class="upload-icon">↑</span><span class="upload-main">点击选择或拖入实训教程文件</span><span class="upload-sub">支持同时选择多个 HTML、Markdown、TXT 文件</span>
            </label>
            <div v-if="formFiles.guide.length" class="selected-file-list">
              <template v-for="(file, index) in formFiles.guide" :key="`${file.name}-${index}`">
                <div class="selected-file">
                  <span>文件</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                  <button type="button" class="file-preview-button" :aria-expanded="previewFile === file"
                    @click="previewFile = previewFile === file ? null : file">
                    {{ previewFile === file ? '收起预览' : '预览' }}
                  </button>
                  <button type="button" @click="removeSectionFile('guide', index)">移除</button>
                </div>
                <Transition name="file-preview">
                  <CaseDocumentPreview v-if="previewFile === file" :name="file.name" :text="file.text" section="guide" />
                </Transition>
              </template>
            </div>
          </div>

          <div class="upload-section animation-upload">
            <div class="upload-section-head">
              <div><strong>可视化演示</strong><small>上传整题可视化 HTML 案例页直接运行交互演示</small></div>
              <button type="button" class="btn secondary" @click="addAnimationSegment">添加其他演示</button>
            </div>
            <div v-for="(segment, index) in animationSegments" :key="segment.id" class="animation-segment">
              <div class="segment-head">
                <div class="segment-index">{{ String(index + 1).padStart(2, '0') }}</div>
                <input v-model="segment.label" :aria-label="`第 ${index + 1} 段标题`" placeholder="整题可视化分析" />
                <button v-if="segment.html" type="button" class="link-btn" :aria-expanded="animationPreviewId === segment.id"
                  @click="animationPreviewId = animationPreviewId === segment.id ? null : segment.id">
                  {{ animationPreviewId === segment.id ? '收起预览' : '预览' }}
                </button>
                <button v-if="animationSegments.length > 1" type="button" class="text-danger" @click="removeAnimationSegment(segment.id)">移除</button>
              </div>
              <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropAnimationFile($event, segment.id)">
                <input type="file" accept=".html,.htm,text/html" @change="readAnimationFile($event, segment.id)" />
                <span class="upload-icon">◇</span><span class="upload-main">{{ segment.fileName || '选择整题 HTML' }}</span><span class="upload-sub">支持自包含 HTML 和内嵌 CSS / JavaScript</span>
              </label>
              <Transition name="file-preview">
                <CaseDocumentPreview v-if="animationPreviewId === segment.id && segment.html"
                  :name="segment.fileName || segment.label" :text="segment.html" section="animation" />
              </Transition>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div>
                <strong>题目附件</strong>
                <small>题目给的原始材料（数据表 / 说明 PDF / 压缩包），会落盘到 <code>&lt;编号&gt;/attachments/</code>，沙箱运行代码时从这里读输入</small>
              </div>
              <span class="upload-state" :class="{ ready: sectionReady('attachments') }">{{ sectionState('attachments') }}</span>
            </div>
            <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropAttachmentFiles($event)">
              <input type="file" multiple @change="pickAttachmentFiles" />
              <span class="upload-icon">▣</span>
              <span class="upload-main">点击选择或拖入题目附件</span>
              <span class="upload-sub">任意格式，可多选；单文件不超过 {{ ATTACHMENT_MAX_MB }}MB</span>
            </label>
            <div v-if="formFiles.attachments.length" class="selected-file-list">
              <div v-for="file in formFiles.attachments" :key="file.key" class="selected-file">
                <span>附件</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                <i v-if="file.uploading" class="uploading">上传中…</i>
                <span v-else-if="file.error" class="file-error" role="status">{{ file.error }}</span>
                <button type="button" :disabled="file.uploading" @click="removeAttachmentFile(file.key)">移除</button>
              </div>
            </div>
            <p v-else-if="stored.attachments" class="hint">库里已有附件，本次不选则保持原样。</p>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div>
                <strong>代码</strong>
                <small>按题分组，每题可以放多个文件；落盘到 <code>&lt;编号&gt;/code/&lt;题号&gt;/</code>，文件名保留你上传的原名</small>
              </div>
              <button type="button" class="btn secondary" @click="addCodeGroup">＋ 添加问题章节</button>
            </div>
            <div class="code-group-summary">
              <span class="upload-state" :class="{ ready: sectionReady('code') }">{{ sectionState('code') }}</span>
              <span class="hint">共 {{ sectionCount('code') }} 个代码文件</span>
            </div>

            <div v-for="(group, groupIndex) in codeGroups" :key="group.id" class="animation-segment code-group">
              <div class="segment-head">
                <div class="segment-index">{{ String(groupIndex + 1).padStart(2, '0') }}</div>
                <input v-model="group.label" :aria-label="`第 ${groupIndex + 1} 组标题`" placeholder="全局 / 预处理 / 问题一" />
                <span class="code-dir">{{ group.step }}/</span>
                <button type="button" class="code-move" :disabled="groupIndex === 0" title="上移" @click="moveCodeGroup(group.id, -1)">↑</button>
                <button
                  type="button"
                  class="code-move"
                  :disabled="groupIndex === codeGroups.length - 1"
                  title="下移"
                  @click="moveCodeGroup(group.id, 1)"
                >↓</button>
                <button v-if="codeGroups.length > 1" type="button" class="text-danger" @click="removeCodeGroup(group.id)">移除</button>
              </div>

              <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropCodeFiles($event, group.id)">
                <input type="file" multiple accept=".py,.txt,.r,.m,.js,.ts,.java,.ipynb,.sh,text/plain" @change="addCodeFiles($event, group.id)" />
                <span class="upload-icon">&lt;/&gt;</span>
                <span class="upload-main">给「{{ group.label }}」添加代码文件</span>
                <span class="upload-sub">可以一次选多个；同名文件再次上传会覆盖</span>
              </label>
              <p v-if="sectionCount('code') && !group.files.length" class="hint" role="status">这一组没有代码文件，保存后不会在详情页显示</p>

              <div v-if="group.files.length" class="code-order-list">
                <div v-for="(file, index) in group.files" :key="`${file.name}-${index}`" class="code-order-item">
                  <span class="step-no">{{ index + 1 }}</span>
                  <div class="code-order-main">
                    <div class="code-order-row">
                      <b>{{ file.name }}</b>
                      <em>{{ formatBytes(file.size) }}</em>
                    </div>
                    <input v-model="file.title" type="text" maxlength="40" placeholder="步骤标题（选填），如：数据预处理" />
                    <input v-model="file.note" type="text" maxlength="120" placeholder="一句话说明（选填），如：读附件1，产出 clean.xlsx" />
                    <select v-if="codeGroups.length > 1" class="code-group-target"
                      :aria-label="`移动 ${file.name} 到其他分组`" value=""
                      @change="moveCodeFileToGroup(group, index, $event)">
                      <option value="" disabled>移动到其他分组</option>
                      <option v-for="target in codeGroups.filter(item => item.id !== group.id)" :key="target.id" :value="target.id">
                        {{ target.label.trim() || caseCodeGroupLabel(target.step) }}
                      </option>
                    </select>
                  </div>
                  <div class="code-order-actions">
                    <button type="button" :disabled="index === 0" title="上移" @click="moveCodeFile(group.id, index, -1)">↑</button>
                    <button type="button" :disabled="index === group.files.length - 1" title="下移" @click="moveCodeFile(group.id, index, 1)">↓</button>
                    <button type="button" @click="removeCodeFile(group.id, index)">移除</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="upload-section">
            <div class="upload-section-head">
              <div><strong>成果与数据</strong><small>随论文交付的文件请上传到「支撑材料」，保存后在案例详情的「成果 → 支撑材料」查看和下载</small></div>
              <span class="upload-state" :class="{ ready: sectionReady('result') }">{{ sectionState('result') }}</span>
            </div>

            <div v-for="cat in enabledResultCategories.filter(item => item.key === 'paper')" :key="cat.key" class="result-category">
              <div class="result-category-head">
                <b>{{ cat.label }}</b>
                <small>{{ cat.hint }} · 单文件不超过 {{ cat.maxMB }}MB</small>
                <span class="grow"></span>
                <button
                  v-if="cat.key !== 'paper' && cat.key !== 'file'"
                  type="button"
                  class="link-btn"
                  @click="removeResultCategory(cat.key)"
                >移除该入口</button>
              </div>
              <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropResultFiles($event, cat.key)">
                <input type="file" multiple :accept="cat.accept" @change="pickResultFiles($event, cat.key)" />
                <span class="upload-icon">▤</span>
                <span class="upload-main">{{ cat.key === 'file' ? '上传支撑材料' : '点击选择或拖入' + cat.label + '文件' }}</span>
                <span class="upload-sub">{{ cat.hint }}，可多选；选完即上传到暂存区，提交时归入本案例</span>
              </label>
              <div v-if="resultFilesOf(cat.key).length" class="selected-file-list">
                <template v-for="file in resultFilesOf(cat.key)" :key="file.key">
                  <div class="selected-file">
                    <span>{{ cat.label }}</span><b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                    <i v-if="file.uploading" class="uploading">上传中…</i>
                    <span v-else-if="file.error" class="file-error" role="status">{{ file.error }}</span>
                    <button v-if="file.text !== undefined" type="button" class="file-preview-button" :aria-expanded="previewFile === file"
                      @click="previewFile = previewFile === file ? null : file">
                      {{ previewFile === file ? '收起预览' : '预览' }}
                    </button>
                    <button type="button" :disabled="file.uploading" @click="removeResultFile(file.key)">移除</button>
                  </div>
                  <Transition name="file-preview">
                    <CaseDocumentPreview v-if="previewFile === file && file.text !== undefined"
                      :name="file.name" :text="file.text" section="result" />
                  </Transition>
                </template>
              </div>
            </div>

            <p class="hint">支撑材料按以下两类选交 无需每类都上传</p>
            <TransitionGroup name="support-group" tag="div" class="support-groups">
              <section v-for="group in CASE_SUPPORT_GROUPS" :key="group.key" class="result-category">
                <div class="result-category-head"><b>{{ group.label }}</b><small>选交 · {{ group.hint }}</small></div>
                <label class="upload-zone compact" @dragover.prevent @drop.prevent="dropSupportFiles($event, group.key)">
                  <input type="file" multiple :accept="supportAccept" @change="pickSupportFiles($event, group.key)" />
                  <Upload class="support-upload-icon" aria-hidden="true" />
                  <span class="upload-main">选择或拖入{{ group.label }}</span>
                  <span class="upload-sub">支持常用文档、代码、图片、数据与压缩包 大小按文件类型校验</span>
                </label>
                <TransitionGroup name="support-group" tag="div" class="selected-file-list">
                  <div v-for="file in formFiles.result.filter(item => (item.category !== 'paper' || item.supportGroup) && supportGroupOf(item) === group.key)" :key="file.key" class="selected-file">
                    <b>{{ file.name }}</b><em>{{ formatBytes(file.size) }}</em>
                    <i v-if="file.uploading">上传中…</i><span v-else-if="file.error" class="file-error">{{ file.error }}</span>
                    <select :value="file.supportGroup || supportGroupOf(file)" @change="file.supportGroup = ($event.target as HTMLSelectElement).value as SupportGroup" :aria-label="file.name + ' 的材料分类'" :disabled="file.uploading">
                      <option v-for="option in CASE_SUPPORT_GROUPS" :key="option.key" :value="option.key">{{ option.label }}</option>
                    </select>
                    <button type="button" :disabled="file.uploading" @click="removeResultFile(file.key)">移除</button>
                  </div>
                </TransitionGroup>
              </section>
            </TransitionGroup>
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
          <span class="form-tip">{{ editing ? '编辑时未重新上传的板块会保留库里原文件' : '五个正文板块都至少上传 1 个文件后才能创建案例（原题选填）' }}</span>
          <div class="grow"></div>
          <button type="button" class="btn secondary" @click="closeDialog">取消</button>
          <button class="btn primary" :disabled="saving || videoBusy">{{ saving ? '保存中…' : '保存案例' }}</button>
        </div>
      </form>
    </div>

    <div
      v-if="titleLimitModalMessage"
      class="modal-backdrop title-limit-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="title-limit-dialog-title"
      @click.self="closeTitleLimitModal"
    >
      <div class="title-limit-dialog">
        <div class="title-limit-head">
          <h3 id="title-limit-dialog-title">案例名称超出字数限制</h3>
          <button type="button" class="close" aria-label="关闭提醒" @click="closeTitleLimitModal">×</button>
        </div>
        <p class="title-limit-body">{{ titleLimitModalMessage }}</p>
        <div class="title-limit-actions">
          <button type="button" class="btn primary" @click="closeTitleLimitModal">我知道了</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useCaseCatalog, sortCases } from '@/hooks/caseManagement/useCaseCatalog'
import { useCaseCodeGroups } from '@/hooks/caseManagement/useCaseCodeGroups'
import type { UploadFile, UploadSection, ResultCategoryDef, ResultFile, AttachmentFile, SectionKey } from '@/types/caseManagement'
import { RESULT_CATEGORY_DEFS, TEXT_EXTS, SECTION_MAX_MB, ORIGINAL_MAX_MB, ATTACHMENT_MAX_MB } from '@/config/caseManagement'

import { generatePreviewImage, fetchPreviewImageAvailability } from '@/api/previewImage'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import { CASE_SUPPORT_GROUPS, supportGroupOf, type SupportGroup } from '@/utils/caseSupportGroups'
import { Upload } from '@element-plus/icons-vue'
import SiteSelect from '@/components/common/SiteSelect.vue'
import SiteNav from '@/components/site/SiteNav.vue'
import CaseVideoUpload from '@/components/site/CaseVideoUpload.vue'
import type { CaseVideoInput } from '@/api/outsourcedCases'
import CaseDocumentPreview from '@/components/site/CaseDocumentPreview.vue'
import { caseCoverOf } from '@/utils/caseCover'
import { coverThumbnail, restoreOriginalCover } from '@/utils/coverThumbnail'
import { caseCodeGroupLabel } from '@/utils/caseCodeGroups'
import {
  outsourcedCaseApi,
  type CaseDictType,
  type CaseDicts,
  type CaseSection,
  type OutsourcedCase,
  type OutsourcedCaseCard,
  type ResultCategory,
} from '@/api/outsourcedCases'
import {
  ensureCaseDetail,
  ensureCaseSections,
  invalidateCaseDetail,
  invalidateCaseDicts,
  invalidatePublicCaseCache,
  loadCaseDicts,
  loadOutsourcedCases,
  outsourcedCaseState,
  reloadOutsourcedCases,
} from '@/stores/outsourcedCases'
import { mainContestName } from '@/utils/mainContestName'
import { caseTitleLimitMessage, isCaseTitleOverLimit } from '@/utils/caseTitle'
import {
  isCaseVisible,
  type CaseVisibilityGroupSummary,
} from '@/utils/caseVisibility'
import { ApiError } from '@/api/http'
import { PERM } from '@/config/permissions'
import { usePermission } from '@/hooks/usePermission'
import { type AnimationSegmentSeed } from '@/data/outsourcedCaseSeeds'

const router = useRouter()
const state = outsourcedCaseState()
const cases = computed(() => state.cases.value)
const loading = computed(() => state.loading.value)
const error = computed(() => state.error.value)
/**
 * 权限判定全部走权限码（`config/permissions.ts`），不看角色名。
 * 路由 meta 已经挡住了没有 case:menu 的账号，这里的每一处 can() 是给
 * 「进得来、但只有部分操作权」的账号做按钮级显隐与兜底。
 */
const { canOrAdmin } = usePermission()
const canManage = computed(() =>
  [PERM.CASE_CREATE, PERM.CASE_UPDATE, PERM.CASE_DELETE, PERM.CASE_PIN].some((code) => canOrAdmin(code)),
)

/** 后端字典没取到时的兜底：与 smyy_case_dict 的初始值一致，保证表单可用 */
const FALLBACK_DICTS: CaseDicts = {
  categories: ['国赛', '美赛MCM', '美赛ICM'],
  problemTypes: ['机理建模', '统计分析', '预测预报', '综合评价', '优化决策', '分类识别', '反演辨识', '仿真推演', '数据分析', '组合优化', '搜索仿真', '评价预测'],
  problemCodes: ['A', 'B', 'C', 'D', 'E', 'F'],
  yearMin: 1985,
  yearMax: new Date().getFullYear(),
}
const dicts = reactive<CaseDicts>({ ...FALLBACK_DICTS })
const {
  filterVisibility, filterCategory, filterProblemType, filterYear,
  filterTitle, batchGroupField, visibilityCounts, filterCategories,
  filterProblemTypes, filterYears, hasActiveFilter, filteredCases,
  groupSummaries, PAGE_SIZE, page, sortedCases,
  totalPages, pageItems, nextProtoId, resetAdminFilters,
  goPage,
} = useCaseCatalog(cases, dicts)
/** 字典维护（删除标签）进行中，避免重复点击。 */
const dictBusy = ref(false)

/** 卡片展示用板块：正文六块 + 讲解视频（视频不是正文字段，故不并入 CaseSection）。 */
type CardSection = CaseSection | 'video'

const sectionList: { key: CardSection; label: string }[] = [
  { key: 'original', label: '原题' },
  { key: 'video', label: '讲解视频' },
  { key: 'guide', label: '实训教程' },
  { key: 'animation', label: '可视化演示' },
  { key: 'code', label: '代码' },
  { key: 'result', label: '成果' },
  { key: 'replay', label: '复现' },
]

const dialogOpen = ref(false)
const editing = ref<OutsourcedCase | null>(null)
const saving = ref(false)
const videoFile = ref<CaseVideoInput | null>(null)
const videoBusy = ref(false)
const videoError = ref('')
const formError = ref('')
const {
  codeGroups, createCodeGroup, restoreCodeGroups, addCodeGroup,
  removeCodeGroup, moveCodeGroup, addCodeFiles, dropCodeFiles,
  removeCodeFile, moveCodeFileToGroup, moveCodeFile, flattenCodeFiles,
} = useCaseCodeGroups(formError, readAsUploadFiles)
const flash = ref('')
const pinBusy = ref('')
const visibilityBusy = ref('')
const batchVisibilityBusy = ref(false)
const yearError = ref('')
const titleInputRef = ref<HTMLInputElement | null>(null)
const titleComposing = ref(false)
const titleLimitWarned = ref(false)
const titleLimitModalMessage = ref('')
const dictError = reactive({ category: '', problemType: '', problemCode: '' })
const manual = reactive({ category: false, problemType: false, problemCode: false })

const form = reactive({
  protoId: 'auto',
  title: '',
  /** 简介：首页每张案例卡片都会显示，2026-10-26 起必填（此前根本没这个输入框，库里全是 NULL）。 */
  summary: '',
  /** 封面：已存在的封面 URL（编辑回显）或本轮上传后后端返回的新 URL。 */
  coverImage: '',
  year: String(FALLBACK_DICTS.yearMax),
  category: '',
  problemType: '',
  problemCode: '',
  pinned: false,
  visible: true,
  sections: { original: '', guide: '', animation: '', code: '', result: '', replay: '' } as Record<CaseSection, string>,
})
/** 赛别直接取字典表：后端入库时已把「国赛本科/国赛专科」统一成「国赛」。 */
const categoryOptions = computed(() => dicts.categories)
const categorySelection = computed({
  get: () => form.category,
  set: (value: string) => {
    form.category = value
  },
})
const previewFile = ref<UploadFile | ResultFile | AttachmentFile | null>(null)
const animationPreviewId = ref<number | null>(null)
const formFiles = reactive<{
  original: AttachmentFile[]
  guide: UploadFile[]
  result: ResultFile[]
  replay: UploadFile[]
  attachments: AttachmentFile[]
}>({
  original: [],
  guide: [],
  result: [],
  replay: [],
  attachments: [],
})
/** 已开启的成果入口，论文常开。 */
const enabledResultKeys = ref<ResultCategory[]>(['paper', 'file'])
const enabledResultCategories = computed(() =>
  RESULT_CATEGORY_DEFS.filter((cat) => enabledResultKeys.value.includes(cat.key)),
)
const addableResultCategories = computed(() =>
  RESULT_CATEGORY_DEFS.filter((cat) => !enabledResultKeys.value.includes(cat.key)),
)
const resultTotalSize = computed(() => formFiles.result.reduce((sum, file) => sum + (file.size || 0), 0))
/** 各板块数据库原值（打开编辑时记录），移除本次选择后回落到此，避免误清空已存内容 */
const originalSections = reactive<Record<UploadSection | 'result', string>>({ guide: '', result: '', replay: '' })
/** 各板块数据库是否已有内容，用于状态标签区分「已上传」与「已准备」 */
const stored = reactive<Record<SectionKey, boolean>>({
  original: false,
  guide: false,
  animation: false,
  code: false,
  result: false,
  replay: false,
  attachments: false,
})
const animationSegments = ref<(AnimationSegmentSeed & { id: number })[]>([
  { id: 1, key: 'global', label: '整题可视化分析', fileName: '', html: '' },
])
let nextSegmentId = 2

function flashFor(message: string) {
  flash.value = message
  window.setTimeout(() => {
    if (flash.value === message) flash.value = ''
  }, 3200)
}

async function loadDicts() {
  invalidateCaseDicts()
  const remote = await loadCaseDicts()
  if (!remote) return
  dicts.categories = Array.isArray(remote.categories) ? remote.categories : dicts.categories
  dicts.problemTypes = Array.isArray(remote.problemTypes) ? remote.problemTypes : dicts.problemTypes
  dicts.problemCodes = Array.isArray(remote.problemCodes) ? remote.problemCodes : dicts.problemCodes
  dicts.yearMin = remote.yearMin || dicts.yearMin
  dicts.yearMax = remote.yearMax || dicts.yearMax
  // 编辑态下重新判定「是否只能手动输入」：后端字典到位后，标准值应落回下拉
  if (editing.value) {
    manual.category = !!form.category && !categoryOptions.value.includes(form.category)
    manual.problemType = !!form.problemType && !dicts.problemTypes.includes(form.problemType)
    manual.problemCode = !!form.problemCode && !dicts.problemCodes.includes(form.problemCode)
  }
}

/**
 * 删除字典项（赛别 / 主题型 / 题号）。
 *
 * 字典与案例是两份独立数据：标签写入后一直保留，删案例不会带走；
 * 删除赛别后关联案例转为未分配；题型、题号仍需先解除引用。
 */
async function removeDict(kind: CaseDictType, value: string) {
  if (!canOrAdmin(PERM.CASE_DICT_UPDATE) || dictBusy.value) return
  const label = kind === 'CATEGORY' ? '赛别' : kind === 'PROBLEM_TYPE' ? '主题型' : '题号'
  const effect = kind === 'CATEGORY'
    ? '关联案例将改为未分配赛别，并清除原赛别配色，案例内容保留。'
    : '只会从选项里移除标签，不会删除任何案例。'
  const ok = window.confirm(`确认删除${label}「${value}」？\n${effect}`)
  if (!ok) return
  dictBusy.value = true
  try {
    await outsourcedCaseApi.removeDict(kind, value)
    if (kind === 'CATEGORY') {
      for (const item of cases.value) {
        if (mainContestName(item.category) === mainContestName(value)) invalidateCaseDetail(item.protoId)
      }
      invalidatePublicCaseCache()
      await Promise.all([reloadOutsourcedCases(true), loadDicts()])
      if (filterCategory.value === value) filterCategory.value = ''
    } else {
      await loadDicts()
    }
    /* 表单里正选着被删掉的标签时清空，避免显示一个已不存在的选项 */
    if (kind === 'CATEGORY') {
      if (mainContestName(form.category) === mainContestName(value)) {
        form.category = editing.value ? '未分配赛别' : ''
      }
    } else if (kind === 'PROBLEM_TYPE') {
      if (form.problemType === value) form.problemType = ''
    } else if (form.problemCode === value) {
      form.problemCode = ''
    }
    flashFor(`已删除${label}「${value}」`)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除标签失败')
  } finally {
    dictBusy.value = false
  }
}

onMounted(async () => {
  // 路由 meta 已拦过 case:menu（这里只是组件被复用/热更时的兜底）
  if (!canOrAdmin(PERM.CASE_MENU)) {
    void router.replace({ name: 'home' })
    return
  }
  await Promise.all([loadOutsourcedCases(true), loadDicts(), loadCoverAvailability()])
})

function resetForm(item?: OutsourcedCase) {
  videoFile.value = item?.videoFile || null
  videoBusy.value = false
  videoError.value = ''
  previewFile.value = null
  animationPreviewId.value = null
  animationSegments.value = [{ id: 1, key: 'global', label: '整题可视化分析', fileName: '', html: '' }]
  nextSegmentId = 2
  codeGroups.value = [createCodeGroup(0)]
  coverError.value = ''

  editing.value = item || null
  form.protoId = item?.protoId || 'auto'
  form.title = item?.title || ''
  form.summary = item?.summary || ''
  form.coverImage = item?.coverImage || ''
  /* 换案例时清掉上一张的破图标记，否则新案例会沿用「已损坏」状态一直显示占位 */
  coverBroken.value = false
  form.year = item?.year || String(dicts.yearMax)
  form.category = item?.category || ''
  form.problemType = item?.problemType || ''
  form.problemCode = item?.problemCode || ''
  form.pinned = item ? !!item.pinned : false
  form.visible = item ? isCaseVisible(item) : true
  manual.category = !!item?.category && !categoryOptions.value.includes(item.category)
  manual.problemType = !!item?.problemType && !dicts.problemTypes.includes(item.problemType)
  manual.problemCode = !!item?.problemCode && !dicts.problemCodes.includes(item.problemCode)
  yearError.value = ''
  titleComposing.value = false
  titleLimitWarned.value = false
  titleLimitModalMessage.value = ''
  dictError.category = ''
  dictError.problemType = ''
  dictError.problemCode = ''

  form.sections.guide = item?.guideHtml || ''
  form.sections.animation = item?.animationHtml || ''
  form.sections.code = item?.codeText || ''
  form.sections.result = item?.resultHtml || ''
  form.sections.replay = item?.replayHtml || ''
  originalSections.guide = form.sections.guide
  originalSections.result = form.sections.result
  originalSections.replay = form.sections.replay
  // 正文外置后 content 列多为 NULL，判断「已上传」必须同时看文件引用，否则编辑态会误显示「待上传」
  stored.guide = !!form.sections.guide || hasFilesJson(item?.guideFilesJson)
  stored.original = hasFilesJson(item?.originalFilesJson)
  stored.code = !!form.sections.code || hasFilesJson(item?.codeFilesJson)
  stored.result = !!form.sections.result || hasFilesJson(item?.resultFilesJson)
  stored.replay = !!form.sections.replay || !!item?.replayFileName
  stored.attachments = hasFilesJson(item?.attachmentFilesJson)
  formFiles.guide = []
  formFiles.original = []
  formFiles.replay = []
  formFiles.attachments = []
  restoreFiles(formFiles.guide, item?.guideFilesJson, item?.guideFileName, item?.guideHtml)
  restoreOriginalFiles(item)
  restoreCodeGroups(item)
  restoreAttachmentFiles(item)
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

function backToDict(kind: 'category' | 'problemType' | 'problemCode') {
  if (kind === 'category' && !categoryOptions.value.includes(form.category)) {
    form.category = ''
  } else if (kind === 'problemType' && !dicts.problemTypes.includes(form.problemType)) {
    form.problemType = ''
  } else if (kind === 'problemCode' && form.problemCode && !dicts.problemCodes.includes(form.problemCode)) {
    form.problemCode = ''
  }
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

function validateCategory(): boolean {
  const value = form.category.trim()
  dictError.category = ''
  if (!value) {
    dictError.category = '赛别必填，请从选项中选择或手动输入'
  } else if (value.length > 80) {
    dictError.category = '赛别不能超过 80 个字符'
  }
  return !dictError.category
}

function validateProblemType(): boolean {
  const value = form.problemType.trim()
  dictError.problemType = ''
  if (!value) {
    dictError.problemType = '题型必填，请从选项中选择或手动输入'
  } else if (value.length > 40) {
    dictError.problemType = '题型不能超过 40 个字符'
  }
  return !dictError.problemType
}

function validateProblemCode(): boolean {
  const value = form.problemCode.trim()
  dictError.problemCode = ''
  if (value.length > 8) {
    dictError.problemCode = '题号不能超过 8 个字符'
  }
  return !dictError.problemCode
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
      if (Array.isArray(parsed)) {
        const list = parsed.filter((file) => file?.name && typeof file.text === 'string')
        /* 按 order 还原顺序；没有 order 的老数据保持原数组顺序（order 默认为 0，稳定排序不改变相对次序） */
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        target.push(...list)
      }
    } catch {
      // 旧数据格式不影响编辑
    }
  }
  if (!target.length && fallbackName && fallbackText) target.push({ name: fallbackName, text: fallbackText, size: fallbackText.length })
}

/** 读文件成文本（代码/实训教程/复现都走这条）；单文件 30MB 上限。 */
async function readAsUploadFiles(files: File[]): Promise<UploadFile[]> {
  const accepted = acceptWithinSectionLimit(files)
  return Promise.all(
    accepted.map(async (file) => ({ name: file.name, text: await file.text(), size: file.size })),
  )
}

/* ── 题目附件 ──────────────────────────────────────────────────── */

function newAttachmentKey(): string {
  return `at-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function newOriginalKey(): string {
  return `ori-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

async function ingestOriginalFiles(files: File[]) {
  const errors: string[] = []
  for (const file of files) {
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    if (!['pdf', 'html', 'htm'].includes(ext)) {
      errors.push(`「${file.name}」不是原题支持的格式（PDF / HTML）`)
      continue
    }
    if (file.size > ORIGINAL_MAX_MB * 1024 * 1024) {
      errors.push(`「${file.name}」${formatBytes(file.size)}，超过原题 ${ORIGINAL_MAX_MB}MB 上限`)
      continue
    }
    const isHtml = ext === 'html' || ext === 'htm'
    const entry: AttachmentFile = {
      key: newOriginalKey(),
      name: file.name,
      size: file.size,
      kind: isHtml ? 'text' : 'binary',
      uploading: !isHtml,
    }
    formFiles.original.push(entry)
    try {
      if (isHtml) entry.text = await file.text()
      else await stageCaseFile(entry, file, 'original')
    } catch (e) {
      entry.error = e instanceof Error ? e.message : '读取或上传失败'
    } finally {
      entry.uploading = false
    }
  }
  formError.value = errors.join('；')
}

async function pickOriginalFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files || [])
  input.value = ''
  await ingestOriginalFiles(selected)
}

async function dropOriginalFiles(event: DragEvent) {
  await ingestOriginalFiles(Array.from(event.dataTransfer?.files || []))
}

function removeOriginalFile(key: string) {
  formFiles.original = formFiles.original.filter((file) => file.key !== key)
}

function restoreOriginalFiles(item?: OutsourcedCase) {
  formFiles.original = []
  const raw = item?.originalFilesJson
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Array<Record<string, unknown>>
      parsed.forEach((file, index) => {
        const name = typeof file?.name === 'string' ? file.name : ''
        if (!name) return
        formFiles.original.push({
          key: `stored-original-${index}`,
          name,
          size: Number(file.size ?? 0),
          kind: file.kind === 'binary' ? 'binary' : 'text',
          text: typeof file.text === 'string' ? file.text : undefined,
          path: typeof file.path === 'string' ? file.path : undefined,
          url: typeof file.url === 'string' ? file.url : undefined,
          mime: typeof file.mime === 'string' ? file.mime : undefined,
        })
      })
    } catch {
      // 旧数据忽略
    }
  }
  stored.original = formFiles.original.length > 0
}

function originalFilesPayload(): string {
  return JSON.stringify(
    formFiles.original.map((file) => {
      if (file.token) {
        return { name: file.name, kind: file.kind, token: file.token, size: file.size, mime: file.mime }
      }
      if (!file.path && file.kind === 'text' && typeof file.text === 'string') {
        return { name: file.name, kind: 'text', text: file.text, size: file.size }
      }
      return { name: file.name, kind: file.kind, path: file.path, url: file.url, size: file.size, mime: file.mime }
    }),
  )
}
async function ingestAttachmentFiles(files: File[]) {
  const errors: string[] = []
  for (const file of files) {
    if (file.size > ATTACHMENT_MAX_MB * 1024 * 1024) {
      errors.push(`「${file.name}」超过 ${ATTACHMENT_MAX_MB}MB 上限`)
      continue
    }
    formFiles.attachments.push({
      key: newAttachmentKey(),
      name: file.name,
      size: file.size,
      kind: 'binary',
      uploading: true,
    })
    const entry = formFiles.attachments[formFiles.attachments.length - 1]
    try {
      await stageCaseFile(entry, file, 'attachment')
    } catch (e) {
      entry.error = e instanceof Error ? e.message : '上传失败'
    } finally {
      entry.uploading = false
    }
  }
  formError.value = errors.join('；')
}

async function pickAttachmentFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files || [])
  input.value = ''
  await ingestAttachmentFiles(selected)
}

async function dropAttachmentFiles(event: DragEvent) {
  await ingestAttachmentFiles(Array.from(event.dataTransfer?.files || []))
}

function removeAttachmentFile(key: string) {
  formFiles.attachments = formFiles.attachments.filter((file) => file.key !== key)
}

function restoreAttachmentFiles(item?: OutsourcedCase) {
  formFiles.attachments = []
  const raw = item?.attachmentFilesJson
  if (!raw) {
    stored.attachments = false
    return
  }
  try {
    const parsed = JSON.parse(raw) as Array<Record<string, unknown>>
    parsed.forEach((file, index) => {
      const name = typeof file?.name === 'string' ? file.name : ''
      if (!name) return
      formFiles.attachments.push({
        key: `stored-at-${index}`,
        name,
        size: Number(file.size ?? 0),
        kind: file.kind === 'binary' ? 'binary' : 'text',
        text: typeof file.text === 'string' ? file.text : undefined,
        path: typeof file.path === 'string' ? file.path : undefined,
        url: typeof file.url === 'string' ? file.url : undefined,
        mime: typeof file.mime === 'string' ? file.mime : undefined,
      })
    })
  } catch {
    // 旧数据忽略
  }
  stored.attachments = formFiles.attachments.length > 0
}

/**
 * 附件提交体：库里已有的带 path 原样带回，新上传的带 token，纯文本带 text。
 * 三种形态与成果同构，后端 applyAttachmentFiles 按形态分流。
 */
function attachmentFilesPayload(): string {
  return JSON.stringify(
    formFiles.attachments.map((file) => {
      if (file.token) {
        return { name: file.name, kind: file.kind, token: file.token, size: file.size, mime: file.mime }
      }
      if (!file.path && file.kind === 'text' && typeof file.text === 'string') {
        return { name: file.name, kind: 'text', text: file.text, size: file.size }
      }
      return { name: file.name, kind: file.kind, path: file.path, url: file.url, size: file.size, mime: file.mime }
    }),
  )
}

/* ── 封面 ──────────────────────────────────────────────────────── */

const coverError = ref('')
const coverBusy = ref(false)
const coverGenBusy = ref(false)
const coverModel = reactive({ checked: false, available: false, hint: '' })

/** 卡片缩略图加载失败时回落到占位，不显示浏览器的碎图图标。 */
const coverBroken = ref(false)
/** 列表里逐个案例记录封面加载失败，避免一张 404 让整列表反复重试。 */
const brokenCovers = ref<Set<string>>(new Set())

const coverPreview = computed(() => caseCoverOf(form))

function markCoverBroken(protoId: string) {
  const next = new Set(brokenCovers.value)
  next.add(protoId)
  brokenCovers.value = next
}

function onCardCoverError(event: Event, item: OutsourcedCaseCard) {
  if (!restoreOriginalCover(event.target as HTMLImageElement, caseCoverOf(item))) {
    markCoverBroken(item.protoId)
  }
}

/**
 * 封面接口的失败文案。
 *
 * 后端封面能力（上传 / 生图 / 能力探测）是随新版 jar 一起上的，旧的线上 jar 里没有这三条路由，
 * 直接透传后端文案会显示成「接口不存在」—— 看着像前端调错了地址，实际只是后端没更新。
 * 这里把 404 单独翻译成实话，避免误判。
 */
function coverFailure(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.status === 404) {
    return '当前后端还没有封面接口（新版后端 jar 尚未部署）。部署后即可上传或生成封面。'
  }
  return e instanceof Error ? e.message : fallback
}

async function loadCoverAvailability() {
  if (coverModel.checked || !canOrAdmin(PERM.CASE_COVER_GENERATE)) return
  coverModel.checked = true
  try {
    const info = await fetchPreviewImageAvailability()
    coverModel.available = !!info.available
    coverModel.hint = info.hint || ''
  } catch (e) {
    coverModel.available = false
    coverModel.hint = coverFailure(e, '无法获取生图能力状态')
  }
}

/** 手动上传一张封面（改完立刻生效，不依赖生图模型）。 */
async function pickCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const protoId = editing.value?.protoId
  if (!protoId) {
    coverError.value = '请先保存案例，再上传封面（新案例还没有编号）'
    return
  }
  coverBusy.value = true
  coverError.value = ''
  try {
    const updated = await outsourcedCaseApi.uploadCover(protoId, file)
    form.coverImage = updated.coverImage || ''
    coverBroken.value = false
    applyCasePatch(protoId, updated)
    flashFor('封面已更新')
  } catch (e) {
    coverError.value = coverFailure(e, '封面上传失败')
  } finally {
    coverBusy.value = false
  }
}

/** 通过后端生图服务重新生成封面。 */
async function regenerateCover() {
  const protoId = editing.value?.protoId
  if (!protoId) {
    coverError.value = '请先保存案例，再生成封面（新案例还没有编号）'
    return
  }
  coverGenBusy.value = true
  coverError.value = ''
  try {
    const updated = await generatePreviewImage(protoId)
    coverModel.available = true
    coverModel.hint = ''
    if (editing.value?.protoId === protoId) {
      form.coverImage = updated.coverImage || ''
      coverBroken.value = false
    }
    applyCasePatch(protoId, updated)
    flashFor('封面已重新生成')
  } catch (e) {
    coverError.value = coverFailure(e, '封面生成失败')
  } finally {
    coverGenBusy.value = false
  }
}

/** 把后端返回的最新案例合并回列表，避免整页重载把表单关掉。 */
function applyCasePatch(protoId: string, updated: OutsourcedCase) {
  state.cases.value = state.cases.value.map((row) =>
    row.protoId === protoId ? { ...row, coverImage: updated.coverImage, summary: updated.summary } : row,
  )
}

async function applySectionFiles(files: UploadFile[], section: UploadSection) {  // 复现只认单个 HTML：多选/多拖时只取第一个，避免库里出现半截数据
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

async function readAnimationUpload(file: File): Promise<{ name: string; text: string }> {
  if (!/\.html?$/i.test(file.name)) throw new Error('请选择 HTML 文件')
  return { name: file.name, text: await file.text() }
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
    await applyAnimationFile(await readAnimationUpload(selected), id)
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'HTML 文件读取失败'
  }
}

async function dropAnimationFile(event: DragEvent, id: number) {
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  if (!acceptWithinSectionLimit([file]).length) return
  try {
    await applyAnimationFile(await readAnimationUpload(file), id)
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'HTML 文件读取失败'
  }
}

function removeSectionFile(section: UploadSection, index: number) {
  formFiles[section].splice(index, 1)
  form.sections[section] = formFiles[section][0]?.text || originalSections[section]
}

/**
 * 调整文件顺序（上移 delta=-1 / 下移 delta=1）。
 *
 * 只影响列表顺序；真正的 order 在提交时按下标重算（见 filesPayload），
 * 这样"用户排的"和"存进库的"永远是同一个口径。
 */
function moveSectionFile(section: UploadSection, index: number, delta: number) {
  const list = formFiles[section]
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const [moved] = list.splice(index, 1)
  list.splice(target, 0, moved)
}

/* ── 成果分类（论文 / 表格 / 代码 / 图片）──────────────────────── */

function resultDef(key: ResultCategory): ResultCategoryDef {
  return RESULT_CATEGORY_DEFS.find((cat) => cat.key === key) ?? RESULT_CATEGORY_DEFS[0]
}

function resultFilesOf(key: ResultCategory): ResultFile[] {
  return formFiles.result.filter((file) => file.category === key && !file.supportGroup)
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
async function ingestResultFiles(files: File[], category: ResultCategory, supportGroup?: SupportGroup) {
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
      supportGroup,
      kind: isText ? 'text' : 'binary',
      uploading: true,
    })
    const entry = formFiles.result[formFiles.result.length - 1]
    try {
      if (isText) entry.text = await file.text()
      else await stageCaseFile(entry, file, category)
    } catch (e) {
      entry.error = e instanceof Error ? e.message : '读取或上传失败'
    } finally {
      entry.uploading = false
    }
  }
  formError.value = errors.join('；')
}

const supportAccept = [...new Set(RESULT_CATEGORY_DEFS.flatMap(def => def.exts))].map(ext => '.' + ext).join(',')

async function ingestSupportFiles(files: File[], group: SupportGroup) {
  const errors: string[] = []
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase() || ''
    const category = RESULT_CATEGORY_DEFS.find(def => def.key !== 'paper' && def.exts.includes(ext))?.key
      ?? 'file'

    await ingestResultFiles([file], category, group)
    if (formError.value) errors.push(formError.value)
  }
  formError.value = errors.join('；')
}

async function pickSupportFiles(event: Event, group: SupportGroup) {
  const input = event.target as HTMLInputElement
  await ingestSupportFiles(Array.from(input.files || []), group)
  input.value = ''
}

async function dropSupportFiles(event: DragEvent, group: SupportGroup) {
  await ingestSupportFiles(Array.from(event.dataTransfer?.files || []), group)
}

async function stageCaseFile(entry: ResultFile | AttachmentFile, file: File, category: ResultCategory | 'attachment' | 'original') {
  const staged = await outsourcedCaseApi.uploadResultAsset(file, category)
  if (!staged?.token) throw new Error('服务器没有返回上传凭证，请重新选择文件')
  entry.token = staged.token
  entry.mime = staged.mime
  entry.size = staged.size || entry.size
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
          supportGroup: file.supportGroup || category !== 'paper'
            ? supportGroupOf({ category, supportGroup: typeof file.supportGroup === 'string' ? file.supportGroup : undefined })
            : undefined,
          sandboxSourceKey: typeof file.sandboxSourceKey === 'string' ? file.sandboxSourceKey : undefined,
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
    'file',
    ...RESULT_CATEGORY_DEFS.map((def) => def.key).filter((key) => key !== 'paper' && key !== 'file' && existing.has(key)),
  ]
  stored.result = formFiles.result.length > 0
}

/** 提交用：文本带 text，新上传的二进制带 token，库里已有的带 path（后端按形态分流）。 */
function resultFilesPayload(): string {
  return JSON.stringify(
    formFiles.result.map((file) => {
      if (file.token) {
        return { name: file.name, category: file.category, supportGroup: file.supportGroup, kind: file.kind, token: file.token, size: file.size, mime: file.mime }
      }
      if (!file.path && file.kind === 'text' && typeof file.text === 'string') {
        return { name: file.name, category: file.category, supportGroup: file.supportGroup, kind: 'text', text: file.text, size: file.size }
      }
      return { name: file.name, category: file.category, supportGroup: file.supportGroup, kind: file.kind, path: file.path, url: file.url, size: file.size, mime: file.mime, sandboxSourceKey: file.sandboxSourceKey }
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
  if (!canOrAdmin(PERM.CASE_CREATE)) return
  resetForm()
  dialogOpen.value = true
}

async function openEdit(item: OutsourcedCaseCard) {
  if (!canOrAdmin(PERM.CASE_UPDATE)) return
  /* 列表瘦身后卡片不带正文；编辑表单要回填 guideHtml/codeFilesJson 等，必须先拉详情。
     加载失败时不弹一个全空的编辑框 —— 那会让人误以为内容被删了。 */
  try {
    const detail = await ensureCaseSections(item.protoId)
    const loaded = detail || await ensureCaseDetail(item.protoId)
    if (loaded.replayUrl && !loaded.replayHtml) {
      loaded.replayHtml = await outsourcedCaseApi.getReplay(loaded.replayUrl)
    }
    resetForm(loaded)
    dialogOpen.value = true
  } catch (e) {
    state.error.value = `加载案例详情失败：${e instanceof Error ? e.message : '未知错误'}`
  }
}

function checkTitleLimitOnInput(rawValue: string) {
  if (isCaseTitleOverLimit(rawValue)) {
    if (!titleLimitWarned.value) {
      titleLimitWarned.value = true
      titleLimitModalMessage.value = caseTitleLimitMessage(rawValue)
    }
  } else {
    titleLimitWarned.value = false
  }
}

function onTitleInput(event: Event) {
  if (titleComposing.value || (event as InputEvent).isComposing) return
  checkTitleLimitOnInput((event.target as HTMLInputElement).value)
}

function onTitleCompositionEnd(event: CompositionEvent) {
  titleComposing.value = false
  checkTitleLimitOnInput((event.target as HTMLInputElement).value)
}

function closeTitleLimitModal() {
  titleLimitModalMessage.value = ''
  void nextTick(() => titleInputRef.value?.focus())
}

function closeDialog() {
  if (!saving.value && !videoBusy.value) {
    titleLimitModalMessage.value = ''
    dialogOpen.value = false
  }
}

function metaLine(item: OutsourcedCaseCard) {
  const bits = [
    item.year,
    item.category,
    item.problemType,
    item.problemCode ? `题号 ${item.problemCode}` : '',
  ].filter(Boolean)
  return `${bits.length ? bits.join(' · ') : '元数据未填写'} · v${item.version}`
}

/** 编辑回填用：文件清单 JSON 是否真有条目（列表卡片改用后端 hasXxx 标记，不再调它）。 */
function hasFilesJson(json: string | null | undefined): boolean {
  if (!json) return false
  try {
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) && parsed.length > 0
  } catch {
    return false
  }
}

type CaseSectionState = 'filled' | 'empty'

/** 列表卡片上的板块存在性标记（后端已按文件路径 / 文件清单 / 内联正文判定）。 */
const cardSectionFlag: Record<CardSection, keyof OutsourcedCaseCard> = {
  original: 'hasOriginal',
  video: 'hasVideo',
  guide: 'hasGuide',
  animation: 'hasAnimation',
  code: 'hasCode',
  result: 'hasResult',
  replay: 'hasReplay',
}

/**
 * 管理页板块状态：先看列表卡片带回来的存在性标记，再看首页详情页实际兜底的内置内容。
 * p1/p3 这类「库里没内容、首页用内置题库展示」的案例不能误标成空白。
 */
function caseSectionState(item: OutsourcedCaseCard, section: CardSection): CaseSectionState {
  return item[cardSectionFlag[section]] ? 'filled' : 'empty'
}

const SECTION_ORDER: Record<CardSection, number> = {
  guide: 0,
  animation: 1,
  code: 2,
  result: 3,
  replay: 4,
  original: 5,
  video: 6,
}

const SECTION_STATE_RANK: Record<CaseSectionState, number> = {
  filled: 0,
  empty: 1,
}

function orderedSections(item: OutsourcedCaseCard) {
  return [...sectionList].sort((a, b) => {
    const rankDiff = SECTION_STATE_RANK[caseSectionState(item, a.key)] - SECTION_STATE_RANK[caseSectionState(item, b.key)]
    return rankDiff !== 0 ? rankDiff : SECTION_ORDER[a.key] - SECTION_ORDER[b.key]
  })
}

function caseSectionStateText(item: OutsourcedCaseCard, section: CardSection): string {
  const state = caseSectionState(item, section)
  if (section === 'video') return state === 'filled' ? '已上传' : '未上传'
  return state === 'filled' ? '已录入' : '空白'
}

function statusText(status: string) {
  return status === 'PUBLISHED' ? '已发布' : status === 'BLANK' ? '空白' : '草稿'
}

/** 各板块当前「本次已选」的文件数（代码按分组汇总，附件单独算）。 */
function sectionCount(section: SectionKey): number {
  if (section === 'original') return formFiles.original.length
  if (section === 'code') return codeGroups.value.reduce((sum, group) => sum + group.files.length, 0)
  if (section === 'attachments') return formFiles.attachments.length
  if (section === 'result') return formFiles.result.length
  if (section === 'animation') return animationSegments.value.filter((segment) => (segment.html || '').trim()).length
  return formFiles[section].length
}

/** 板块上传状态：本次新选文件→已准备；数据库已有内容→已上传；都没有→待上传 */
function sectionState(section: SectionKey): string {
  if (section === 'attachments' || section === 'result' || section === 'original') {
    const files = formFiles[section]
    if (files.some(file => file.uploading)) return '上传中'
    if (files.some(file => file.error)) return '有文件失败'
    if (files.length && files.every(file => file.path)) return '已上传'
  }
  if (sectionCount(section)) return '已准备'
  return stored[section] ? '已上传' : '待上传'
}

function sectionReady(section: SectionKey): boolean {
  if ((section === 'attachments' || section === 'result' || section === 'original') &&
    formFiles[section].some(file => file.uploading || file.error)) return false
  return sectionCount(section) > 0 || stored[section]
}

/** 新建案例的完整性闸门：五个必填板块都要有内容（对应后端 requireAllSections）；原题与附件不是必填 */
function missingSections(): string[] {
  const missing: string[] = []
  if (!formFiles.guide.length && !stored.guide) missing.push('实训教程')
  if (!animationSegments.value.some((segment) => (segment.html || '').trim())) missing.push('可视化演示')
  if (!sectionCount('code') && !stored.code) missing.push('代码')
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
  return (tag.length > 80 ? category : tag) || null
}

async function togglePin(item: OutsourcedCaseCard) {
  if (pinBusy.value) return
  // 原来这里静默 return，点了完全没反应也无提示；权限不足要说清楚
  if (!canOrAdmin(PERM.CASE_PIN)) {
    state.error.value = '当前账号没有 case:pin 权限，无法修改置顶状态'
    return
  }
  pinBusy.value = item.protoId
  state.error.value = ''
  try {
    const updated = await outsourcedCaseApi.pin(item.protoId, !item.pinned)
    state.cases.value = sortCases(
      state.cases.value.map((row) => (row.protoId === updated.protoId ? { ...row, pinned: updated.pinned } : row)),
    )
    invalidatePublicCaseCache()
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

async function toggleVisibility(item: OutsourcedCaseCard) {
  if (visibilityBusy.value || batchVisibilityBusy.value) return
  if (!canOrAdmin(PERM.CASE_UPDATE)) {
    state.error.value = '当前账号没有 case:update 权限，无法修改首页展示状态'
    return
  }
  const targetVisible = !isCaseVisible(item)
  visibilityBusy.value = item.protoId
  state.error.value = ''
  try {
    const updated = await outsourcedCaseApi.setVisibility(item.protoId, targetVisible)
    const nextVisible = updated.visible !== false
    state.cases.value = state.cases.value.map((row) =>
      row.protoId === updated.protoId ? { ...row, visible: nextVisible } : row,
    )
    invalidateCaseDetail(item.protoId)
    invalidatePublicCaseCache()
    flashFor(nextVisible ? `「${item.title}」已开启首页展示` : `「${item.title}」已设为仅直链可访问（首页隐藏）`)
  } catch (e) {
    const message = e instanceof Error ? e.message : '首页展示开关更新失败'
    state.error.value = `展示设置失败：${message}`
    window.alert(message)
  } finally {
    visibilityBusy.value = ''
  }
}

async function applyBatchVisibility(
  visible: boolean,
  target: { protoIds?: string[]; category?: string; problemType?: string; label: string },
) {
  if (visibilityBusy.value || batchVisibilityBusy.value) return
  if (!canOrAdmin(PERM.CASE_UPDATE)) {
    state.error.value = '当前账号没有 case:update 权限，无法批量修改首页展示状态'
    return
  }
  const hidesAll =
    !visible
    && !target.category
    && !target.problemType
    && (!target.protoIds || target.protoIds.length >= cases.value.length)
  if (
    hidesAll
    && !window.confirm('确认将全部案例从首页隐藏？隐藏后首页将不展示任何案例，仅可通过详情直链访问。')
  ) {
    return
  }
  batchVisibilityBusy.value = true
  state.error.value = ''
  try {
    const res = await outsourcedCaseApi.setVisibilityBatch({
      visible,
      protoIds: target.protoIds,
      category: target.category,
      problemType: target.problemType,
    })
    const touched = new Set(res.protoIds)
    state.cases.value = state.cases.value.map((row) =>
      touched.has(row.protoId) ? { ...row, visible: res.visible } : row,
    )
    for (const id of res.protoIds) invalidateCaseDetail(id)
    invalidatePublicCaseCache()
    flashFor(
      res.visible
        ? `${target.label}已开启首页展示（共 ${res.updated} 个案例）`
        : `${target.label}已从首页隐藏，直链仍可访问（共 ${res.updated} 个案例）`,
    )
  } catch (e) {
    const message = e instanceof Error ? e.message : '批量更新首页展示失败'
    state.error.value = `批量展示设置失败：${message}`
    window.alert(message)
  } finally {
    batchVisibilityBusy.value = false
  }
}

function batchToggleFiltered(visible: boolean) {
  if (!filteredCases.value.length) return
  void applyBatchVisibility(visible, {
    protoIds: filteredCases.value.map((item) => item.protoId),
    label: hasActiveFilter.value ? '当前筛选案例' : '全部案例',
  })
}

function toggleGroupVisibility(group: CaseVisibilityGroupSummary) {
  const targetVisible = !group.allVisible
  if (batchGroupField.value === 'category') {
    void applyBatchVisibility(targetVisible, {
      category: group.label,
      label: `赛别「${group.label}」`,
    })
    return
  }
  void applyBatchVisibility(targetVisible, {
    problemType: group.label,
    label: `主题型「${group.label}」`,
  })
}

async function submit() {
  // 新建与编辑是两个码：只有 case:update 的账号不能顺手造新案例
  const required = editing.value ? PERM.CASE_UPDATE : PERM.CASE_CREATE
  if (!canOrAdmin(required)) {
    formError.value = `当前账号没有 ${required} 权限，无法保存案例`
    return
  }
  formError.value = ''
  const problems: string[] = []
  if (videoBusy.value) problems.push('讲解视频还在上传中 请等上传完成后保存')
  if (videoError.value) problems.push('讲解视频上传未成功 请重新选择或移除视频')
  if (!form.title.trim()) problems.push('案例名称不能为空')
  else if (isCaseTitleOverLimit(form.title)) {
    titleLimitModalMessage.value = caseTitleLimitMessage(form.title)
    return
  }
  if (!form.summary.trim()) problems.push('简介不能为空（首页每张案例卡片都会显示这句简介）')
  else if (form.summary.trim().length > 500) problems.push('简介不能超过 500 字')
  if (!validateYear()) problems.push(yearError.value)
  if (!validateCategory()) problems.push(dictError.category)
  if (!validateProblemType()) problems.push(dictError.problemType)
  if (!validateProblemCode()) problems.push(dictError.problemCode)
  if (!editing.value) {
    const missing = missingSections()
    if (missing.length) problems.push(`${missing.join('、')}还没有上传文件（五个必填板块都提交后才能创建案例）`)
  }
  if (formFiles.result.some((file) => file.uploading)) {
    problems.push('成果文件还在上传中，请等上传完成后再保存')
  }
  if (formFiles.result.some((file) => file.error || (!file.token && !file.path && file.kind === 'binary' && !file.uploading))) {
    problems.push('有成果文件没有上传成功，请移除后重新选择')
  }
  if (formFiles.attachments.some((file) => file.uploading)) {
    problems.push('题目附件还在上传中，请等上传完成后再保存')
  }
  if (formFiles.attachments.some((file) => file.error || (!file.token && !file.path && file.kind === 'binary' && !file.uploading))) {
    problems.push('有附件没有上传成功，请移除后重新选择')
  }
  if (formFiles.original.some((file) => file.uploading)) {
    problems.push('原题文件还在上传中，请等上传完成后再保存')
  }
  if (formFiles.original.some((file) => file.error || (!file.token && !file.path && file.kind === 'binary' && !file.uploading))) {
    problems.push('有原题文件没有上传成功，请移除后重新选择')
  }
  if (problems.length) {
    formError.value = problems.join('；')
    return
  }

  saving.value = true
  try {
    syncAnimationSection()
    /*
     * 2026-10-26：不再自动重命名。
     * 以前每个文件都会被改成 <protoId>_<slug>_<板块>_<序号>_v<版本>.ext，
     * 于是每保存一次版本号 +1、文件名整批换掉，目录里同时躺着 v13/v15/v16/v18 好几代，
     * 谁也认不出哪个文件是什么。现在一律保留上传时的原名（重名即覆盖，等于「替换」语义）。
     * 只有在原名未知（老数据没有文件名）时才回落到 <板块>-<序号>。
     */
    const animationSegmentsJson = JSON.stringify(
      animationSegments.value.map((segment, index) => ({
        key: segment.key,
        label: segment.label,
        // 动画按段命名：global.html / problem1.html…，稳定、可读、覆盖式更新
        fileName: segment.html ? `${segment.key || `seg${index + 1}`}.html` : '',
        html: segment.html,
      })),
    )
    const filesPayload = (section: 'guide') =>
      JSON.stringify(
        formFiles[section].map((file, index) => ({
          ...file,
          order: index + 1,
        })),
      )
    const codePayload = JSON.stringify(
      flattenCodeFiles().map((file) => ({
        name: file.name,
        text: file.text,
        size: file.size,
        step: file.step,
        groupLabel: file.groupLabel,
        order: file.order,
        title: file.title,
        note: file.note,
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
      summary: form.summary.trim(),
      // 封面单走到 /cover 通道；这里只在已有封面时把当前值带回，避免 upsert 抹掉
      coverImage: form.coverImage || null,
      pinned: form.pinned,
      visible: form.visible,
      sections: {
        videoFile: videoFile.value,
        animation: form.sections.animation || null,
        animationSegments: animationSegmentsJson,
        guideFiles: filesPayload('guide'),
        codeFiles: codePayload,
        resultFiles: resultFilesPayload(),
        attachmentFiles: attachmentFilesPayload(),
        originalFiles: originalFilesPayload(),
        guide: form.sections.guide || null,
        // 代码正文由 codeFiles 承载（分组 + 原名）；不再写重复的单个主文件
        code: null,
        // 成果正文改由 resultFiles 承载（分类 + 二进制），不再写单个 result 文件
        result: null,
        replay: form.sections.replay || null,
        // 复现只有一个 HTML，文件名单独带过去，避免后端按旧规则重命名
        replayFileName: formFiles.replay[0]?.name || editing.value?.replayFileName?.split('/').pop() || null,
      },
    })
    const created = !editing.value
    const savedProtoId = form.protoId
    invalidateCaseDetail(savedProtoId)
    invalidatePublicCaseCache()
    await Promise.all([reloadOutsourcedCases(true), loadDicts()])
    dialogOpen.value = false
    flashFor(created ? '案例已创建，已同步到首页案例库' : '案例已更新')
  } catch (e) {
    formError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function removeCase(item: OutsourcedCaseCard) {
  if (!canOrAdmin(PERM.CASE_DELETE)) return
  const ok = window.confirm(
    `确认删除「${item.title}」？\n会同时删除数据库记录（含 entries 子表）与 public/cases/${item.protoId} 下的全部文件，不可恢复。`,
  )
  if (!ok) return
  try {
    await outsourcedCaseApi.remove(item.protoId)
    await Promise.all([reloadOutsourcedCases(true), loadDicts()])
    if (state.cases.value.some((row) => row.protoId === item.protoId)) {
      throw new Error('后端返回成功，但该案例仍在列表中；请检查 agents-backend-smyy 日志')
    }
    flashFor(`案例「${item.title}」已删除（数据库与本地文件）`)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}
</script>

<style scoped src="../styles/caseManagement.css"></style>
