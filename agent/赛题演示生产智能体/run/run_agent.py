# -*- coding: utf-8 -*-
"""赛题演示生产智能体 · 流水线编排器 / 门禁执行器

把开发文档 §5 的九步流水线、§3.4 的隔离纪律、§5 步骤 3 的 data.json 先行门禁、
§9 的验收、§7.7 的审核门、§7.4 的发布外推，收敛为一个可由平台或本地直接调用的命令行。

本脚本不负责"生成内容"（那是 LLM agent 读 AGENTS.md 后做的事），只负责：
  1) 校验入参与题源（§2.4 题源契约）
  2) 在运行态根 R 建隔离构建区（scaffold init）
  3) 数据门禁（二选一）：
     · 独立实算模式：data.json 先行门禁——animation 生成前 __build__/_stage/data.json 须存在
     · RUN 导入模式（--source-results）：先由 tools/import_results.py 校验并导入论文智能体
       RUN 目录（validation=pass + manifest 哈希 + trace 勾稽），data.json 依据 imported/ 证据撰写
  4) 跑 verify --phase build --selfcheck，自动项须全过（否则不 finalize）
  5) finalize 事务性落盘（scaffold finalize；导入模式下交付面为 animation/replay/code/result）
  6) 可选 publish 外推到外部交付根 D（scaffold publish）

隔离模型：默认 R = Agent/runtimes/{agentId}/{sessionId}；可用 --root 覆盖（平台注入 R）。
R 之外的目录一律不写；交付树由 finalize 产生，发布由 publish 产生。

用法：
  python run/run_agent.py --pX p6 --slug sem-ad-optimization --N 17 \
      --source "problems/2026/E题" [--source-results <论文智能体RUN目录>] \
      [--root R] [--publish --dest D] [--no-git] [-m "msg"]
  python run/run_agent.py --pX p6 --source "problems/2026/E题" --skip-data-gate   # 纯结构调试
"""
import argparse
import glob
import os
import re
import subprocess
import sys

AGENT_HOME = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # Agent/
TOOLS = os.path.join(AGENT_HOME, "tools")
PY = sys.executable

# Git Bash / MSYS 风格绝对路径（/c/foo → C:\foo）转换为原生 Windows 形式，与 scaffold.py 一致。
_MSYS_RE = re.compile(r'^/([a-zA-Z])/(.*)$')


def to_native(p):
    p = (p or "").replace("\\", "/")
    m = _MSYS_RE.match(p)
    if m and os.name == "nt":
        p = "%s:/%s" % (m.group(1).upper(), m.group(2))
    return p


def _run(args, check=True):
    """运行 tools/ 下的脚本，返回 CompletedProcess。"""
    cmd = [PY] + args
    print("\n$ %s" % " ".join(cmd))
    return subprocess.run(cmd, cwd=TOOLS, check=check)


def _step(msg):
    print("\n===== %s =====" % msg)


