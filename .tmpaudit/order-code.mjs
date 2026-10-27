/**
 * 给 p3（微网）的 16 个代码文件写运行顺序与说明。
 *
 * 顺序不是照文件名排的，是按文件之间的读写依赖推出来的：
 *   预处理(01/07/03) → 问题一(02) → 问题二(08→16→09)
 *   → 预测缓存(10) → 问题三(11→12) → 问题四-2(05→06→04) → 问题四-3(13→14→15)
 *
 * needsEnv：该文件依赖沙箱（浏览器 Pyodide）装不上的包或能力，标出来让读者别白试。
 *
 * 只提交 sections.codeFiles，且条目不含 text —— 后端 storeFiles 对无 text 的条目
 * 原样保留，所以磁盘上的 16 个 .py 一个字节都不会被重写。
 */
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:8081'
const TOKEN = fs.readFileSync('.tmpaudit/token.txt', 'utf8').trim()
const PROTO = 'p3'
const auth = { Authorization: `Bearer ${TOKEN}` }

/** 原文件名序号 → { order, title, note, needsEnv } */
const PLAN = {
  1: { order: 1, title: '附件1 数据预处理', note: '电价与储能基础数据清洗，产出 附件1_预处理后.xlsx', needsEnv: false },
  7: { order: 2, title: '附件2 数据预处理', note: '负载与光伏原始序列清洗，产出 附件2_预处理后.xlsx', needsEnv: false },
  3: { order: 3, title: '附件4 数据预处理', note: '24 小时电价表清洗与时段扩展，产出 附件4_预处理后.xlsx', needsEnv: false },
  2: { order: 4, title: '问题一 · 储能日内调度', note: '自由初始电量与固定 6000 两方案对比，产出 result1_*.xlsx 与图 1~3', needsEnv: false },
  8: { order: 5, title: '问题二 · 主求解', note: '随机森林逐月滚动预测 + 日内优化，产出 result2.xlsx 与灵敏度/策略对比图', needsEnv: true },
  16: { order: 6, title: '问题二 · 附：训练量诊断', note: '对比随机森林与 lag-7 兜底随训练天数的表现，给出 RF_MIN_TRAIN_DAYS 的取值依据', needsEnv: true },
  9: { order: 7, title: '问题二 · 结果可视化', note: '读 result2.xlsx，出购电量热力图、月度统计、费用构成等 5 张图', needsEnv: false },
  10: { order: 8, title: '问题三四 · 预测缓存', note: '附件3 光伏预报插值 + 逐月负荷预测，产出 forecast_cache_full.pkl（问题三、四的前置）', needsEnv: true },
  11: { order: 9, title: '问题三 · 主求解', note: '读缓存做 checkpoint 阶梯实验，产出 result3.xlsx 与 问题3_辅助实验结果.json', needsEnv: true },
  12: { order: 10, title: '问题三 · 结果可视化', note: '读 result3.xlsx、缓存与辅助 json，出费用构成、阶梯实验、灵敏度等 6 张图', needsEnv: false },
  5: { order: 11, title: '问题四-2 · 主求解', note: '波动电价下 alpha 扫描与策略对比，产出 result4-2.xlsx 与对比主表', needsEnv: true },
  6: { order: 12, title: '问题四-2 · 结果可视化', note: '读 4-2 预测结果，出电价特征、典型日购电与储能、月度统计等 5 张图', needsEnv: false },
  4: { order: 13, title: '问题四-2 · 与问题二对比', note: '读 result2.xlsx 与 4-2 预测结果，产出问题二 vs 问题四的对比指标表', needsEnv: false },
  13: { order: 14, title: '问题四-3 · 预测缓存', note: '波动电价场景的负荷/光伏预测，产出 forecast_cache_43.pkl', needsEnv: true },
  14: { order: 15, title: '问题四-3 · 主求解', note: '读缓存做 checkpoint 阶梯实验，产出 result4-3.xlsx', needsEnv: true },
  15: { order: 16, title: '问题四-3 · 结果可视化', note: '读 result4-3.xlsx 与电价，出费用构成、月度分布、指定日期购电对比', needsEnv: false },
}

async function getJson(url, init) {
  const res = await fetch(url, init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${url} → ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

async function main() {
  const cur = await getJson(`${BASE}/api/smyy/cases/${PROTO}`)
  const codes = JSON.parse(cur.codeFilesJson || '[]')
  console.log(`当前 ${codes.length} 个代码文件，版本 v${cur.version}`)

  const out = codes.map((f) => {
    const m = /_(\d+)_v\d+\.py$/.exec(f.name || '')
    const idx = m ? Number(m[1]) : 0
    const meta = PLAN[idx]
    if (!meta) {
      console.warn(`⚠ 没有为 ${f.name} 定义顺序，保留原样`)
      return f
    }
    return {
      name: f.name,
      path: f.path,
      ...(f.url ? { url: f.url } : {}),
      ...(f.size != null ? { size: f.size } : {}),
      order: meta.order,
      title: meta.title,
      note: meta.note,
      needsEnv: meta.needsEnv,
    }
  })

  const missing = Object.keys(PLAN).filter((k) => !codes.some((f) => new RegExp(`_0*${k}_v\\d+\\.py$`).test(f.name || '')))
  if (missing.length) console.warn(`⚠ 库里找不到这些序号的文件：${missing.join(', ')}`)

  const saved = await getJson(`${BASE}/api/smyy/admin/cases`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protoId: PROTO,
      title: cur.title,
      tag: cur.tag,
      year: cur.year,
      category: cur.category,
      problemType: cur.problemType,
      problemCode: cur.problemCode,
      pinned: cur.pinned,
      sections: { codeFiles: JSON.stringify(out) },
    }),
  })

  const after = JSON.parse(saved.codeFilesJson || '[]').sort((a, b) => (a.order || 0) - (b.order || 0))
  console.log(`\n已写入 v${saved.version}，按 order 排序：`)
  for (const f of after) {
    console.log(`  ${String(f.order || 0).padStart(2)}. ${f.title || '(无标题)'}${f.needsEnv ? ' [需完整环境]' : ''}`)
    console.log(`      ${f.name} → ${f.path}`)
  }

  /* 回归：磁盘文件还在、数据还在 */
  const again = await getJson(`${BASE}/api/smyy/cases/${PROTO}`)
  const dataN = JSON.parse(again.resultFilesJson || '[]').filter((x) => (x.category || 'paper') === 'data').length
  console.log(`\n回归：数据文件 ${dataN} 个（应为 9），代码 ${JSON.parse(again.codeFilesJson || '[]').length} 个（应为 16）`)
}

main().catch((e) => {
  console.error('失败：', e.message)
  process.exit(1)
})
