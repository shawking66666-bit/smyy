export interface AnimationSegmentSeed {
  key: string
  label: string
  fileName: string
  html: string
}

export interface SeedCaseContent {
  protoId: string
  title: string
  tag: string
  category: string
  sections: { guide: string; animation: string; animationSegments?: string; code: string; result: string }
}

async function loadText(path: string): Promise<string> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`读取案例文件失败：${path}`)
  return response.text()
}

export async function buildSemFileSeed(): Promise<SeedCaseContent> {
  const sources = [
    { key: 'global', label: '全局分析', path: '/cases/p5/anims/emod-0.html' },
    { key: 'problem1', label: '问题一', path: '/cases/p5/anims/emod-1.html' },
    { key: 'problem2', label: '问题二', path: '/cases/p5/anims/emod-2.html' },
    { key: 'problem3', label: '问题三', path: '/cases/p5/anims/emod-3.html' },
    { key: 'problem4', label: '问题四', path: '/cases/p5/anims/emod-4.html' },
  ]
  const segments: AnimationSegmentSeed[] = []
  for (const item of sources) {
    segments.push({
      key: item.key,
      label: item.label,
      fileName: `p5_sem-ad-optimization_animation_${item.key}_v1.html`,
      html: await loadText(item.path),
    })
  }
  return {
    protoId: 'p5', title: 'SEM 广告投放策略优化', tag: '2026国赛E题', category: '国赛专科',
    sections: {
      guide: '',
      animation: segments[0]?.html || '',
      animationSegments: JSON.stringify(segments),
      code: '',
      result: '',
    },
  }
}

/* 案例库种子只占位题目信息，正文一律由「案例管理」上传。 */
export const outsourcedCaseSeeds: SeedCaseContent[] = [
  {
    protoId: 'p3', title: '微网与外部电网的电力调控策略', tag: '2026国赛C题', category: '国赛本科',
    sections: { guide: '', animation: '', code: '', result: '' },
  },
  {
    protoId: 'p5', title: 'SEM 广告投放策略优化', tag: '2026国赛E题', category: '国赛专科',
    sections: { guide: '', animation: '', code: '', result: '' },
  },
]
