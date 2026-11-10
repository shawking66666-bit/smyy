#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""L1 静态与可移植性检查（不执行题目程序）。

问题无关：只读 package 目录里的 spec.json / expected_outputs.json / 源码，
按通用规则判定。任何一项 FAIL 都说明「这个包交到用户手里有明确风险」。

用法：
    python check_package.py --package <code目录> --out <输出json>

除 openpyxl（仅用于读模板表头，可选）外只用标准库。
"""
from __future__ import annotations

import argparse
import ast
import io
import json
import os
import re
import sys
from pathlib import Path

# ---------------------------------------------------------------- 常量

REQUIRED_FILES = ["spec.json", "quality_contract.json", "expected_outputs.json",
                  "requirements.txt", "README_RUN.md", "run_metadata.json"]
REQUIRED_DIRS = ["data", "results", "figures", "logs"]
TEXT_SUFFIXES = {".py", ".json", ".csv", ".txt", ".md", ".cfg", ".toml", ".ini", ".yaml", ".yml"}
KINDS = {"json", "csv", "xlsx", "png", "jpeg"}
CODE_SUFFIXES = {".py"}

# 会被「非 Python 工具按 locale 编码读取」的文件：必须纯 ASCII 或带 PEP 263 声明
LOCALE_READ_FILES = {"requirements.txt", "requirements-dev.txt"}
PEP263 = re.compile(rb"coding[:=]\s*([-\w.]+)")

STDLIB_HINT = set(getattr(sys, "stdlib_module_names", ())) | set(sys.builtin_module_names) | {
    "os", "sys", "re", "json", "csv", "math", "time", "datetime", "pathlib", "logging",
    "argparse", "typing", "collections", "itertools", "functools", "hashlib", "shutil",
    "subprocess", "traceback", "warnings", "random", "statistics", "decimal", "fractions",
    "copy", "dataclasses", "enum", "glob", "io", "pickle", "platform", "pprint",
    "struct", "tempfile", "textwrap", "threading", "unittest", "uuid", "zipfile",
    "abc", "contextlib", "bisect", "heapq", "operator", "string", "unicodedata",
    "importlib", "inspect", "types", "numbers", "ast", "py_compile",
}

# 指向「真正的绝对路径」才算问题；正则/示例字符串里出现的不算
ABS_PATH_REAL = re.compile(
    r"^(?:[A-Za-z]:[\\/](?:[^\\/:*?\"<>|\r\n]+[\\/])*[^\\/:*?\"<>|\r\n]+"
    r"|/(?:home|Users|root|opt|mnt)/[^:*?\"<>|\r\n]*"
    r"|\\\\[A-Za-z0-9_.-]+\\[^:*?\"<>|\r\n]*)")
REGEX_META = set("()[]{}*+?|^$\\")

PLACEHOLDER_PATTERNS = [
    (re.compile(r"#\s*(?:TODO|FIXME|待实现|待补)\b"), "TODO/待实现标记"),
    (re.compile(r"\bpass\s*#\s*(?:TODO|FIXME|待)"), "TODO pass 占位"),
    (re.compile(r"【\s*待"), "结果占位文本【待…】"),
    (re.compile(r"(待投放|待回填|待填写|此处填写|占位文本)"), "结果占位文本"),
    (re.compile(r"\bplaceholder\b", re.I), "placeholder 占位文本"),
]

DANGER_PATTERNS = [
    (re.compile(r"plt\.show\s*\("), "plt.show()（无头环境会阻塞）"),
    (re.compile(r"\brequests\.(?:get|post)\s*\("), "网络请求（离线环境会失败）"),
    (re.compile(r"\beval\s*\(\s*input\b"), "eval(input())"),
]

# 工具类脚本：查漏工具本身会引用这些词，不当成包内代码缺陷
TOOL_FILE = re.compile(r"^(?:static_check|check_\w+|validate_\w+|selftest\w*)\.py$")

FAIL = "FAIL"
WARN = "WARN"
PASS = "PASS"


def _read_text(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8", "gbk"):
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def _is_ascii(data: bytes) -> bool:
    try:
        data.decode("ascii")
        return True
    except UnicodeDecodeError:
        return False


def _has_pep263(data: bytes) -> bool:
    for line in data.split(b"\n")[:2]:
        if line[0:1] == b"#" and PEP263.search(line):
            return True
    return False


class Report:
    def __init__(self) -> None:
        self.items: list[dict] = []

    def add(self, code: str, status: str, detail: str = "", **extra) -> None:
        rec = {"item": code, "status": status, "detail": detail}
        rec.update(extra)
        self.items.append(rec)

    def status_of(self, codes_prefix: str) -> str:
        got = [i["status"] for i in self.items if i["item"].startswith(codes_prefix)]
        if FAIL in got:
            return FAIL
        if WARN in got:
            return WARN
        return PASS if got else "NOT_TESTED"

    @property
    def status(self) -> str:
        st = [i["status"] for i in self.items]
        if FAIL in st:
            return FAIL
        if WARN in st:
            return WARN
        return PASS


def check_structure(pkg: Path, rep: Report) -> None:
    for name in REQUIRED_FILES:
        p = pkg / name
        rep.add("structure:file:" + name, PASS if p.is_file() else FAIL,
                "" if p.is_file() else "缺少必需文件")
    if (pkg / "main.py").is_file():
        for name in REQUIRED_DIRS:
            p = pkg / name
            rep.add("structure:dir:" + name, PASS if p.is_dir() else FAIL,
                    "" if p.is_dir() else "缺少必需目录")
    else:
        entries = [p.name for p in sorted((pkg / "src").glob("run_q*.py"))
                   if p.is_file() and re.fullmatch(r"run_q\d{2,}(?:_[^/.]+)?\.py", p.name)]
        rep.add("structure:question_entries", PASS if entries else FAIL,
                "、".join(entries) if entries else "缺少逐问入口 src/run_qNN_具体任务.py")


def check_encoding(pkg: Path, rep: Report) -> None:
    """★ 实测 P0：中文 Windows 上 pip 用 locale(GBK) 解码 requirements.txt。"""
    for name in sorted(LOCALE_READ_FILES):
        p = pkg / name
        if not p.is_file():
            continue
        raw = p.read_bytes()
        if _is_ascii(raw):
            rep.add("encoding:" + name, PASS, "纯 ASCII，任何 locale 都能读")
        elif _has_pep263(raw):
            rep.add("encoding:" + name, PASS, "含 PEP 263 coding 声明")
        else:
            rep.add(
                "encoding:" + name, FAIL,
                "含非 ASCII 且无 coding 声明：中文 Windows 上 `pip install -r %s` 会用 GBK 解码"
                "并抛 UnicodeDecodeError，用户装不上依赖。修法：注释改英文，或首行加 "
                "`# -*- coding: utf-8 -*-`。" % name)


def iter_py(pkg: Path):
    for p in sorted(pkg.rglob("*.py")):
        if any(part in {".venv", "venv", "__pycache__", "selftest", ".git"} for part in p.parts):
            continue
        yield p


def check_ast(pkg: Path, rep: Report) -> dict:
    info = {"files": [], "imports": set(), "optional_imports": set()}
    for p in iter_py(pkg):
        rel = p.relative_to(pkg).as_posix()
        src = _read_text(p)
        is_tool = bool(TOOL_FILE.match(p.name))
        try:
            tree = ast.parse(src, filename=str(p))
        except SyntaxError as exc:
            rep.add("ast:" + rel, FAIL, f"语法错误 line {exc.lineno}: {exc.msg}")
            continue
        rep.add("ast:" + rel, PASS, "")
        mods = set()
        optional = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    mods.add(a.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
                mods.add(node.module.split(".")[0])
        # try/except ImportError 包裹的 import 视为可选依赖
        for node in ast.walk(tree):
            if isinstance(node, ast.Try):
                handlers = [getattr(h.type, "id", None) for h in node.handlers]
                if any(h in {"ImportError", "ModuleNotFoundError"} or h is None
                       for h in handlers):
                    for sub in ast.walk(node):
                        if isinstance(sub, ast.Import):
                            for a in sub.names:
                                optional.add(a.name.split(".")[0])
                        elif isinstance(sub, ast.ImportFrom) and sub.module and sub.level == 0:
                            optional.add(sub.module.split(".")[0])
        info["files"].append({"path": rel, "lines": len(src.splitlines()),
                              "imports": sorted(mods)})
        info["imports"] |= mods
        info["optional_imports"] |= optional

        if not is_tool:
            # 绝对路径：只看真正写成字面量的路径（正则/示例不算）
            for node in ast.walk(tree):
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    text = node.value
                    if len(text) > 400 or (REGEX_META & set(text) - {"\\"} and not ABS_PATH_REAL.match(text)):
                        continue
                    if ABS_PATH_REAL.match(text):
                        rep.add("portability:" + rel, FAIL,
                                f"硬编码绝对路径：{text[:70]}")
            for pattern, label in PLACEHOLDER_PATTERNS:
                if pattern.search(src):
                    rep.add("placeholder:" + rel, FAIL, label)
            for node in ast.walk(tree):
                if isinstance(node, ast.Raise) and node.exc is not None:
                    name = getattr(node.exc.func, "id", None) if isinstance(node.exc, ast.Call) else None
                    if name in {"NotImplementedError", "NotImplemented"}:
                        rep.add("placeholder:" + rel, FAIL,
                                f"未实现的占位（raise NotImplementedError）line {node.lineno}")
            for pattern, label in DANGER_PATTERNS:
                if pattern.search(src):
                    rep.add("danger:" + rel, WARN, label)

        # 写文件必须显式 encoding（否则中文 Windows 上写出 GBK 文件，下游按 UTF-8 读会烂）
        bad_open = 0
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            fn = node.func
            name = getattr(fn, "id", None) or getattr(fn, "attr", None)
            if name == "open" and len(node.args) >= 2:
                mode = node.args[1]
                is_write = isinstance(mode, ast.Constant) and isinstance(mode.value, str) \
                    and any(c in mode.value for c in "wax")
                has_enc = any(k.arg == "encoding" for k in node.keywords)
                if is_write and not has_enc:
                    bad_open += 1
            if name in {"to_csv", "write_text"}:
                has_enc = any(k.arg == "encoding" for k in node.keywords)
                if not has_enc:
                    bad_open += 1
        if bad_open:
            rep.add("encoding:write:" + rel, WARN,
                    f"{bad_open} 处写文件未显式 encoding='utf-8'（中文 Windows 默认 GBK）")
    return info


def check_dependencies(pkg: Path, imports: set, rep: Report,
                       optional: set | None = None) -> None:
    optional = optional or set()
    req = pkg / "requirements.txt"
    declared = set()
    if req.is_file():
        for line in _read_text(req).splitlines():
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            name = re.split(r"[<>=!~\[;\s]", line, 1)[0].strip().lower()
            if name:
                declared.add(name.replace("-", "_"))
    local = {p.stem for p in pkg.rglob("*.py")}
    # 包目录（含 __init__.py）也是本地模块：import common / problems 不应算第三方依赖
    local |= {p.parent.name for p in pkg.rglob("__init__.py")}
    local |= {p.parent.name for p in pkg.rglob("*.py")} - {"src"}
    alias = {"sklearn": "scikit_learn", "pil": "pillow", "cv2": "opencv_python",
             "yaml": "pyyaml", "bs4": "beautifulsoup4", "dateutil": "python_dateutil"}
    missing, optional_missing = [], []
    for mod in sorted(imports):
        low = mod.lower()
        if low in STDLIB_HINT or low in local:
            continue
        norm = alias.get(low, low).replace("-", "_")
        if any(norm == d or norm in d or d in norm for d in declared):
            continue
        (optional_missing if mod in optional else missing).append(mod)
    if missing:
        rep.add("deps:undeclared", FAIL,
                "代码 import 了未在 requirements.txt 声明的第三方包：" + ", ".join(missing))
    else:
        rep.add("deps:undeclared", PASS, "import 均在标准库或 requirements.txt 内")
    if optional_missing:
        rep.add("deps:optional", WARN,
                "以下包只在 try/import 里用作可选备用（须在 README 写清装法）："
                + ", ".join(optional_missing))
    if declared:
        rep.add("deps:declared", PASS, ", ".join(sorted(declared)))


def load_json(path: Path):
    return json.loads(_read_text(path)) if path.is_file() else None


def check_contracts(pkg: Path, rep: Report) -> dict:
    spec = load_json(pkg / "spec.json")
    expected = load_json(pkg / "expected_outputs.json")
    meta = load_json(pkg / "run_metadata.json")
    qc = load_json(pkg / "quality_contract.json")
    out = {"outputs": [], "case_id": None, "code_revision": None}

    if not isinstance(qc, dict):
        rep.add("contract:quality", FAIL,
                "quality_contract.json 不可解析：预算口径、参数层级、约束有效性、"
                "交付矩阵都没有台账，L0 审计无法通过")
    else:
        rep.add("contract:quality", PASS, "quality_contract.json 可解析")

    if not isinstance(spec, dict):
        rep.add("contract:spec", FAIL, "spec.json 不可解析或不是对象")
        spec = {}
    if not isinstance(expected, dict):
        rep.add("contract:expected", FAIL, "expected_outputs.json 不可解析或不是对象")
        expected = {}

    for key in ("case_id", "code_revision"):
        a, b = spec.get(key), expected.get(key)
        ok = bool(a) and a == b
        rep.add("contract:align:" + key, PASS if ok else FAIL,
                f"spec={a!r} expected={b!r}（必须一致）")
        if isinstance(qc, dict):
            c = qc.get(key)
            rep.add("contract:align:quality:" + key, PASS if c == a else FAIL,
                    f"quality_contract={c!r} spec={a!r}（必须一致）")
    out["case_id"] = spec.get("case_id") or expected.get("case_id")
    out["code_revision"] = spec.get("code_revision") or expected.get("code_revision")

    if isinstance(meta, dict) and meta.get("external_run_verified") is True:
        rep.add("contract:external_verified", WARN,
                "run_metadata 声称 external_run_verified=true：代码阶段不允许这么写")

    outputs = expected.get("outputs")
    nested_mode = False
    if not isinstance(outputs, list) or not outputs:
        # 兼容：旧包把契约放在 scripts.<cmd>.outputs 下
        nested = []
        if isinstance(expected.get("scripts"), dict):
            for _cmd, block in expected["scripts"].items():
                if isinstance(block, dict) and isinstance(block.get("outputs"), list):
                    nested.extend(block["outputs"])
        if nested:
            rep.add("contract:outputs", FAIL,
                    "expected_outputs.json 没有顶层 outputs 数组（现有 %d 项散落在 scripts.*.outputs 下）；"
                    "S4 的 verify_return.py 只认顶层 outputs ⇒ 回传核验必然失败。" % len(nested))
            outputs = nested
            nested_mode = True
        else:
            rep.add("contract:outputs", FAIL, "expected_outputs.json 没有 outputs 数组")
            return out

    seen = set()
    for idx, item in enumerate(outputs):
        tag = f"contract:output[{idx}]"
        # 嵌套模式下这些项本来就缺 question_id（它在父级），只记 WARN，别刷屏
        miss = WARN if nested_mode else FAIL
        if not isinstance(item, dict):
            rep.add(tag, FAIL, "不是对象")
            continue
        path = item.get("path")
        if not isinstance(path, str) or not path:
            rep.add(tag, FAIL, "缺少 path")
            continue
        if "\\" in path or path.startswith("/") or ":" in path or ".." in path.split("/"):
            rep.add(tag, FAIL, f"路径不安全/非相对：{path}")
            continue
        if path in seen:
            rep.add(tag, FAIL, f"重复登记：{path}")
            continue
        seen.add(path)
        kind = item.get("kind")
        if kind not in KINDS:
            rep.add(tag, FAIL, f"kind={kind!r} 不在 {sorted(KINDS)} 内")
        qid = item.get("question_id")
        if not qid:
            rep.add(tag, miss, "缺少 question_id")
        fields = item.get("fields")
        if kind in {"json", "csv", "xlsx"}:
            if not isinstance(fields, list) or not fields:
                rep.add(tag, miss, "数值型输出必须有 fields[]（S4 靠它核验字段与单位）")
            else:
                bad = [f for f in fields
                       if not isinstance(f, dict) or not f.get("name")
                       or not str(f.get("unit") or "").strip()]
                if bad:
                    rep.add(tag, miss, "fields 每项必须有 name 和非空 unit（无量纲写 '1'）")
                no_agg = [f.get("name") for f in fields
                          if isinstance(f, dict) and not str(f.get("aggregation") or "").strip()]
                if no_agg:
                    rep.add(tag + ":aggregation", FAIL,
                            "数值字段缺少 aggregation（sum/mean/weighted_mean/ratio/...）："
                            "价格与比率被求和这类错误无法在回传时发现；字段=" + ", ".join(map(str, no_agg[:6])))
        checks = item.get("checks")
        if checks is not None and not isinstance(checks, list):
            rep.add(tag, WARN, "checks 应为数组")
        mr = item.get("min_rows")
        if mr is not None and (type(mr) is not int or mr < 1):
            rep.add(tag, WARN, f"min_rows={mr!r} 非法")
        out["outputs"].append({"path": path, "kind": kind, "question_id": qid,
                               "fields": fields, "checks": checks or [],
                               "min_rows": mr})
    if out["outputs"] and not any(i["status"] == FAIL for i in rep.items
                                  if i["item"].startswith("contract:output")):
        rep.add("contract:outputs", PASS, f"{len(out['outputs'])} 项输出契约结构合法")
    return out


def check_reachability(pkg: Path, outputs: list, rep: Report) -> None:
    """契约声明的输出文件名，是否真在代码里出现过（弱一致性）。"""
    blob = "\n".join(_read_text(p) for p in iter_py(pkg))
    for item in outputs:
        name = Path(item["path"]).name
        stem = Path(name).stem
        if name in blob or stem in blob:
            rep.add("reach:" + item["path"], PASS, "")
        else:
            rep.add("reach:" + item["path"], FAIL,
                    "代码里找不到这个输出文件名：契约与实现脱节，用户运行后不会得到该文件")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="L1 静态与可移植性检查（问题无关）")
    ap.add_argument("--package", required=True, help="code 包目录")
    ap.add_argument("--out", required=True, help="输出 JSON 路径")
    args = ap.parse_args(argv)

    pkg = Path(args.package).resolve()
    rep = Report()
    if not pkg.is_dir():
        rep.add("package", FAIL, f"目录不存在：{pkg}")
    else:
        check_structure(pkg, rep)
        check_encoding(pkg, rep)
        info = check_ast(pkg, rep)
        check_dependencies(pkg, info["imports"], rep, info.get("optional_imports"))
        contract = check_contracts(pkg, rep)
        if contract["outputs"]:
            check_reachability(pkg, contract["outputs"], rep)

    groups = {}
    for item in rep.items:
        groups.setdefault(item["item"].split(":")[0], []).append(item["status"])

    report = {
        "layer": "L1_static_and_portability",
        "package": str(pkg),
        "status": rep.status,
        "executed_problem_code": False,
        "groups": {g: (FAIL if FAIL in v else WARN if WARN in v else PASS)
                   for g, v in sorted(groups.items())},
        "failed": [i for i in rep.items if i["status"] == FAIL],
        "warned": [i for i in rep.items if i["status"] == WARN],
        "items": rep.items,
        "note": "只读静态/可移植性检查，不代表数值正确，也不能替代真跑。",
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"layer": report["layer"], "status": report["status"],
                      "failed": len(report["failed"]), "warned": len(report["warned"]),
                      "out": str(out)}, ensure_ascii=True))
    return 0 if report["status"] != FAIL else 2


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())
