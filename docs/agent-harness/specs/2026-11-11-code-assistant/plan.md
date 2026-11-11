# 实现计划

1. 复用数学建模解答助手的目录格式、子智能体 frontmatter、工作区注入和交付方式。参考 [Cline](https://github.com/cline/cline/blob/main/docs/core-workflows/checkpoints.mdx) 的差异审查设计。
2. 编写总控、子智能体及三个 Skill，统一需求判定、改后文件和验证状态。
3. 检查目录、YAML 定义、Skill 引用和交付示例。
4. 后续通过平台真实会话接入并验证报错修复、自然语言改动和关键歧义三个用例。
