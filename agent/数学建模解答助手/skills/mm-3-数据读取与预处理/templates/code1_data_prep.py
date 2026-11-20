# -*- coding: utf-8 -*-
"""公共数据入口模板。按当前题目填写附件映射和清洗规则；导入不读取或写出文件。"""
from __future__ import annotations

import argparse
import csv
import getpass
import hashlib
import json
import os
from pathlib import Path


# ==================== 路径设置｜只改这里 ====================
PACKAGE_ROOT_OVERRIDE = ""
WORKSPACE_OVERRIDE = ""
INPUT_DIR_OVERRIDE = ""
OUTPUT_DIR_OVERRIDE = ""
# 不填写案例UUID或任务名；默认使用本轮运行环境。
# ============================================================

# 由生成者根据真实附件填写：role -> {names: [真实相对文件名, 已知别名],
# sha256: 已登记的哈希, required_columns: [...], encoding: ..., sheet: ...,
# questions: [使用该附件的问题号]}。不用猜测的示例文件名或示例数据替代本题输入。
ATTACHMENTS = {}
NO_ATTACHMENTS_REASON = ""


def _absolute(value, base):
    path = Path(value).expanduser()
    return (path if path.is_absolute() else base / path).resolve()


def _has_input_dir(folder):
    return any((folder / name).is_dir() for name in ("data", "附件", "attachments", "uploads"))


def _platform_workspace(folder):
    """在平台工作区树内定位本题工作区，而不是代码目录。

    两类布局都在 workspaces/<一层>/<一层>/：先找最近的、已有本题输入目录的目录，
    上溯不越过平台根；都没有时按该层级取本题工作区。
    不在 workspaces 树下时只认名为 workspace 的目录。
    """
    parts = folder.parts
    if "workspaces" in parts:
        index = len(parts) - 1 - parts[::-1].index("workspaces")
        floor = index + 2                      # workspaces/<用户或任务>，不当作工作区
        for candidate in (folder, *folder.parents):
            if len(candidate.parts) <= floor:
                break
            if _has_input_dir(candidate):
                return candidate
        if len(parts) > floor:
            candidate = Path(*parts[:floor + 1])
            if candidate.is_dir():
                return candidate
    for candidate in (folder, *folder.parents):
        if candidate.name == "workspace":
            return candidate
    return None


def _package_root(cwd):
    if PACKAGE_ROOT_OVERRIDE:
        return _absolute(PACKAGE_ROOT_OVERRIDE, cwd)
    filename = globals().get("__file__")
    if not filename or str(filename).startswith("<"):
        return cwd.parent if cwd.name == "src" else cwd
    folder = Path(filename).resolve().parent
    return folder.parent if folder.name == "src" else folder


def get_paths():
    """分别定位代码包和运行工作区；不创建目录，不扫描其他任务。"""
    cwd = Path.cwd().resolve()
    code_root = _package_root(cwd)
    supplied = WORKSPACE_OVERRIDE or os.environ.get("SMYY_WORKSPACE", "")
    if supplied:
        workspace = _absolute(supplied, cwd)
        source = "config" if WORKSPACE_OVERRIDE else "SMYY_WORKSPACE"
    elif (found := _platform_workspace(cwd) or _platform_workspace(code_root)) is not None:
        # 平台工作区树内（含从 src/ 或 code/ 启动）：输入输出都以本题工作区为准。
        workspace, source = found, "cwd"
    elif code_root.is_relative_to(cwd) and _has_input_dir(cwd):
        workspace, source = cwd, "cwd"
    else:
        workspace, source = code_root, "code_root"
    if not workspace.is_dir():
        raise FileNotFoundError(f"运行工作区不存在：{workspace}；请检查路径设置或SMYY_WORKSPACE")
    if INPUT_DIR_OVERRIDE:
        input_dirs = (_absolute(INPUT_DIR_OVERRIDE, workspace),)
    else:
        input_dirs = tuple(workspace / name for name in ("data", "附件", "attachments", "uploads"))
        input_dirs += (workspace,)
    output = _absolute(OUTPUT_DIR_OVERRIDE, workspace) if OUTPUT_DIR_OVERRIDE else workspace / "output"
    return {"code_root": code_root, "workspace_root": workspace,
            "workspace_source": source, "input_dirs": input_dirs,
            "output_dir": output, "intermediate_dir": output / "intermediate" / "shared"}


