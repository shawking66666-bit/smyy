"""检查文件型建模助手的静态引用、YAML、配置兼容及提示词体积。"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
LINK = re.compile(r"\[[^\]\n]*\]\(([^)\n]+)\)")
CODE = re.compile(r"`([^`\n]+)`")
SKILL = re.compile(r"mm-[0-9]+-[\w\u3400-\u9fff]+")


def check(agent, baseline, yaml):
    errors = []
    counts = {"markdown": 0, "frontmatter": 0, "references": 0}
    skills = {p.parent.name for p in (agent / "skills").glob("*/SKILL.md")}
    roles = {p.stem for p in (agent / "subagents").glob("*.md")}
    files = [agent / "AGENTS.md", *(agent / "subagents").glob("*.md"),
             *(agent / "skills").rglob("*.md")]
    for path in sorted(files):
        counts["markdown"] += 1
        text = path.read_text(encoding="utf-8-sig")
        relative = path.relative_to(agent)
        parts = re.split(r"^---\s*$", text, maxsplit=2, flags=re.M)
        needs_front = path.name == "SKILL.md" or relative.parts[0] == "subagents"
        if needs_front:
            try:
                if not text.startswith("---") or len(parts) != 3:
                    raise ValueError("缺少 frontmatter")
                data = yaml.safe_load(parts[1])
                if not isinstance(data, dict) or not isinstance(data.get("description"), str):
                    raise ValueError("frontmatter 须含 description")
                if path.name == "SKILL.md" and data.get("name") != path.parent.name:
                    raise ValueError("Skill 名称与目录不符")
                if relative.parts[0] == "subagents":
                    if data.get("mode") != "subagent" or not isinstance(data.get("steps"), int):
                        raise ValueError("角色模式或 steps 无效")
                    forbidden = {"agent_spawn", "agent_send", "ui_gate", "ui_form_advanced"}
                    if forbidden.intersection(data.get("tools", [])):
                        raise ValueError("子智能体出现派发/闸门工具")
                counts["frontmatter"] += 1
            except (ValueError, yaml.YAMLError) as exc:
                errors.append(f"{relative}: {exc}")
        prose = re.sub(r"(?ms)^(`{3,}|~{3,})[^\n]*\n.*?^\1[^\n]*$", "", text)
        prose = CODE.sub("", prose)
        for link in LINK.findall(prose):
            link = unquote(link.strip().strip("<>"))
            if re.match(r"[a-zA-Z][\w+.-]*:", link) or link.startswith("#"):
                continue
            target = link.split("#", 1)[0]
            if target and not (path.parent / target).exists():
                errors.append(f"{relative}: Markdown 引用不存在: {target}")
            counts["references"] += 1
        skill_dir = agent / "skills" / relative.parts[1] if relative.parts[0] == "skills" else None
        for code in CODE.findall(text):
            # 运行时输入/产物路径不是定义区文件；只验证明确的定义资源路径。
            if any(c in code for c in "<>*{}|\n") or re.search(r"\s", code):
                continue
            candidates = []
            if code.startswith(("references/", "scripts/", "templates/", "assets/")) and skill_dir:
                candidates = [skill_dir / code]
                if path.parent.name == "references":
                    candidates.append(path.parent / code)
            elif code.startswith("skills/mm-"):
                candidates = [agent / code]
            elif code.startswith("mm-") and "/" in code:
                candidates = [agent / "skills" / code]
            if candidates:
                counts["references"] += 1
                if not any(p.exists() for p in candidates):
                    errors.append(f"{relative}: 资源引用不存在: {code}")
        if path.name == "AGENTS.md" or needs_front:
            for name in SKILL.findall(text):
                if name not in skills:
                    errors.append(f"{relative}: Skill 名称不存在: {name}")
        if path.name == "AGENTS.md":
            named = re.findall(r"\[([^\]\n]+智能体)\]\(subagents/", text)
            named += [c for c in CODE.findall(text) if c.endswith("智能体")]
            for name in named:
                if name not in roles:
                    errors.append(f"{relative}: 子智能体名称不存在: {name}")
        if relative.parts[0] == "subagents":
            if "mm-0-核心速查" not in text or "mm-0-路径与会话隔离" in text or "mm-0-产物交接协议" in text:
                errors.append(f"{relative}: 公共必载入口未统一")
    if (agent / "AGENTS.md").stat().st_size > 20_000:
        errors.append("AGENTS.md 超过 20000 字节")
    if (agent / "skills/mm-0-核心速查/SKILL.md").stat().st_size > 5_000:
        errors.append("核心速查超过 5000 字节")
    if baseline:
        manifest_path = baseline / "manifest.json"
        for entry in json.loads(manifest_path.read_text(encoding="utf-8-sig")):
            relative = Path(entry["path"])
            old = baseline / relative
            if hashlib.sha256(old.read_bytes()).hexdigest().lower() != entry["sha256"].lower():
                errors.append(f"备份哈希变化: {relative}")
            if relative.parent.name != "subagents":
                continue
            current = agent / relative.relative_to(Path("agent/数学建模解答助手"))
            old_parts = re.split(r"^---\s*$", old.read_text(encoding="utf-8-sig"), maxsplit=2, flags=re.M)
            new_parts = re.split(r"^---\s*$", current.read_text(encoding="utf-8-sig"), maxsplit=2, flags=re.M)
            if len(new_parts) != 3:
                continue
            if yaml.safe_load(old_parts[1]) != yaml.safe_load(new_parts[1]):
                errors.append(f"角色配置值变化: {current.name}")
            if len(new_parts[2].strip().encode()) * 2 >= len(old_parts[2].strip().encode()):
                errors.append(f"角色正文未减半: {current.name}")
        old_main = (baseline / "agent/数学建模解答助手/AGENTS.md").read_text(encoding="utf-8-sig")
        old_gate = old_main.split("## 六、闸门与表单规范", 1)[1].split("### 重做", 1)[0]
        gate = (agent / "skills/mm-0-核心速查/references/闸门字段.md").read_text(encoding="utf-8")
        for row in old_gate.splitlines():
            if row.startswith("| `") and row not in gate:
                errors.append("闸门字段原表变化: " + row)
        old_protocol = (baseline / "agent/数学建模解答助手/skills/mm-0-产物交接协议/SKILL.md").read_text(encoding="utf-8-sig")
        core = (agent / "skills/mm-0-核心速查/SKILL.md").read_text(encoding="utf-8")
        blocks = [re.search(r"【TASK_RESULT】\n(.*?)```", text, re.S).group(1) for text in (old_protocol, core)]
        if set(yaml.safe_load(blocks[0])) != set(yaml.safe_load(blocks[1])):
            errors.append("公共 TASK_RESULT 字段变化")
        for state in ("执行中", "部分完成", "等待人工", "已完成", "已阻塞"):
            if state not in core:
                errors.append("缺少原进度状态: " + state)
    return {"status": "FAIL" if errors else "PASS", **counts, "errors": errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent-root", type=Path, default=ROOT / "agent/数学建模解答助手")
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--yaml-path", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.yaml_path:
        sys.path.insert(0, str(args.yaml_path.resolve()))
    import yaml
    result = check(args.agent_root.resolve(), args.baseline, yaml)
    output = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(output, encoding="utf-8")
    print(output)
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
