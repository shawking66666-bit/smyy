import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/question-analysis')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>逐问产物筛选验证</title>
<style>body{margin:30px;background:#f5fafa;font-family:'Microsoft YaHei',sans-serif}main{max-width:760px;padding:22px;background:white;border:1px solid #dbeeee;border-radius:16px}</style>
<main id="wall"></main><script type="module">
import {wallHTML,ensureArtifactStyle} from '/src/utils/analysis/artifact/render.ts';
import {resolveQuestionAnalyses} from '/src/utils/analysis/artifact/questionAnalysis.ts';
const make=(path,size=18000)=>({name:path.split('/').pop(),path,size,updatedAt:100});
const finals=[1,2,3,4].map(q=>make('sub-final-'+q+'/artifacts/case/questions/q0'+q+'/analysis_v1.1.md'));
const initial=make('sub-initial/artifacts/case/questions/q04/analysis_v1.0.md',2700);
const files=await resolveQuestionAnalyses([...finals,initial,make('artifacts/case/analysis/analysis_v1.0.md',47000),make('artifacts/case/analysis/input_digest.md',22000)],async()=>null);
ensureArtifactStyle();document.querySelector('#wall').innerHTML=wallHTML({files,loading:false,loaded:true,error:''});
const cards=[...document.querySelectorAll('.art-item')];
const ok=cards.length===6&&finals.every(f=>cards.some(c=>c.dataset.path===f.path))&&!cards.some(c=>c.dataset.path===initial.path)&&cards.filter(c=>c.dataset.label==='问题四分析').length===1;
document.documentElement.dataset.verified=String(ok);if(!ok)throw Error('逐问产物显示回归');
</script>`)
const browser = spawn(browserExecutable(), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + path.join(out, 'edge-profile'), '--window-size=1000,1050',
  '--screenshot=' + path.join(out, 'edge.png'), '--dump-dom', '--timeout=12000', '--virtual-time-budget=2500',
  'http://localhost:5181/.artifacts/verify/question-analysis/index.html',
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
  console.log('Edge 验证通过：四问稿件全部展示、问题四只显示 v1.1、全局分析与输入摘要保留，共 6 项')
} finally { clearTimeout(timer) }
