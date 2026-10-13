/**
 * 实时对话通道 —— 单例状态机 + DOM 渲染
 *
 * 把一次 AG-UI run 的事件流，实时画进工作台对话区的一条气泡里。
 * 之前这条通道**只收产物**，事件流全丢，所以平台那边看得见的对话，站点这边看不见。
 *
 * ⚠️ 2026-10-08 定调（两次，口径合起来看）：
 *   - 直接铺：智能体写给用户的**正文**（`text`）、真出错（`error`）
 *   - 收起来：**思考与工具调用**折成一条默认收起的「思考过程」（`<details>`），
 *     想看时点开 —— 既不把对话变成日志查看器，又不至于让过程彻底不可见
 *   - 转圈只留一个：还没有过程可展开、或最后一块是正在流的正文时，补一个 `busyHTML`
 *
 * 两个必须守住的细节：
 *   ① **块要按顺序分段落** —— 连续的过程块合成一条折叠条，正文穿插其间，
 *      这样「说一句 → 干点活 → 再说一句」的节奏才对得上。
 *   ② **折叠条的展开态是用户的** —— 每次重画都是整块 innerHTML 重写，
 *      所以重画前先记下哪些 `[data-lv]` 是打开的，重画后原样恢复；
 *      否则用户刚点开的思考，会被 700ms 一次的进度轮询收回去。
 *
 * 为什么不放在 flow.ts 里：flow 那条纪律是「不碰 DOM」。这里是渲染器，
 * 注定要碰 DOM —— 单独一层，边界才清楚（blocks 归约 → 本文件渲染）。
 */

import type { AguiEvent } from '@/types/agui'
import {
  emptyStream,
  reduce,
  closeOpenBlocks,
  type LiveBlock,
  type LiveStream,
  type LiveThinkingBlock,
  type LiveToolBlock,
} from './blocks'
import { blockHTML, busyHTML, isLive, procFoldHTML } from './render'

export type { LiveBlock, LiveStream } from './blocks'
export { resultText } from './blocks'

/**
 * 每个对话容器一份流状态。
 *
 * 为什么不是单例：任务仓把工作台的对话区按任务分了桶（见 core.ts 桥接层的
 * workHost），实时区必须跟着分 —— 否则「A 还在跑，我去 B 看看」之后，
 * A 剩下的事件会画进 B 的对话里。容器是 key，节点一旦被回收，这份状态
 * 也跟着走（WeakMap），不用手工清理。
 */
const streams = new WeakMap<HTMLElement, LiveStream>()
/** 最近一次挂载的容器。只在 liveMount 时更新 —— 由它决定「新一轮 run 该画哪」 */
let mounted: HTMLElement | null = null

function streamOf(el: HTMLElement | null | undefined): LiveStream | null {
  if (!el) return null
  let s = streams.get(el)
  if (!s) {
    s = emptyStream()
    streams.set(el, s)
  }
  return s
}

/* ── 生命周期 ────────────────────────────────────────────────────────────── */

/**
 * 开始一轮 run：清空**这一轮宿主容器**里上一轮的内容，并把它交回调用方当凭据。
 *
 * 为什么要返回容器：一轮 run 的「宿主」必须在它开始的那一刻定下来。用户中途
 * 切到别的任务时 mounted 会变，但这一轮的事件流不能因此改道 —— 调用方拿着
 * 这个凭据调 liveFeed / liveClose，就永远写在自己那块对话区里。
 *
 * @param userText 触发这一轮的用户输入（自动发起的 run 传空）
 */
export function liveBegin(userText = ''): HTMLElement | null {
  const box = mounted
  const s = streamOf(box)
  if (s) {
    s.blocks = []
    s.events = 0
    s.closed = false
    s.userText = userText
    s.startedAt = Date.now()
  }
  if (box) box.innerHTML = ''
  return box
}

/** 喂一个 AG-UI 事件（box 缺省=最近挂载的那个容器） */
export function liveFeed(ev: AguiEvent, box?: HTMLElement | null): void {
  const s = streamOf(box ?? mounted)
  if (!s) return
  if (!s.startedAt) s.startedAt = Date.now()
  reduce(s, ev)
}

/**
 * 收尾。**不改状态为「已关闭」以外的任何东西** ——
 * 真正的「活干完了」由 flow 决定（异步编排型智能体会先关流、后写产物）。
 */
export function liveClose(box?: HTMLElement | null): void {
  const s = streamOf(box ?? mounted)
  if (!s) return
  closeOpenBlocks(s)
  s.closed = true
}

/** 彻底清掉某个容器的实时记录（换题、退出工作台）；缺省=最近挂载的那个 */
export function liveReset(box?: HTMLElement | null): void {
  const el = box ?? mounted
  if (!el) return
  streams.delete(el)
  el.innerHTML = ''
}

