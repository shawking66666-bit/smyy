import fs from 'node:fs'
import path from 'node:path'

export function updateConversationSession(source) {
  if (source.includes('H.reconnect(ref,workHost());\n        if(H.reuse)')) return source
  const before = `      if(ref&&H.reuse) H.reuse(ref).finally(function(){
        if(runtime.workHostId===t.id&&H.reconnect) H.reconnect(ref,workHost());
      });`
  const legacy = '      if(ref&&H.reuse) H.reuse(ref);'
  const after = `      if(ref){
        if(H.reconnect) H.reconnect(ref,workHost());
        if(H.reuse) H.reuse(ref).catch(function(){});
      }`
  if (source.includes(before)) return source.replace(before, after)
  if (source.includes(legacy)) return source.replace(legacy, after)
  throw new Error('会话恢复入口已变化，停止生成')
}

export function updateConversationChat(source) {
  if (source.includes("res?.pending?'正在接回后台输出'")) {
    return source.replace('    if(res?.pending){\n      if(H.liveRender)', "    if(res?.pending){\n      el.dataset.receiptPending='true';\n      if(H.liveRender)")
  }
  const before = "if(heading) heading.textContent=res&&res.ok?'智能体回复':'本轮回复未完成';"
  const after = "if(heading) heading.textContent=res?.pending?'正在接回后台输出':res&&res.ok?'智能体回复':'本轮回复未完成';"
  if (!source.includes(before)) throw new Error('对话回执入口已变化，停止生成')
  source = source.replace(before, after)
  const anchor = '    if(res?.retryGate){'
  if (!source.includes(anchor)) throw new Error('对话回执分支已变化，停止生成')
  return source.replace(anchor, `    if(res?.pending){
      el.dataset.receiptPending='true';
      if(H.liveRender) H.liveRender(liveBox);
      return res;
    }
${anchor}`)
}

export function generateConversationRecovery(root) {
  for (const [name, update] of [['session.ts', updateConversationSession], ['chat.ts', updateConversationChat]]) {
    const file = path.join(root, 'src/legacy/prototype/workbench', name)
    const raw = fs.readFileSync(file, 'utf8')
    const source = raw.replace(/\r\n/g, '\n')
    const next = update(source)
    if (source !== next) fs.writeFileSync(file, raw.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next)
  }
}