def _relative_name(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("附件名必须是本题已确认的非空相对路径")
    normalized = value.replace("\\", "/")
    path = Path(normalized)
    if path.is_absolute() or ":" in normalized or ".." in path.parts or any(c in normalized for c in "*?[]"):
        raise ValueError(f"附件映射必须使用确定的相对路径，不能越界或用通配符：{value}")
    return path


def _sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def resolve_attachment(role, *, paths=None):
    """按本题文件名/别名定位，哈希不符、缺件或内容歧义时明确失败。"""
    if role not in ATTACHMENTS:
        raise KeyError(f"未声明附件用途 {role!r}；请完善公共数据模块的ATTACHMENTS映射")
    spec = ATTACHMENTS[role]
    names = spec.get("names", [])
    if not isinstance(names, (list, tuple)) or not names:
        raise ValueError(f"附件 {role} 缺少已确认的names列表")
    names = [_relative_name(name) for name in names]
    expected = spec.get("sha256", "").lower()
    if expected and (len(expected) != 64 or any(c not in "0123456789abcdef" for c in expected)):
        raise ValueError(f"附件 {role} 的SHA-256格式错误")
    paths = paths or get_paths()
    candidates, searched = [], []
    for directory in paths["input_dirs"]:
        root = directory.resolve()
        for name in names:
            candidate = (root / name).resolve()
            if not candidate.is_relative_to(root):
                raise ValueError(f"附件路径越出当前输入目录：{candidate}")
            searched.append(str(candidate))
            if candidate.is_file() and candidate not in candidates:
                candidates.append(candidate)
    if not candidates:
        raise FileNotFoundError(f"找不到附件 {role}；已查路径：\n" + "\n".join(searched)
                                + "\n请检查本题附件映射或INPUT_DIR_OVERRIDE")
    fingerprints = {path: _sha256(path) for path in candidates}
    if expected:
        candidates = [path for path in candidates if fingerprints[path] == expected]
        if not candidates:
            raise ValueError(f"附件 {role} 的SHA-256与登记值不符：" + ", ".join(map(str, fingerprints)))
    if len({fingerprints[path] for path in candidates}) > 1:
        raise ValueError(f"附件 {role} 存在内容不同的候选，需明确文件名、哈希或输入目录："
                         + ", ".join(map(str, candidates)))
    return candidates[0]


def _read_attachment(path, spec):
    suffix = path.suffix.lower()
    if suffix in {".csv", ".tsv"}:
        delimiter = spec.get("delimiter", "\t" if suffix == ".tsv" else ",")
        with path.open(encoding=spec.get("encoding", "utf-8-sig"), newline="") as stream:
            reader = csv.DictReader(stream, delimiter=delimiter)
            headers = reader.fieldnames or []
            if not headers or len(set(headers)) != len(headers) or any(not name for name in headers):
                raise ValueError(f"附件表头为空或重复：{path}")
            rows = list(reader)
            if any(None in row or any(value is None for value in row.values()) for row in rows):
                raise ValueError(f"附件行列数与表头不一致：{path}")
        return rows, headers
    if suffix == ".json":
        document = json.loads(path.read_text(encoding=spec.get("encoding", "utf-8-sig")))
        if isinstance(document, list) and all(isinstance(row, dict) for row in document):
            headers = list(document[0]) if document else []
            if any(set(row) != set(headers) for row in document):
                raise ValueError(f"JSON记录字段不一致：{path}")
            return document, headers
        return document, []
    if suffix in {".xlsx", ".xlsm"}:
        try:
            import openpyxl
        except ImportError as exc:
            raise RuntimeError("本题使用Excel附件，请按README_RUN.md准备openpyxl依赖") from exc
        book = openpyxl.load_workbook(path, read_only=True, data_only=True)
        try:
            sheet = spec.get("sheet")
            if sheet is None and len(book.sheetnames) != 1:
                raise ValueError(f"附件有多个工作表，请在映射中指定sheet：{path}，{book.sheetnames}")
            if sheet is not None and sheet not in book.sheetnames:
                raise ValueError(f"工作表不存在：{path}，{sheet}，可用：{book.sheetnames}")
            rows = book[sheet or book.sheetnames[0]].iter_rows(values_only=True)
            headers = list(next(rows, ()))
            if not headers or any(name is None or not str(name).strip() for name in headers):
                raise ValueError(f"附件表头为空：{path}")
            headers = [str(name) for name in headers]
            if len(set(headers)) != len(headers):
                raise ValueError(f"附件表头重复：{path}")
            return [dict(zip(headers, row)) for row in rows], headers
        finally:
            book.close()
    raise ValueError(f"当前读取规则不支持本题附件格式 {suffix}：{path}；请按实际格式实现读取函数")


def load_problem_data(question_id=None):
    """提供统一结构；本题清洗、单位和索引规则须在这里按已审分析实现。"""
    if not ATTACHMENTS and not NO_ATTACHMENTS_REASON.strip():
        raise ValueError("尚未登记本题附件；无外部附件的题目须填写NO_ATTACHMENTS_REASON")
    paths = get_paths()
    quality = json.loads((paths["code_root"] / "quality_contract.json").read_text(encoding="utf-8-sig"))
    tables, sources = {}, {}
    for role, spec in ATTACHMENTS.items():
        questions = spec.get("questions", [])
        if question_id and questions and question_id not in questions:
            continue
        path = resolve_attachment(role, paths=paths)
        rows, headers = _read_attachment(path, spec)
        missing = set(spec.get("required_columns", [])) - set(headers)
        if missing:
            raise ValueError(f"附件 {path.name} 缺少必需字段：{sorted(missing)}")
        tables[role] = rows
        sources[role] = {"path": str(path), "sha256": _sha256(path), "columns": headers}
    # 返回新对象；本题若增加缓存，分问改变情景时仍须显式复制，避免污染其他问。
    return {"tables": tables, "parameters": quality["parameters"],
            "quality_contract": quality, "paths": paths,
            "metadata": {"sources": sources, "no_attachments_reason": NO_ATTACHMENTS_REASON}}


def environment_diagnostics():
    """只读环境诊断，不读取赛题附件，不创建运行目录。"""
    print("用户:", getpass.getuser())
    print("Python:", __import__("sys").version)
    print("工作目录:", Path.cwd())
    print("sandbox-update-check: OK")
    paths = get_paths()
    print("代码包:", paths["code_root"])
    print("运行工作区:", paths["workspace_root"], "来源:", paths["workspace_source"])
    print("附件查找目录:", ", ".join(map(str, paths["input_dirs"])))
    print("结果目录:", paths["output_dir"])


def main():
    parser = argparse.ArgumentParser(description="本题公共数据整理与路径诊断")
    parser.add_argument("--diagnose", action="store_true", help="仅打印环境和路径，不读取附件")
    args = parser.parse_args()
    if args.diagnose:
        environment_diagnostics()
    else:
        data = load_problem_data()
        print("本题附件已读取并校验：", ", ".join(data["tables"]) or NO_ATTACHMENTS_REASON)


if __name__ == "__main__":
    main()
