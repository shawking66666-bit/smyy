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
