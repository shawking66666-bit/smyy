import fs from 'node:fs'
import path from 'node:path'

export function updateAnimationSession(source) {
  return source.replace('        if(A2.reset) A2.reset();\n', '')
    .replace('A2.reuse(aref).then(function(ok){\n          if(ok)',
      'A2.reuse(aref).then(function(ok){\n          if(runtime.workHostId!==t.id) return;\n          if(ok)')
}

export function updateAnimationChannels(source) {
  if (source.includes('var animTaskId=runtime.workHostId;')) return source
  const before = `  A.reuse(ref).then(function(ok){
    if(ok){ runtime.animRealOn=true; animRealRegister(); animRailRender(); }
    else A.start(ref);
  }).catch(function(){ A.start(ref); });`
  const after = `  var animTaskId=runtime.workHostId;
  A.reuse(ref).then(function(ok){
    if(runtime.workHostId!==animTaskId) return;
    if(ok){ runtime.animRealOn=true; animRealRegister(); animRailRender(); }
    else A.start(ref);
  }).catch(function(){ if(runtime.workHostId===animTaskId) A.start(ref); });`
  if (!source.includes(before)) throw new Error('动画恢复入口结构已变化')
  return source.replace(before, after)
}

export function generateAnimationIsolation(root) {
  for (const [name, update] of [['session.ts', updateAnimationSession], ['channels.ts', updateAnimationChannels]]) {
    const file = path.join(root, 'src/legacy/prototype/workbench', name)
    const raw = fs.readFileSync(file, 'utf8')
    const source = raw.replace(/\r\n/g, '\n')
    const next = update(source)
    if (source !== next) fs.writeFileSync(file, raw.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next)
  }
}
