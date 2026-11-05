/** 平台截取首条消息作为任务名，题名或用户原话必须放在指令之前。 */
export function agentOpening(title: string, userInput = ''): string {
  return userInput.trim() || title.trim() || '数学建模任务'
}

export function buildSessionReadyPrompt(opening: string): string {
  return `${opening}\n\n（站点自动消息）以上是本次任务的题目或用户输入，附件尚未上传。请只回复「就绪」两个字，不要做任何分析。`
}
