/* eslint-disable */
// @ts-nocheck
/* 沙箱衔接：去程交接单与回程回执。 */
import { QUIZ } from '../data/ui'
import { CASE_CODE_FILES, CASE_DATA_FILES } from '../detail'
import { gotoSandboxArtifacts, gotoSandboxCode, gotoSandboxRun } from '../hooks'
import { esc, fmt, toast } from '../shared/dom'
import { runtime } from '../shared/state'
import { codeRealOf } from './channels'
import { pushMsg } from './chat'
import { mkey } from './state'

/** 「去实训平台运行」按钮 —— 复现对话里代码出现后给的那条去沙箱的路。
 *
 *  为什么不在这里判沙箱环境：按需求这个入口必须稳定出现（用户看到代码就该看到它）；
 *  真的没有环境时由 openSandboxRun 的原路给一句提示，比按钮时有时无好解释。 */
export function sandboxRunBtn(qn, label) {
  var q = QUIZ[qn] || {}
  var codeName = codeRealOf(qn)?.mainName || q.codeName || 'main.py'
  return '<button class="abtn pri" data-qn="' + qn + '" onclick="openSandboxRun(this)">' +
    esc(label || '去实训平台运行') + (label ? '' : '（' + esc(codeName) + '）') + '</button>'
}

/** inline onclick 的两个入口 —— 原型那套 HTML 只在 window 上找名字 */
/** 「去实训平台运行」：切到沙箱。点过之后按钮文案改成「在沙箱上运行」，
 *  这样从沙箱回到这条对话时，一眼看得出这份代码已经进过沙箱。 */
export function openSandboxRun(el) {
  var qn = -1
  if (el && el.getAttribute) qn = Number(el.getAttribute('data-qn'))
  else if (typeof el === 'number') qn = el
  if (!(qn >= 0)) return
  if (el && el.tagName === 'BUTTON' && el.textContent) el.textContent = '在沙箱上运行'
  gotoSandboxRun(qn, codeFilesOf(qn))
}

/**
 * 这一问的代码正文 —— 交给沙箱时一起带过去。
 *
 * 正常路径下沙箱能自己从会话产物里读到（同一个 caseId 同一个会话），
 * 但「产物还没落盘 / 进沙箱时换了会话 / 只生成了没写盘」这几档需要兜底；
 * 没有真实源码包时返回空数组，沙箱就只按 codeName 选中已有文件。
 */
export function codeFilesOf(qn) {
  var pkg = codeRealOf(qn)
  if (!pkg || !pkg.mainText) return []
  var main = pkg.mainPath || pkg.mainName || 'main.py'
  var out = [{ path: main, content: pkg.mainText }]
  var files = pkg.files || []
  for (var i = 0; i < files.length; i++) {
    var f = files[i]
    if (f && f.path && typeof f.content === 'string' && f.path !== main) out.push({ path: f.path, content: f.content })
  }
  return out
}

export function openSandboxArtifacts(sandboxId) { gotoSandboxArtifacts(sandboxId) }

/**
 * 案例详情页「代码」里的「在沙箱上运行」。
 *
 * 两种来源共用这一个入口：
 *   data-code-idx >= 0  管理员录入的案例代码（CASE_CODE_FILES 里那一条）
 *   data-code-idx = -1  内置样例的主程序（PY_CODE_CUR）
 *
 * 带**整批**文件过去、默认打开被点的那个：一问的代码常要 import 另一问的模块，
 * 只带一个文件进沙箱等于让它半路 ENOENT。
 */
export function openCaseCodeSandbox(btn) {
  var idx = -1
  if (btn && btn.getAttribute) idx = Number(btn.getAttribute('data-code-idx'))
  if (!(idx >= 0)) idx = -1
  var files = [], target = ''
  if (idx >= 0 && CASE_CODE_FILES[idx]) {
    for (var i = 0; i < CASE_CODE_FILES.length; i++) {
      var f = CASE_CODE_FILES[i]
      if (f && typeof f.text === 'string' && f.text) {
        files.push({ path: f.name || ('code' + (i + 1) + '.py'), content: f.text })
      }
    }
    target = CASE_CODE_FILES[idx].name || ''
  }
  if (!files.length && runtime.pyCodeCur) files = [{ path: 'main.py', content: runtime.pyCodeCur }]
  if (!files.length) { toast('这个案例还没有可运行的代码'); return }
  if (!target) target = files[0].path
  /* 连同赛题数据一起交给沙箱：只带代码不带数据，读者进去还是跑不动（2026-10-23） */
  var dataFiles = CASE_DATA_FILES.filter(function (f) { return f && f.url }).map(function (f) {
    return { name: f.name, url: f.url, size: f.size || 0 }
  })
  gotoSandboxCode({ files: files, codeName: target, label: '案例代码', dataFiles: dataFiles })
}

/** 沙箱跑完的回执 → 一条对话消息：退出码 + 产物清单 + 回沙箱的入口 */
export function pushSandboxResult(rcp) {
  if (!rcp) return
  var files = rcp.files || []
  var fmt = function (n) {
    if (!n) return ''
    if (n < 1024) return n + ' B'
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
    return (n / 1048576).toFixed(1) + ' MB'
  }
  var list = files.length
    ? '<ul class="sb-files">' + files.map(function (f) {
        return '<li><code>' + esc(f.path) + '</code><span>' + fmt(f.size) + '</span></li>'
      }).join('') + '</ul>'
    : '<p>这一趟没有产出文件。</p>'
  var code = (rcp.exitCode === null || rcp.exitCode === undefined) ? '未知' : rcp.exitCode
  pushMsg({ who: 'ai', html:
    '<h4>沙箱运行完成 · ' + esc(rcp.command || 'main.py') + '</h4>' +
    '<p>退出码 <b>' + esc(String(code)) + '</b> · 产出 <b>' + files.length + '</b> 个文件。它们留在沙箱会话里，清单已经同步回这条对话。</p>' +
    list +
    '<div class="run-acts"><button class="abtn pri" data-sb="' + esc(rcp.sandboxId || '') + '" onclick="openSandboxArtifacts(this.dataset.sb)">在沙箱中查看产物</button></div>' +
    '<p class="next">下一步：告诉我要怎么解读这批结果，或者直接说「继续」推进流程。</p>'
  }, mkey())
}
