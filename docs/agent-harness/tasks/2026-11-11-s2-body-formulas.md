# S2 动画正文公式排版

类型 Bounded，状态 READY_TO_SHIP。

修复 puzzle-v1 分档动画中的正文公式排版。范围为动画维护源、正文组件、离线 HTML 输出与回归检查。

验收条件为段落、表格、联动说明和公式卡中的带分隔符 LaTeX 在离线 HTML 中渲染为 MathML，普通文字、既有 Unicode 公式和动画联动保持原有行为。

验证记录

- `python -B -m unittest discover -s tests -p '*_test.py'` 通过 14 项，使用声明的最低版本 latex2mathml 3.77.0，覆盖五档封存、合并、公式转换和静态验收。
- `node --test tests/animation-task-isolation.test.mjs tests/animation-slider-labels.test.mjs` 通过 14 项。
- Edge 离线打开实际生成的问题一 HTML，确认分式、上下标、独立公式卡、普通金额和 Unicode 术语高亮。自动讲解切换条件后公式仍正确，390px 视口无页面横向溢出。
- `git diff --check` 通过。平台部署与历史动画重渲染尚未执行。
