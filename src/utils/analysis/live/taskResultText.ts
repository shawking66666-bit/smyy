const STATUS_LABELS: Record<string, string> = {
  COMPLETED: '已完成', PARTIAL: '部分完成', BLOCKED: '已阻塞', FAILED: '未完成', NEEDS_INPUT: '需要补充信息',
}
const FIELD_LABELS: Record<string, string> = {
  summary: '本次说明', reason: '原因', error: '失败原因', blocking: '阻塞事项',
  missing_inputs: '输入缺口及影响', missing_artifacts: '待补充内容', remaining: '后续待办', next_action: '下一步',
}

/** 只提取交接协议的语义字段；完整原文仍在过程详情与消息数据中。 */
export function taskResultText(content: string): string {
  const body = content.split('\n').filter(line => !/^\s*(?:【\/?TASK_RESULT(?:_END)?】|`{3,}|~{3,})/.test(line)).join('\n').trim()
  let status = ''
  const fields = new Map<string, string[]>()
  const add = (key: string, value: string): void => {
    const text = value.trim().replace(/^(['"])(.*)\1$/, '$2')
    if (!text || ['[]', '{}', 'null', '|', '>', '|-', '>-'].includes(text)) return
    fields.set(key, [...(fields.get(key) ?? []), text])
  }
  if (body.startsWith('{')) {
    try {
      const data = JSON.parse(body) as Record<string, unknown>
      status = typeof data.status === 'string' ? data.status : ''
      for (const key of Object.keys(FIELD_LABELS)) {
        const value = data[key]
        if (typeof value === 'string') add(key, value)
        else if (Array.isArray(value)) {
          for (const item of value) {
            if (typeof item === 'string') add(key, item)
            else if (item && typeof item.impact === 'string') add(key, item.impact)
          }
        }
      }
    } catch { /* 未闭合 JSON 仍尝试读取按行可识别的协议字段。 */ }
  }
  if (!status && !fields.size) {
    let field = ''
    for (const line of body.split('\n')) {
      const head = /^([a-z_]+):\s*(.*)$/.exec(line)
      if (head) {
        field = head[1]
        if (field === 'status') status = head[2].trim().replace(/^['"]|['"]$/g, '')
        else if (FIELD_LABELS[field]) add(field, head[2])
      } else if (FIELD_LABELS[field]) {
        const impact = /^\s+(?:-\s+)?impact:\s*(.*)$/.exec(line)
        if (impact) add(field, impact[1])
        else if (/^\s+-\s+/.test(line) && !/^\s+-\s+[a-z_]+:/.test(line)) add(field, line.replace(/^\s+-\s+/, ''))
        else if (/^\s+\S/.test(line) && !/^\s+(?:-\s+)?[a-z_]+:/.test(line)) add(field, line.trim())
      }
    }
  }
  return [
    `**任务回报${status ? `：${STATUS_LABELS[status] ?? status}` : ''}**`,
    ...[...fields].map(([key, values]) => `${FIELD_LABELS[key]}：${values.join('；')}`),
    ...(!status && !fields.size ? ['交接原文已收起，可在过程详情中查看'] : []),
  ].join('\n\n')
}