def main():
    ap = argparse.ArgumentParser(description="赛题演示生产智能体 · 流水线编排器")
    ap.add_argument("--pX", required=True, help="题号，如 p6")
    ap.add_argument("--slug", default="", help="交付面统一 slug（平台注入；仅作记录）")
    ap.add_argument("--N", default="", help="版本号 N（平台注入；仅作记录）")
    ap.add_argument("--source", required=True, help="PROBLEM_SOURCE 题源目录（含题面 PDF）")
    ap.add_argument("--source-results", default=None, dest="source_results",
                    help="RESULTS_SOURCE：论文智能体 RUN 目录（只读；注入即走 RUN 导入模式，结果与代码由该 RUN 产出）")
    ap.add_argument("--root", default=None, help="运行态根 R（平台注入；缺省 Agent/runtimes/{agentId}/{sessionId}）")
    ap.add_argument("--agent-id", default="agent-sem-demo", help="运行态 agentId（缺省 agent-sem-demo）")
    ap.add_argument("--session-id", default=None, help="运行态 sessionId（缺省按时间戳生成）")
    ap.add_argument("--skip-data-gate", action="store_true", help="跳过 data.json 先行门禁（仅结构调试用）")
    ap.add_argument("--publish", action="store_true", help="finalize 后执行 publish 外推到 D")
    ap.add_argument("--dest", default=None, help="外部交付根 D=public/cases（publish 目标）")
    ap.add_argument("--no-git", action="store_true", help="publish 时跳过 git 提交/推送")
    ap.add_argument("-m", "--message", default=None, help="publish 的 git commit 信息")
    args = ap.parse_args()

    # 解析运行态根 R（接受 Git Bash /c/... 风格路径）
    if args.root:
        R = os.path.abspath(to_native(args.root))
    else:
        sid = args.session_id or ("sess-" + __import__("datetime").datetime.now().strftime("%Y%m%d-%H%M%S"))
        R = os.path.join(AGENT_HOME, "runtimes", args.agent_id, sid)
        R = os.path.abspath(R)
    print("运行态根 R = %s" % R)

    # 1) 题源校验（§2.4）
    _step("题源校验 (§2.4)")
    src = os.path.abspath(to_native(args.source))
    if not os.path.isdir(src):
        sys.exit("✗ 题源目录不存在：%s" % src)
    pdfs = glob.glob(os.path.join(src, "**", "*.pdf"), recursive=True)
    if not pdfs:
        sys.exit("✗ 题源内无可解析 PDF（题面缺失），中止生成。")
    print("✓ 题源存在，可解析 PDF %d 个：%s" % (len(pdfs), ", ".join(os.path.basename(p) for p in pdfs[:5])))

    # 2) 建隔离区（scaffold init）
    _step("建隔离构建区 (scaffold init)")
    _run(["scaffold.py", "init", args.pX, "--root", R])

    # 2.5) RUN 导入模式（v2.10.0 分工改造）：RESULTS_SOURCE 注入时，结果与代码由论文智能体 RUN 产出
    if args.source_results:
        _step("RUN 导入校验 (import_results · 分工模式)")
        run_dir = os.path.abspath(to_native(args.source_results))
        if not os.path.isdir(run_dir):
            sys.exit("✗ RESULTS_SOURCE（论文智能体 RUN 目录）不存在：%s" % run_dir)
        _run(["import_results.py", "--run", run_dir, "--root", R, "--pX", args.pX], check=False)
        rep = os.path.join(R, args.pX, "__build__", "_stage", "import_report.json")
        if not os.path.isfile(rep):
            sys.exit("✗ RUN 导入校验未通过（import_report.json 未生成），中止。"
                     "\n  RUN 校验含：结构齐全 / validation=pass / manifest 哈希 / trace 勾稽。")
        print("✓ RUN 导入通过，数据门禁改走导入模式：data.json 依据 _stage/imported/ 证据撰写，禁止现算。")

    # 3) data.json 先行门禁（§5 步骤 3）
    dj = os.path.join(R, args.pX, "__build__", "_stage", "data.json")
    if not args.skip_data_gate:
        _step("data.json 先行门禁 (§5 步骤 3)")
        if not os.path.isfile(dj):
            if args.source_results:
                sys.exit(
                    "✗ 硬门禁：__build__/_stage/data.json 尚未生成。\n"
                    "  RUN 导入模式：请依据 _stage/imported/（数据/ + paper_trace.yaml 证据池）撰写 data.json，\n"
                    "  每个数值标 source 指向 RUN 相对路径；数字零现算，再让 animation 消费它。")
            sys.exit(
                "✗ 硬门禁：__build__/_stage/data.json 尚未生成。\n"
                "  请先写 _stage/code/ 下的实算脚本与 build_data.py，跑真实附件产出 data.json，\n"
                "  再让 animation 消费它。\n"
                "  （纯结构调试可用 --skip-data-gate 绕过，但该模式不产出可信成品。）")
        print("✓ data.json 已就位（animation 可消费）：%s" % dj)
    else:
        print("⚠ --skip-data-gate：已跳过 data.json 门禁（仅结构调试，产出不可信）。")

    # 4) 验收（§9 可执行验收 + 审核门勾稽）
    _step("验收 (verify --phase build --selfcheck)")
    r = _run(["verify.py", "--root", R, "--pX", args.pX, "--phase", "build", "--selfcheck"], check=False)
    if r.returncode != 0:
        sys.exit("✗ verify 自动校验存在失败项：不得 finalize。请修正 __build__ 后重跑本编排器。")

    # 5) finalize 事务性落盘
    _step("finalize 事务性落盘")
    _run(["scaffold.py", "finalize", args.pX, "--root", R])

    # 6) 可选 publish
    if args.publish:
        if not args.dest:
            sys.exit("✗ publish 需要 --dest <D>（外部交付根 public/cases）。")
        _step("publish 外推 (scaffold publish)")
        pub = ["scaffold.py", "publish", args.pX, "--root", R, "--dest", os.path.abspath(to_native(args.dest))]
        if args.no_git:
            pub.append("--no-git")
        if args.message:
            pub += ["-m", args.message]
        _run(pub, check=False)

    _step("完成")
    print("✓ 流水线执行完毕。运行态交付树：%s" % os.path.join(R, args.pX))
    if args.source_results:
        print("  模式：RUN 导入（结果与代码由论文智能体 RUN 产出，证据见交付树 _stage/imported/）")
    if args.slug and args.N:
        print("  记录 slug=%s N=%s（由平台注入，本编排器不推断）" % (args.slug, args.N))
    print("  后续：交付树由平台发布步骤 publish 到外部交付根 D；审核门（§7.7）须在 finalize 前 sign-off。")


if __name__ == "__main__":
    main()
