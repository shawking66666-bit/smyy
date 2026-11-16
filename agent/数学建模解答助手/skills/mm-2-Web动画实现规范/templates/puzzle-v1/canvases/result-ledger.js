export const canvas = {
  id: 'result-ledger',
  label: '核验结果',
  intent: '按问题阅读核验后的指标数值、单位和统计范围',
  layout: 'flow',
  frame: 'bare',
  grid: 'head / records / source',
  flow: {
    rows: [
      { id: 'head', slots: ['head'] },
      { id: 'records', slots: ['records'] },
      { id: 'source', slots: ['source'] },
    ],
  },
  slots: [
    { id: 'head', role: 'text', accepts: ['text.heading'], size: 'lg', min: 1, max: 1 },
    { id: 'records', role: 'any', accepts: ['text.table', 'text.note'], size: 'lg', min: 1, max: 1 },
    { id: 'source', role: 'text', accepts: ['text.source'], size: 'xs', min: 1, max: 1 },
  ],
};