/** 这一轮有没有内容可显示（正文 / 错误 / 过程块都算） */
export function liveActive(box?: HTMLElement | null): boolean {
  /* 注意别只认正文与错误：跑完一轮只有工具调用、它没来得及说话是常态 ——
     那种时候气泡里那条「思考过程」也该留下，否则用户点开什么都看不到 */
  const s = streamOf(box ?? mounted)
  return !!s && s.blocks.length > 0
}

/** 这一轮是不是已经收到 RUN_FINISHED */
export function liveClosed(box?: HTMLElement | null): boolean {
  return !!streamOf(box ?? mounted)?.closed
}

export function liveBlocks(box?: HTMLElement | null): LiveBlock[] {
  return streamOf(box ?? mounted)?.blocks ?? []
}

/** 思考段数与工具次数（只用于判断「还在不在干活」，不再上屏） */
export function liveCounters(box?: HTMLElement | null): { think: number; tools: number } {
  let think = 0
  let tools = 0
  for (const b of streamOf(box ?? mounted)?.blocks ?? []) {
    if (b.kind === 'thinking') think += 1
    else if (b.kind === 'tool') tools += 1
  }
  return { think, tools }
}

/* ── DOM 渲染 ────────────────────────────────────────────────────────────── */

/**
 * 把实时区挂到某个容器上。传 null 卸载。
 * 这是我们唯一更新「当前容器」的地方 —— 它决定下一轮 run 往哪画。
 */
export function liveMount(el: HTMLElement | null): void {
  if (el === mounted) return
  mounted = el
  if (mounted) {
    streamOf(mounted)
    mounted.innerHTML = ''
  }
}

/**
 * 刷新。由桥接层的轮询调用（也可在事件回调里调）。
 * 传容器时以参数为准（气泡重建后旧引用会失效），且**不改「当前容器」** ——
 * 否则别条任务的一次刷新会把「下一轮 run 该画哪」带偏。
 */
export function liveRender(target?: HTMLElement | null): void {
  const el = target ?? mounted
  if (!el) return
  ensureLiveStyle()

  const s = streamOf(el)
  if (!s) return

  const html = streamHTML(s, Date.now())
  if (el.innerHTML === html) return
  /* 整块重写会把用户的展开态一起冲掉 —— 先记后补 */
  const open = openState(el)
  el.innerHTML = html
  restoreOpen(el, open)
}

/** 块列表 → 一轮对话的 HTML：过程折成折叠条，正文与错误直接铺 */
function streamHTML(s: LiveStream, now: number): string {
  const parts: string[] = []
  let buf: Array<LiveThinkingBlock | LiveToolBlock> = []
  let foldIdx = 0

  const flush = (): void => {
    if (!buf.length) return
    parts.push(`<div class="lv-block">${procFoldHTML(buf, now, foldIdx)}</div>`)
    foldIdx += 1
    buf = []
  }

  for (const b of s.blocks) {
    if (b.kind === 'thinking' || b.kind === 'tool') {
      buf.push(b)
      continue
    }
    flush()
    if (b.kind === 'text' || b.kind === 'error') parts.push(`<div class="lv-block">${blockHTML(b, now)}</div>`)
  }

  const tail = s.blocks[s.blocks.length - 1]
  const tailIsProc = !!tail && (tail.kind === 'thinking' || tail.kind === 'tool') && isLive(tail)
  flush()

  /* 还在干活、且转圈没画在折叠条里 → 补一个独立的 */
  if (!s.closed && !tailIsProc && pending(s)) parts.push(busyHTML(s.startedAt, now))
  return parts.join('')
}

/** 记下当前哪些折叠条是打开的（data-lv → 是否 open） */
function openState(el: HTMLElement): Map<string, boolean> {
  const m = new Map<string, boolean>()
  el.querySelectorAll<HTMLElement>('[data-lv]').forEach((d) => {
    m.set(d.dataset.lv ?? '', d.hasAttribute('open'))
  })
  return m
}

/** 重画后把展开态补回去。没记过的（新出现的块）保持默认收起 */
function restoreOpen(el: HTMLElement, m: Map<string, boolean>): void {
  if (!m.size) return
  el.querySelectorAll<HTMLElement>('[data-lv]').forEach((d) => {
    const want = m.get(d.dataset.lv ?? '')
    if (want === undefined) return
    if (want) d.setAttribute('open', '')
    else d.removeAttribute('open')
  })
}

/** 还有活没干完吗：没有任何块（刚开始）/ 最后一块还在变 */
function pending(s: LiveStream): boolean {
  if (!s.blocks.length) return !!s.startedAt
  return isLive(s.blocks[s.blocks.length - 1])
}

/* ── 样式（自己注入，不动生成物那套 CSS） ─────────────────────────────────── */

const STYLE_ID = 'smyy-live-style'

