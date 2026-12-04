/**
 * 原型样式的按需挂载
 *
 * 为什么不用「直接 import 一份全局 scss」：
 *   原型那 44K 样式是单页应用的全局样式，里面有 `.card` `.chat` `.panel`
 *   `.stream` `.chip` `.note` `.msg` `.hint` `.meta` 等通用类名 —— 实测与
 *   smyy 沙箱模块的类名有 17 个重叠。全局引入会静默改掉沙箱页面的观感，
 *   而且这种回归「看起来没报错」，最难查。
 *
 * 做法：用 Vite 的 `?inline` 拿到编译后的 CSS 字符串，自己在需要的时候
 *   插一个 <style>，离开时删掉。零 CSS 转换（不写选择器前缀那种会把样式
 *   改坏的活），完全可逆。
 *
 * 代价：45K CSS 会作为字符串进主 bundle。相对「样式互相污染」，这个代价划算。
 *
 * 手机端覆盖层（mobile.scss）跟着原型样式同进同出：它是原型的补充，
 *   单独全局引入同样会碰到沙箱，而且会脱离「进站点才生效」这条边界。
 */

import caseVideoCss from './caseVideo.scss?inline'
import caseOriginalCss from './caseOriginal.scss?inline'
import caseDisplayCss from './caseDisplay.scss?inline'
import prototypeCss from './prototype.scss?inline'
import approvalCss from './workbenchApproval.scss?inline'
import mobileCss from './mobile.scss?inline'
import caseMathCss from './caseDocumentMath'
import caseDocumentCss from './caseDocument.css?inline'
import caseSupportCss from './caseSupportPreview.scss?inline'
import sitePolishCss from './sitePolish.scss?inline'
import wholeAnimationCss from './wholeAnimation.scss?inline'

let styleEl: HTMLStyleElement | null = null
let mobileEl: HTMLStyleElement | null = null

/**
 * ⚠ 2026-10-22 用户要求恢复：这里曾经在窄屏下给右栏 `#wrail` 加 `min` 类、
 *   让它一进工作台就默认收起成 46px 的 tab 条。用户认定这改变了「进入工作台
 *   的默认状态」，已按原样撤销 —— 右栏展开与否完全交回原型自己的 rail-min
 *   切换（core.ts），本文件只管样式，不再插手默认状态。
 */

/** 挂载原型样式（幂等：重复调用只插一次） */
export function mountPrototypeCss(): void {
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.setAttribute('data-smyy', 'prototype-css')
    styleEl.textContent = prototypeCss + approvalCss + caseMathCss + caseDocumentCss + caseSupportCss + sitePolishCss + wholeAnimationCss + caseVideoCss + caseOriginalCss + caseDisplayCss
    document.head.appendChild(styleEl)
  }
  if (!mobileEl) {
    mobileEl = document.createElement('style')
    mobileEl.setAttribute('data-smyy', 'mobile-css')
    mobileEl.textContent = mobileCss
    document.head.appendChild(mobileEl)
  }
}

/** 卸载原型样式，恢复其他模块的样式环境 */
export function unmountPrototypeCss(): void {
  styleEl?.remove()
  styleEl = null
  mobileEl?.remove()
  mobileEl = null
}
