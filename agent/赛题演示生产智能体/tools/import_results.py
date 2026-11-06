# -*- coding: utf-8 -*-
"""RUN 导入校验器（结果与代码分工：论文智能体 RUN → 本智能体交付面）

平台正式形态下，「结果与代码」由论文生产智能体（math-modeling-paper-agent）的
RUN 目录产出（契约见其 references/artifact-contract.md）。本工具把 RUN 的成果
**校验后导入**本智能体构建区，本智能体对 RUN 零写入、不重复实算：

  1) 结构校验：RUN 固定子目录与关键产物存在（校验报告/validation.json、
     数据/manifest.json、论文/paper_trace.yaml、论文/paper.html、代码/*.py）
  2) validation.json status 必须为 pass
  3) manifest 哈希复验：逐文件重算 数据/ 与 图表/ 的 sha256，与清单一致
  4) trace 勾稽：paper_trace.yaml 的 claims —— source 落点合法（derived 在
     数据/ 或 图表/ 下；quote 另可用 解析/），value 能在 source 数值集合找到
  5) 全部通过后把证据复制到 R/<pX>/__build__/_stage/imported/，并写
     import_report.json（导入凭证，verify.py 据此切导入模式门禁）

任何校验失败即整体失败，不落半份 imported/（数字零现算是硬纪律，
data.json 由智能体依据 imported/ 证据池撰写，每个数字都能在证据中找到）。

用法：
  python import_results.py --run <RUN> --root <R> --pX <pX>
  python import_results.py --selftest

退出码：0=导入通过；1=校验失败；2=selftest 异常。
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import sys

# RUN 固定子目录（artifact-contract.md §1）
RUN_DIRS = ["解析", "代码", "数据", "图表", "论文", "校验报告"]

# 可提取数值集合的文本类后缀（其余按二进制处理，不参与数值勾稽）
TEXT_SUFFIX = (".csv", ".json", ".txt", ".md", ".yaml", ".yml", ".tsv")
NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")

# 导入产物落点（相对 __build__/_stage/）
IMPORTED = "imported"
REPORT = "import_report.json"

# 从 RUN 复制的文件（目录 → 允许的后缀/名称过滤）
COPY_DIRS = ["数据", "图表"]                      # 整目录（含 manifest.json）
COPY_CODE_DIR = "代码"                            # 仅 *.py（排除 .runlogs/）
COPY_PAPER = ["paper.md", "paper.html", "paper_trace.yaml", "paper_manifest.json"]
COPY_REPORT_FILES = ["validation.json"]


def now_iso():
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for blk in iter(lambda: f.read(65536), b""):
            h.update(blk)
    return h.hexdigest()


# --------------------------------------------------------------------------- #
# paper_trace.yaml 解析：优先 PyYAML，缺失时退回面向 claims 结构的最小解析器
# --------------------------------------------------------------------------- #
def parse_trace(path):
    try:
        import yaml  # noqa: F401  可选依赖
        with open(path, encoding="utf-8") as f:
            return yaml.safe_load(f) or {}
    except ImportError:
        return _parse_trace_minimal(path)


def _scalar(s):
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in "\"'":
        return s[1:-1]
    try:
        return int(s)
    except ValueError:
        pass
    try:
        return float(s)
    except ValueError:
        return s


def _parse_trace_minimal(path):
    """最小 YAML 子集解析：仅覆盖 paper_trace.yaml 的顶层标量 + claims 列表
    （每条为 `- key: value` 起始、后续 `key: value` 的扁平映射，值为标量）。"""
    out, claims, cur = {}, [], None
    in_claims = False
    with open(path, encoding="utf-8", errors="ignore") as f:
        for raw in f:
            line = raw.rstrip("\n")
            if not line.strip() or line.strip().startswith("#"):
                continue
            indent = len(line) - len(line.lstrip(" "))
            stripped = line.strip()
            if stripped.startswith("- "):
                cur = {}
                claims.append(cur)
                stripped = stripped[2:].strip()
                if ":" in stripped:
                    k, v = stripped.split(":", 1)
                    cur[k.strip()] = _scalar(v)
                continue
            if ":" in stripped:
                k, v = stripped.split(":", 1)
                k, v = k.strip(), v.strip()
                if indent == 0:
                    if k == "claims":
                        in_claims = True
                        continue
                    in_claims = False
                    out[k] = _scalar(v)
                elif in_claims and cur is not None:
                    cur[k] = _scalar(v)
    if claims:
        out["claims"] = claims
    return out


def numbers_in_text(t):
    """文本内数值集合（float 化；含千分位容错：剥逗号后二次尝试）。"""
    pool = set()
    for m in NUM_RE.finditer(t):
        try:
            pool.add(float(m.group(0)))
        except ValueError:
            pass
    for m in re.finditer(r"-?\d[\d,]*(?:\.\d+)?", t):
        try:
            pool.add(float(m.group(0).replace(",", "")))
        except ValueError:
            pass
    return pool


def source_numeric_pool(run, relpath):
    """source 文件的数值集合；二进制或读不出的文件返回 None（不参与勾稽）。"""
    p = os.path.join(run, relpath.replace("/", os.sep))
    if not os.path.isfile(p) or not p.lower().endswith(TEXT_SUFFIX):
        return None
    try:
        with open(p, encoding="utf-8", errors="ignore") as f:
            return numbers_in_text(f.read())
    except OSError:
        return None


# --------------------------------------------------------------------------- #
def run_import(run, out):
    """校验 RUN 并导入到 out（…/__build__/_stage/imported）。返回 (report, exit_code)。"""
    run = os.path.abspath(run)
    checks = []

    def ck(name, ok, detail=""):
        checks.append({"check": name, "ok": bool(ok), "detail": detail})
        print("%s %-44s %s" % ("✓" if ok else "✗", name, detail))
        return bool(ok)

    report = {
        "schema_version": "1.0",
        "tool": "import_results.py",
        "generated_at": now_iso(),
        "run_path": run,
        "imported_to": out,
        "status": "fail",
        "checks": checks,
        "manifest_files": 0,
        "claims_total": 0,
        "claims_checked": 0,
        "claims_failed": [],
        "files_copied": [],
        "code_sha256": {},
    }
    # 幂等：清掉旧导入，失败时不落半份
    if os.path.isdir(out):
        shutil.rmtree(out, ignore_errors=True)

    # 1) 结构校验
    if not ck("RUN 目录存在", os.path.isdir(run), run):
        return report, 1
    missing = [d for d in RUN_DIRS if not os.path.isdir(os.path.join(run, d))]
    ck("RUN 固定子目录齐全", not missing, ("缺 %s" % ",".join(missing)) if missing else "/".join(RUN_DIRS))
    for rel in [os.path.join("校验报告", "validation.json"),
                os.path.join("数据", "manifest.json"),
                os.path.join("论文", "paper_trace.yaml"),
                os.path.join("论文", "paper.html")]:
        ck("关键产物存在: %s" % rel.replace(os.sep, "/"), os.path.isfile(os.path.join(run, *rel.split("/"))))

    code_dir = os.path.join(run, COPY_CODE_DIR)
    code_files = sorted(f for f in os.listdir(code_dir)
                        if f.endswith(".py")) if os.path.isdir(code_dir) else []
    ck("代码/ 含求解脚本(.py)", len(code_files) > 0, "%d 份" % len(code_files))
    if missing or not code_files:
        return report, 1

    # 2) validation.json status=pass
    try:
        with open(os.path.join(run, "校验报告", "validation.json"), encoding="utf-8") as f:
            val = json.load(f)
        ck("validation.json 可解析", True)
    except Exception as e:
        ck("validation.json 可解析", False, str(e))
        return report, 1
    if not ck("validation status=pass", val.get("status") == "pass",
              "status=%s（非 pass 不导入）" % val.get("status")):
        return report, 1

    # 3) manifest 哈希复验（数据/ 与 图表/ 全部清单文件）
    try:
        with open(os.path.join(run, "数据", "manifest.json"), encoding="utf-8") as f:
            manifest = json.load(f)
        ck("manifest.json 可解析", True)
    except Exception as e:
        ck("manifest.json 可解析", False, str(e))
        return report, 1
    bad_hash, gone = [], []
    for e in manifest.get("files", []):
        p = os.path.join(run, e["path"].replace("/", os.sep))
        if not os.path.isfile(p):
            gone.append(e["path"])
        elif sha256_file(p) != e.get("sha256"):
            bad_hash.append(e["path"])
    report["manifest_files"] = len(manifest.get("files", []))
    if not ck("manifest 逐文件 sha256 一致(%d)" % report["manifest_files"],
              not bad_hash and not gone,
              ("改/失: %s" % (bad_hash + gone)[:5]) if (bad_hash or gone) else "全部一致"):
        return report, 1

    # 4) trace 勾稽
    trace = parse_trace(os.path.join(run, "论文", "paper_trace.yaml"))
    claims = trace.get("claims") or []
    report["claims_total"] = len(claims)
    for c in claims:
        cid = c.get("id", "?")
        src = str(c.get("source", "")).replace("\\", "/")
        ok = True
        if c.get("channel") == "quote":
            ok = src.startswith(("数据/", "图表/", "解析/"))
        else:
            ok = src.startswith(("数据/", "图表/"))
        if not ok:
            report["claims_failed"].append("%s:source 落点非法(%s)" % (cid, src))
            continue
        pool = source_numeric_pool(run, src)
        if pool is None:
            # 二进制（图表图片等）无法取数值集合，记未勾稽不判错
            continue
        report["claims_checked"] += 1
        try:
            v = float(c.get("value"))
        except (TypeError, ValueError):
            report["claims_failed"].append("%s:value 非数值" % cid)
            continue
        # 数值匹配容差：千分位剥除已在 pool 内；另容 12,345.67 ↔ 12345.67
        if v not in pool:
            v2 = float(str(c.get("value")).replace(",", ""))
            if v2 not in pool:
                report["claims_failed"].append("%s:value %s 不在 %s 数值集" % (cid, c.get("value"), src))
    ck("trace claims 数值勾稽(%d/%d)" % (report["claims_checked"], report["claims_total"]),
       not report["claims_failed"],
       ("失败: %s" % report["claims_failed"][:5]) if report["claims_failed"] else "全部命中")
    if report["claims_failed"]:
        return report, 1

    # 5) 导入复制（全部校验通过才落盘）
    os.makedirs(out, exist_ok=True)

    def copytree(src, dst):
        for root, dirs, files in os.walk(src):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            rel = os.path.relpath(root, src)
            td = os.path.join(dst, rel) if rel != "." else dst
            os.makedirs(td, exist_ok=True)
            for fn in files:
                if fn.startswith("."):
                    continue
                shutil.copy2(os.path.join(root, fn), os.path.join(td, fn))
                report["files_copied"].append(
                    os.path.relpath(os.path.join(td, fn), out).replace(os.sep, "/"))

    for d in COPY_DIRS:
        copytree(os.path.join(run, d), os.path.join(out, d))
    os.makedirs(os.path.join(out, COPY_CODE_DIR), exist_ok=True)
    for fn in code_files:
        shutil.copy2(os.path.join(code_dir, fn), os.path.join(out, COPY_CODE_DIR, fn))
        report["files_copied"].append("%s/%s" % (COPY_CODE_DIR, fn))
        report["code_sha256"][fn] = sha256_file(os.path.join(code_dir, fn))
    os.makedirs(os.path.join(out, "论文"), exist_ok=True)
    for fn in COPY_PAPER:
        p = os.path.join(run, "论文", fn)
        if os.path.isfile(p):
            shutil.copy2(p, os.path.join(out, "论文", fn))
            report["files_copied"].append("论文/" + fn)
    os.makedirs(os.path.join(out, "校验报告"), exist_ok=True)
    for fn in COPY_REPORT_FILES:
        shutil.copy2(os.path.join(run, "校验报告", fn), os.path.join(out, "校验报告", fn))
        report["files_copied"].append("校验报告/" + fn)

    report["status"] = "pass"
    with open(os.path.join(os.path.dirname(out), REPORT), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print("✓ 导入通过：%d 份证据文件 → %s" % (len(report["files_copied"]), out))
    print("  导入凭证：%s" % os.path.join(os.path.dirname(out), REPORT))
    return report, 0


# --------------------------------------------------------------------------- #
def run_selftest():
    """构造合成 RUN，验证导入通过 / 哈希篡改判败 / validation 判败三条路径。"""
    import tempfile
    tmp = tempfile.mkdtemp(prefix="import_selftest_")
    results = []

    def rec(name, ok, detail=""):
        results.append(ok)
        print("%s %-42s %s" % ("✓" if ok else "✗", name, detail))

    try:
        def build_run(root, status="pass", csv_text="指标,值\n总成本,12345.67\n",
                      claim_value=12345.67):
            for d in RUN_DIRS:
                os.makedirs(os.path.join(root, d), exist_ok=True)
            with open(os.path.join(root, "数据", "结果.csv"), "w", encoding="utf-8") as f:
                f.write(csv_text)
            with open(os.path.join(root, "图表", "图1.png"), "wb") as f:
                f.write(b"\x89PNG fake")
            with open(os.path.join(root, "代码", "main.py"), "w", encoding="utf-8") as f:
                f.write("print('ok')\n")
            with open(os.path.join(root, "论文", "paper.html"), "w", encoding="utf-8") as f:
                f.write("<html>paper</html>\n")
            with open(os.path.join(root, "论文", "paper_trace.yaml"), "w", encoding="utf-8") as f:
                f.write('schema_version: "1.0"\nproblem_id: "26C"\nclaims:\n'
                        '  - id: C001\n    text: "总成本为 12345.67 元"\n'
                        '    value: %s\n    unit: "元"\n    channel: derived\n'
                        '    source: "数据/结果.csv"\n    locator: "列=值; 行=总成本"\n'
                        '    paper_anchor: "六、结果分析"\n' % claim_value)
            with open(os.path.join(root, "论文", "paper_manifest.json"), "w", encoding="utf-8") as f:
                json.dump({"sections": [], "claims": ["C001"]}, f)
            with open(os.path.join(root, "校验报告", "validation.json"), "w", encoding="utf-8") as f:
                json.dump({"status": status, "checks": [], "summary": {"pass": 1}}, f)
            files = []
            for rel in ["数据/结果.csv", "图表/图1.png"]:
                p = os.path.join(root, *rel.split("/"))
                files.append({"path": rel, "bytes": os.path.getsize(p),
                              "sha256": sha256_file(p), "modified_at": now_iso()})
            with open(os.path.join(root, "数据", "manifest.json"), "w", encoding="utf-8") as f:
                json.dump({"schema_version": "1.0", "generated_at": now_iso(),
                           "count": len(files), "total_bytes": sum(x["bytes"] for x in files),
                           "files": files}, f, ensure_ascii=False, indent=2)

        # 路径 A：合法 RUN → 导入通过，证据落位
        run_a = os.path.join(tmp, "run_a")
        out_a = os.path.join(tmp, "stage_a", IMPORTED)
        build_run(run_a)
        rep, code = run_import(run_a, out_a)
        rec("合法 RUN 导入通过", code == 0 and rep["status"] == "pass")
        rec("证据复制到位(数据/图表/代码/论文)",
            all(os.path.isfile(os.path.join(out_a, *p.split("/")))
                for p in ["数据/结果.csv", "图表/图1.png", "代码/main.py", "论文/paper.html", "校验报告/validation.json"]))
        rec("导入凭证写入", os.path.isfile(os.path.join(tmp, "stage_a", REPORT)))

        # 路径 B：数据被手改（哈希不符）→ 判败且不落半份
        run_b = os.path.join(tmp, "run_b")
        out_b = os.path.join(tmp, "stage_b", IMPORTED)
        build_run(run_b)
        with open(os.path.join(run_b, "数据", "结果.csv"), "a", encoding="utf-8") as f:
            f.write("额外,999\n")
        rep_b, code_b = run_import(run_b, out_b)
        rec("manifest 篡改判败", code_b == 1 and not os.path.isdir(out_b))

        # 路径 C：validation 非 pass → 判败
        run_c = os.path.join(tmp, "run_c")
        out_c = os.path.join(tmp, "stage_c", IMPORTED)
        build_run(run_c, status="fail")
        rep_c, code_c = run_import(run_c, out_c)
        rec("validation 非 pass 判败", code_c == 1 and rep_c["status"] == "fail")

        # 路径 D：trace value 不在 source 数值集 → 判败
        run_d = os.path.join(tmp, "run_d")
        build_run(run_d, claim_value=777.77)
        rep_d, code_d = run_import(run_d, os.path.join(tmp, "stage_d", IMPORTED))
        rec("trace value 不在数值集判败", code_d == 1 and len(rep_d["claims_failed"]) == 1)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n=== import_results 自测：%d 项，失败 %d ===" % (len(results), sum(1 for x in results if not x)))
    sys.exit(1 if any(not x for x in results) else 0)


def main():
    ap = argparse.ArgumentParser(description="RUN 导入校验器（结果与代码分工）")
    ap.add_argument("--run", default=None, help="论文智能体 RUN 目录（只读，RESULTS_SOURCE）")
    ap.add_argument("--root", default=None, help="运行态根 R")
    ap.add_argument("--pX", default=None, help="题号，导入落点 R/<pX>/__build__/_stage/imported")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        run_selftest()
    if not (args.run and args.root and args.pX):
        sys.exit("✗ 需 --run <RUN> --root <R> --pX <pX>（或加 --selftest）。")
    out = os.path.join(os.path.abspath(args.root.replace("\\", "/")), args.pX, "__build__", "_stage", IMPORTED)
    _, code = run_import(args.run, out)
    sys.exit(code)


if __name__ == "__main__":
    main()