/**
 * 把对话流那张样式表挂到 head（幂等）。
 *
 * ⚠️ **导出的理由**（2026-10-12）：它原来只由 liveRender 懒注入 —— 页面刷新后，
 *    工作台的对话区是从任务快照整块 innerHTML 贴回来的，那一刻没有任何渲染函数
 *    被调用，这张表就不在 head 里，于是快照里那堆 lv-* 节点（正文 / 列表 / 折叠的
 *    思考过程 / 工具明细）全部掉回浏览器默认样式。用户看到的就是「对话内容没样式」。
 *    现在由页面外壳挂载时统一补一次（见 utils/analysis/styles.ts）。
 */
export function ensureLiveStyle(): void {
  if (typeof document === 'undefined') return
  const prev = document.getElementById(STYLE_ID)
  if (prev) {
    /* 2026-10-12 补：**光看 id 在不在是不够的**。
       一份文档活久了（HMR 更新过模块、或这页压根没重载），head 里那张 <style> 是
       **旧版本的**：id 还在、内容却不是现在的 —— 于是新标记配旧样式，页面上就表现为
       「对话内容没样式」（或只掉一部分）。id 命中就 return 会让这种错位**永久**存在，
       因为每次调用都只会早退。内容一致才放过；不一致就换掉。 */
    if (prev.textContent === LIVE_CSS) return
    prev.remove()
  }
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = LIVE_CSS
  document.head.appendChild(el)
}

/** 站点配色：青绿主色 / 墨色文字 / 浅底 */
const LIVE_CSS = `
.lv-stream{display:flex;flex-direction:column;gap:8px;margin:10px 0 2px}
.lv-block{display:block}
.lv-busy{display:flex;align-items:center;gap:8px;padding:4px 0 2px;color:#57727c;font-size:12.5px;line-height:1.5}
.lv-spin{width:13px;height:13px;flex:0 0 auto;border:1.6px solid #cde6e3;border-top-color:#12a594;border-radius:50%;animation:lv-rotate .8s linear infinite}
@keyframes lv-rotate{to{transform:rotate(360deg)}}
.lv-answer{font-size:13.5px;line-height:1.8;color:#123039}
.lv-answer p{margin:7px 0}
.lv-answer .lv-h{margin:12px 0 6px;color:#0b2e36;font-weight:600}
.lv-answer .lv-ul,.lv-answer .lv-ol{margin:6px 0;padding-left:20px}
.lv-answer li{margin:3px 0}
.lv-answer code{padding:1px 5px;border-radius:4px;background:#eef6f5;color:#0b6e68;font-size:12.5px}
.lv-answer strong{color:#0b2e36}
.lv-code{margin:6px 0;padding:9px 11px;border-radius:7px;background:#0f2a30;color:#d6ecea;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.65;overflow-x:auto;white-space:pre-wrap;word-break:break-word}
.lv-table{width:100%;margin:7px 0;border-collapse:collapse;font-size:12.5px}
.lv-table th,.lv-table td{border:1px solid #dfeaea;padding:5px 8px;text-align:left}
.lv-table th{background:#f0f8f7;color:#0b6e68;font-weight:600}
.lv-muted{margin:4px 0;color:#9fb0b4;font-size:12.5px}
.lv-error{margin:8px 0;padding:9px 11px;border:1px solid #e7b7b0;border-left-width:3px;border-radius:7px;background:#fdf4f2;color:#a5352a;font-size:12.5px;line-height:1.7}
.lv-error b{display:block;margin-bottom:3px}
/* 思考过程：默认收起，点开才看明细 —— 收着是为了对话不变成日志，能展开是为了别把过程藏死 */
.lv-think{margin:2px 0 6px;border:1px solid #e2eeed;border-radius:8px;background:#fafdfd}
.lv-think>summary{display:flex;align-items:center;gap:7px;padding:6px 10px;list-style:none;cursor:pointer;color:#57727c;font-size:12px;line-height:1.55}
.lv-think>summary::-webkit-details-marker{display:none}
.lv-think>summary::after{content:'展开';margin-left:auto;flex:0 0 auto;color:#8fa5a9;font-size:11px}
.lv-think[open]>summary::after{content:'收起'}
.lv-think>summary:hover{color:#0b6e68}
.lv-proc{padding:2px 10px 9px;border-top:1px dashed #e2eeed}
.lv-thought{padding:6px 0;color:#3d6570;font-size:12.5px;line-height:1.75;white-space:pre-wrap;word-break:break-word}
.lv-tool{display:flex;align-items:baseline;gap:8px;padding:5px 0;font-size:12px;color:#123039}
.lv-tool b{flex:0 0 auto;color:#0b6e68;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.lv-tool .lv-args{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#57727c}
.lv-tool em{flex:0 0 auto;padding:0 6px;border-radius:999px;background:#eef6f5;color:#0b6e68;font-style:normal;font-size:11px;line-height:16px}
.lv-tool.error em{background:#fdf4f2;color:#a5352a}
.lv-tout{margin:0 0 7px;padding:8px 10px;border-radius:6px;background:#f2f7f7;color:#3d6570;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:260px;overflow:auto}
`
