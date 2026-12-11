import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/task-result')
fs.mkdirSync(out, { recursive: true })
const raw = ['问题二初析已完成，等待选择模型。',
  '[进度] 阶段=QB 完成=[问题二候选模型,初析正文] 进行中=[] 剩余=[模型选择,完整分析] 下步=请确认问题二使用的模型 状态=部分完成',
  '【TASK_RESULT】', '```yaml', 'status: PARTIAL', 'case_id: browser-fixture',
  'artifacts:', '  - sub-example/artifacts/case/questions/q02/candidate_models.json',
  'missing_inputs:', '  - path: analysis/facts.json', '    impact: 电价、负荷数据缺失，暂未计算实际成本',
  'next_action: 请在对话区说明问题二使用的模型', 'resumable: true', '```',
  '问题一已通过，问题二等待模型选择。'].join('\n')
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>交接输出过滤验证</title>
<style>body{margin:30px;background:#f5f9f9;font-family:'Microsoft YaHei',sans-serif}main{max-width:900px;background:white;border:1px solid #deeeee;border-radius:18px;padding:26px}h1{font-size:20px;color:#123039}</style>
<main><h1>问题二分析</h1><div id="live"></div></main><script type="module">
import { liveMount,liveFeedOn,liveClose,liveRender } from '/src/utils/analysis/live/index.ts';
const el=document.querySelector('#live'),raw=${JSON.stringify(raw)};
liveMount(el);
for(const event of [{type:'TEXT_MESSAGE_START',messageId:'fixture'},{type:'TEXT_MESSAGE_CONTENT',messageId:'fixture',delta:raw},{type:'TEXT_MESSAGE_END',messageId:'fixture'}])liveFeedOn(el,event);
liveClose(el);liveRender(el);
const text=[...el.querySelectorAll('.lv-answer')].map(n=>n.textContent).join('');
const ok=!/TASK_RESULT|status:|case_id:|candidate_models.json|resumable:|\\[进度\\]/.test(text)&&text.includes('电价、负荷数据缺失')&&text.includes('问题二等待模型选择')&&Boolean(el.querySelector('details:not([open])'));
document.documentElement.dataset.verified=String(ok);
if(!ok)throw Error('交接输出过滤验证失败');
</script>`)

const browser = spawn(browserExecutable(), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + path.join(out, 'edge-profile'), '--window-size=1100,1100',
  '--screenshot=' + path.join(out, 'edge.png'), '--dump-dom', '--timeout=12000', '--virtual-time-budget=2500',
  'http://localhost:5181/.artifacts/verify/task-result/index.html',
], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let dom = '', stderr = ''
browser.stdout.on('data', data => { dom += data })
browser.stderr.on('data', data => { stderr += data })
const timer = setTimeout(() => browser.kill(), 25000)
try {
  const code = await new Promise((resolve, reject) => { browser.on('exit', resolve); browser.on('error', reject) })
  fs.writeFileSync(path.join(out, 'dom.html'), dom)
  fs.writeFileSync(path.join(out, 'edge.log'), stderr)
  if (code !== 0 || !dom.includes('data-verified="true"')) throw Error('Edge 未完成验证，退出码 ' + code)
  console.log('Edge 实际渲染验证通过：正文无协议，缺口与下一步保留，原文默认折叠')
  console.log('截图：' + path.join(out, 'edge.png'))
} finally { clearTimeout(timer) }
