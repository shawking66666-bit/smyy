import importlib.util
from pathlib import Path
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "modeling_prompt_check", ROOT / "scripts/verify/check_modeling_prompts.py"
)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


class PromptReferencesTest(unittest.TestCase):
    def test_real_definitions_resolve(self):
        report = checker.check(ROOT / "agent/数学建模解答助手", None, yaml)
        self.assertEqual(report["errors"], [])

    def test_broken_references_and_invalid_frontmatter_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            agent = Path(tmp)
            files = {
                "AGENTS.md": "[题目解析智能体](subagents/题目解析智能体.md)\n",
                "subagents/题目解析智能体.md": "---\ndescription: 解析\nmode: subagent\nsteps: 10\ntools: [read_file]\n---\n先加载 `mm-0-核心速查`\n",
                "skills/mm-0-核心速查/SKILL.md": "---\nname: mm-0-核心速查\ndescription: 速查\n---\n",
            }
            for relative, text in files.items():
                path = agent / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8")
            self.assertEqual(checker.check(agent, None, yaml)["errors"], [])
            mutations = [
                ("AGENTS.md", "[不存在智能体](subagents/不存在智能体.md)", "子智能体名称不存在"),
                ("AGENTS.md", "使用 `mm-9-不存在`", "Skill 名称不存在"),
                ("skills/mm-0-核心速查/SKILL.md", "\n读 `references/缺失.md`", "资源引用不存在"),
                ("skills/mm-0-核心速查/SKILL.md", "\n[详见](references/缺失.md)", "Markdown 引用不存在"),
                ("subagents/题目解析智能体.md", "", "子智能体出现派发/闸门工具"),
                ("skills/mm-0-核心速查/SKILL.md", "", "while parsing"),
            ]
            for relative, suffix, expected in mutations:
                with self.subTest(expected=expected):
                    target = agent / relative
                    text = files[relative] + suffix
                    if "派发" in expected:
                        text = text.replace("[read_file]", "[read_file, agent_spawn]")
                    if expected == "while parsing":
                        text = text.replace("name: mm-0-核心速查", "name: [broken")
                    target.write_text(text, encoding="utf-8")
                    errors = checker.check(agent, None, yaml)["errors"]
                    self.assertTrue(any(expected in e for e in errors), errors)
                    target.write_text(files[relative], encoding="utf-8")

    def test_examples_are_distinct_from_real_definition_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            agent = Path(tmp)
            (agent / "skills/mm-0-核心速查").mkdir(parents=True)
            (agent / "subagents").mkdir()
            (agent / "AGENTS.md").write_text("# 总控\n", encoding="utf-8")
            entry = agent / "skills/mm-0-核心速查/SKILL.md"
            entry.write_text(
                "---\nname: mm-0-核心速查\ndescription: 速查\n---\n"
                "```markdown\n![示例](figures/fig1.png)\n```\n"
                "示例 `![图](相对路径)`，运行时 `artifacts/<case_id>/x.json`\n",
                encoding="utf-8",
            )
            self.assertEqual(checker.check(agent, None, yaml)["errors"], [])
            with entry.open("a", encoding="utf-8") as out:
                out.write("[真正的缺件](references/missing.md)\n")
            self.assertIn("FAIL", checker.check(agent, None, yaml)["status"])


if __name__ == "__main__":
    unittest.main()
