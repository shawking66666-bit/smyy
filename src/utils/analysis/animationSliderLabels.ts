export function withSliderAriaLabels(html: string): string {
  const binding = "input.setAttribute('aria-label',label.textContent||id);"
  // 只升级已核对的旧版教学渲染器；新版模板已有绑定，其他动画不改写。
  if (!html.includes('function blockSlider(b,wrap)') || html.includes(binding)) return html
  const paintLabel = "label.textContent=formatTemplate(b.label||'',current);"
  return html.replace(paintLabel, `${paintLabel}\n    ${binding}`)
}
