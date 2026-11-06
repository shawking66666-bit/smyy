# -*- coding: utf-8 -*-
"""case-fivefolders 隔离脚手架（v2.6 改造版）

双层根模型（详见 开发文档 §4 / SKILL.md）：
  运行态根 R = runtimes/{agentId}/{sessionId}   ← 本脚本唯一可写域
  外部交付根 D = public/cases（位于外部 smyy 仓库）← 仅 publish 步骤写入，不进本脚本默认逻辑

本脚本职责严格限定在 R 内：
  init     在 R/<pX>/__build__/ 下建交付面骨架（animation / replay）与中间物层（_stage/code）
  finalize 把 __build__ 校验通过的产物事务性落盘到 R/<pX>/<folder>/（同盘原子 rename，可重入）
  clean    仅删 __build__（放弃本次）
  status   打印 __build__ 与运行态交付树现状
  archive  把外部交付树 D/<pX> 既有成品归档到 D/<pX>/_archive/v(prev)/（供 publish 调用）
  publish  R/<pX>/ → D/<pX>/ 外推 + git 提交；凭据由平台提供，不进脚本
  baseline 重新生成 references/asset_baseline.json（模板 SHA-256 基线）

路径统一正斜杠，Windows + Git Bash 兼容。

用法：
  python scaffold.py init    <pX> --root <R>
  python scaffold.py finalize <pX> --root <R>
  python scaffold.py clean   <pX> --root <R>
  python scaffold.py status  <pX> --root <R>
  python scaffold.py archive <pX> --dest <D>
  python scaffold.py publish <pX> --root <R> --dest <D> [--no-git] [-m "msg"]
  python scaffold.py baseline

注意：
  * 生产环境 --root 必须由平台注入（运行态根 R）；本地调试可传任意 --root。
  * 不传 --root 时回退到环境变量 CF_ROOT；仍缺失则报错退出（绝不默认写 public/cases，避免越界）。
  * finalize 已是「保存」语义：落盘即覆盖会话内旧交付树；旧版本保护在 publish 阶段归档。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

# 交付面：finalize 落盘与 publish 外推的范围。
# 2026-11-03 范围裁剪：只交付动画与复现。guide / result 不再产出；
# code 降级为数据通道中间物（见 STAGE_ONLY），仍实算、仍提供溯源，但不占交付面。
# v2.10.0 分工改造：RUN 导入模式（_stage/import_report.json 存在）下交付面恢复
# animation / replay / code / result——内容从论文智能体 RUN 目录搬运（见
# tools/import_results.py），本包不自主实算。
FOLDERS = ["animation", "replay"]
FOLDERS_IMPORT = ["animation", "replay", "code", "result"]
IMPORT_REPORT = "import_report.json"   # 位于 _stage/ 下，RUN 导入模式的形态标记

# 数据通道中间物：生成阶段照旧产出（跑附件、出 data.json），但落点从 __build__/<folder>/
# 下沉到 __build__/_stage/<folder>/，不进交付面。数字来源仍是实算，不因此改为推断。
STAGE_ONLY = ["code"]

# 建区目录：交付面 + 中间物层（_stage 及其下的 STAGE_ONLY 子目录）+ 导入证据区
def build_dirs():
    return FOLDERS + ["_stage"] + ["_stage/" + f for f in STAGE_ONLY] + ["_stage/imported"]

# 活跃模板（与 FOLDERS 对应）：baseline 只标记这几份在用，其余模板保留但不再强制比对。
ACTIVE_TEMPLATES = {"animation": "animation-shell.html", "replay": "replay-shell.html"}

# 复制时忽略的临时产物（code/ 运行可能产生 __pycache__，不应进入交付树）
COPY_IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc")

# 把 Git Bash / MSYS 风格绝对路径（/c/foo → C:\foo）转换为原生 Windows 形式。
_MSYS_RE = re.compile(r'^/([a-zA-Z])/(.*)$')


def to_native(p):
    p = (p or "").replace("\\", "/")
    m = _MSYS_RE.match(p)
    if m and os.name == "nt":
        p = "%s:/%s" % (m.group(1).upper(), m.group(2))
    return p


def script_dir():
    return os.path.dirname(os.path.abspath(__file__))


def agent_dir():
    # skills/<skill>/scripts/../../.. = Agent 包根（skills 双源副本，见 SYNC.md；tools/ 侧为两级父目录）
    return os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def knowledge_refs():
    return os.path.join(agent_dir(), "knowledge", "references")


def knowledge_assets():
    return os.path.join(agent_dir(), "knowledge", "assets")


def resolve_root(root):
    """运行态根 R。生产由平台注入；本地可 env CF_ROOT 或显式 --root。"""
    if root:
        return os.path.abspath(to_native(root))
    env = os.environ.get("CF_ROOT")
    if env:
        return os.path.abspath(to_native(env))
    sys.exit(
        "✗ 未指定 --root（运行态根 R）。\n"
        "  生产环境由平台调度层注入 R=runtimes/{agentId}/{sessionId}；\n"
        "  本地调试传 --root <dir>，或设置环境变量 CF_ROOT。\n"
        "  本脚本绝不默认写 public/cases，以防隔离越界。"
    )


def build_dir(root, pX):
    return os.path.join(root, pX, "__build__")


def dest_dir(root, pX):
    return os.path.join(root, pX)


def folder_nonempty(d):
    return os.path.isdir(d) and any(os.scandir(d))


def is_import_tree(tree):
    """tree 为 __build__ 或交付树：其 _stage/ 下存在导入报告即 RUN 导入形态。"""
    return os.path.isdir(tree) and os.path.isfile(os.path.join(tree, "_stage", IMPORT_REPORT))


def tree_folders(tree):
    """该树的交付面集合：导入形态返回四文件夹，否则默认两文件夹。"""
    return FOLDERS_IMPORT if is_import_tree(tree) else FOLDERS


def delivery_complete(root, pX):
    dd = dest_dir(root, pX)
    return all(folder_nonempty(os.path.join(dd, f)) for f in tree_folders(dd))


# --------------------------------------------------------------------------- #
# 命令实现
# --------------------------------------------------------------------------- #
def cmd_init(args):
    root = resolve_root(args.root)
    bd = build_dir(root, args.pX)
    created = []
    for f in build_dirs():
        d = os.path.join(bd, *f.split("/"))
        os.makedirs(d, exist_ok=True)
        created.append(d)
    msg = "✓ 已建隔离构建区（交付面 %s；中间物层 %s）：\n  " % (
        "/".join(FOLDERS), "/".join("_stage/" + f for f in STAGE_ONLY)) + "\n  ".join(created)
    if folder_nonempty(dest_dir(root, args.pX)):
        msg += "\n提示：运行态交付树 %s 已存在内容，finalize 将事务性覆盖（旧版本保护在 publish 阶段归档）。" % dest_dir(root, args.pX)
    print(msg)


def _atomic_commit(staging, dest):
    """把整目录 staging 原子提交为 dest（同盘 os.replace 即原子操作）。
    先整目录备份 dest（若有）→ os.replace(staging, dest) → 成功删备份 / 失败回滚。
    Windows 上 os.replace 对含锁文件（如 __pycache__ 的 .pyc）的非空目录可能报
    WinError 5，故 dest→bak 的备份改用 shutil.move（rename 受锁时回退 copy+delete）。"""
    bak = dest + ".bak"
    had_bak = os.path.isdir(dest)
    if had_bak:
        try:
            os.replace(dest, bak)
        except Exception:
            shutil.move(dest, bak)   # 鲁棒回退：复制后删除，规避目录锁
    try:
        os.replace(staging, dest)
    except Exception:
        # 回滚：删掉可能已部分提交的 dest，恢复备份
        if not os.path.isdir(dest) and had_bak:
            shutil.move(bak, dest)
        raise
    else:
        if had_bak:
            shutil.rmtree(bak, ignore_errors=True)


def cmd_finalize(args):
    root = resolve_root(args.root)
    bd = build_dir(root, args.pX)
    dd = dest_dir(root, args.pX)

    # 幂等：无 __build__ 但交付树已完整 → 视为成功
    if not os.path.isdir(bd):
        if delivery_complete(root, args.pX):
            print("✓ 交付树已完整，finalize 幂等跳过（__build__ 不存在）。")
            return
        sys.exit("✗ 隔离构建区不存在且无完整交付树：%s\n  先运行 init 并在 __build__ 下生成交付面（animation / replay）内容。" % bd)

    # 0) 硬门禁：data.json 须先于 animation 生成
    #    animation 的所有上屏数值都来自 data.json（见 verify §9.1 数值纪律）；
    #    若 animation/ 已落文件但 __build__/_stage/data.json 缺失或无效，禁止落盘。
    stage_dj = os.path.join(bd, "_stage", "data.json")
    anim_d = os.path.join(bd, "animation")
    anim_has = os.path.isdir(anim_d) and any(f.endswith(".html") for f in os.listdir(anim_d))
    if anim_has:
        if not os.path.isfile(stage_dj):
            sys.exit(
                "✗ 硬门禁：animation/ 已生成但 __build__/_stage/data.json 缺失。\n"
                "  data.json 须先于 animation 生成（独立模式先跑 build_data.py；导入模式依据\n"
                "  _stage/imported/ 证据池撰写）。中止 finalize，不落残缺。")
        try:
            with open(stage_dj, encoding="utf-8") as _fj:
                json.load(_fj)
        except Exception as e:
            sys.exit("✗ 硬门禁：__build__/_stage/data.json 不是合法 JSON（%s）。修正后再 finalize。" % e)

    # 0.2) RUN 导入模式门禁：导入报告必须存在且 status=pass（finalize 前最后确认）
    if is_import_tree(bd):
        try:
            with open(os.path.join(bd, "_stage", IMPORT_REPORT), encoding="utf-8") as _f:
                _rep = json.load(_f)
            if _rep.get("status") != "pass":
                sys.exit("✗ 导入门禁：import_report.json status=%s ≠ pass，禁止 finalize。" % _rep.get("status"))
        except json.JSONDecodeError as e:
            sys.exit("✗ 导入门禁：import_report.json 非法 JSON（%s）。重跑 tools/import_results.py。" % e)

    # 0.5) 软校验：数据通道中间物（_stage/code）——仅独立实算模式。
    #     code 已不进交付面，但仍是数字溯源凭证；缺实算脚本意味着 animation 的数字没有出处。
    #     RUN 导入模式下溯源凭证是 _stage/imported/代码/，本项不适用。
    #     只警告不阻断——题源本身无可计算附件的场景允许纯引文通道。
    if anim_has and not is_import_tree(bd):
        for f in STAGE_ONLY:
            sd = os.path.join(bd, "_stage", f)
            n_py = sum(1 for x in os.listdir(sd) if x.endswith(".py")) if os.path.isdir(sd) else 0
            if n_py == 0:
                print("⚠ 警告：__build__/_stage/%s 下无 .py 实算脚本，animation 的数字将缺少附件实算通道。" % f)

    # 1) 逐文件夹校验齐全（生成阶段只写 __build__；导入形态交付面为四文件夹）
    folders = tree_folders(bd)
    missing = [f for f in folders if not os.path.isdir(os.path.join(bd, f))]
    if missing:
        sys.exit("✗ 以下交付面文件夹在 __build__ 缺失，中止 finalize（不落残缺）：%s" % ", ".join(missing))

    empty_warn = [f for f in folders if not any(os.scandir(os.path.join(bd, f)))]
    if empty_warn:
        print("⚠ 警告：%s 为空，finalize 后将落空文件夹（生成阶段未写入）。" % ", ".join(empty_warn))

    # 2) 复制到 staging（同盘），全量就绪后再提交
    staging = dd + ".staging"
    if os.path.isdir(staging):
        shutil.rmtree(staging, ignore_errors=True)
    try:
        shutil.copytree(bd, staging, ignore=COPY_IGNORE)
    except Exception as e:
        sys.exit("✗ 复制到 staging 失败：%s" % e)

    # 3) 二次校验 staging 齐全
    stage_missing = [f for f in folders if not folder_nonempty(os.path.join(staging, f))]
    if stage_missing:
        shutil.rmtree(staging, ignore_errors=True)
        sys.exit("✗ staging 阶段发现空文件夹，中止：%s" % ", ".join(stage_missing))

    # 4) 事务性提交：staging → dest（原子 rename + 失败回滚）
    try:
        _atomic_commit(staging, dd)
    except Exception as e:
        print("✗ finalize 提交失败，已回滚到提交前状态，__build__ 保留可重试：%s" % e)
        sys.exit(1)
    finally:
        if os.path.isdir(staging):
            shutil.rmtree(staging, ignore_errors=True)

    # 5) 提交成功，删除隔离构建区
    shutil.rmtree(bd, ignore_errors=True)
    print("✓ finalize 完成（事务性落盘），运行态交付树：%s" % dd)
    print("✓ 已删除隔离构建区 %s" % bd)
    print("  交付面：%s（_stage/ 为中间物层，供数字溯源，不作为交付内容）" % " / ".join(folders))


def cmd_clean(args):
    root = resolve_root(args.root)
    bd = build_dir(root, args.pX)
    if not os.path.isdir(bd):
        print("隔离构建区不存在，无需清理：%s" % bd)
        return
    shutil.rmtree(bd, ignore_errors=True)
    print("✓ 已删除隔离构建区：%s" % bd)


def _count(d):
    return sum(1 for _ in os.scandir(d)) if os.path.isdir(d) else 0


def cmd_status(args):
    root = resolve_root(args.root)
    bd = build_dir(root, args.pX)
    dd = dest_dir(root, args.pX)
    print("运行态根 R：%s" % root)
    print("\n[隔离构建区 __build__]")
    if os.path.isdir(bd):
        for f in tree_folders(bd):
            print("  %-16s %d 项" % (f + "/", _count(os.path.join(bd, f))))
        print("  %-16s" % "— 中间物层 —")
        for f in STAGE_ONLY:
            print("  %-16s %d 项" % ("_stage/" + f + "/", _count(os.path.join(bd, "_stage", f))))
    else:
        print("  （不存在）")
    print("\n[运行态交付树]")
    if os.path.isdir(dd):
        for f in tree_folders(dd):
            d = os.path.join(dd, f)
            if os.path.isdir(d):
                print("  %-16s %d 项" % (f + "/", _count(d)))
            else:
                print("  %-16s （未生成）" % (f + "/"))
        if os.path.isdir(os.path.join(dd, "_stage")):
            print("  %-16s %d 项（中间物，非交付内容）" % ("_stage/", _count(os.path.join(dd, "_stage"))))
        print("  完整性：%s" % ("完整 ✓" if delivery_complete(root, args.pX) else "不完整 ✗"))
    else:
        print("  （不存在）")


def _detect_version(tree_dir):
    """抽取 _v<数字> 版本号；找不到返回 'prev'。

    code 已降级为中间物（2026-11-03 范围裁剪），故优先读 _stage/code/ 下的实算脚本名；
    code/ 与 replay/ 作为历史交付树与兜底留在回退链中。
    """
    best = None
    cand_dirs = [os.path.join(tree_dir, *p.split("/")) for p in ("_stage/code", "code", "replay")]
    cand_dirs = [d for d in cand_dirs if os.path.isdir(d)] or [tree_dir]
    for cd in cand_dirs:
        for name in os.listdir(cd):
            m = re.search(r'_v(\d+)', name)
            if m:
                v = int(m.group(1))
                best = v if best is None else max(best, v)
    return str(best) if best is not None else "prev"


def cmd_archive(args):
    """把外部交付树 D/<pX> 既有成品归档到 D/_archive/<pX>/v(prev)/。"""
    D = args.dest
    if not D:
        sys.exit("✗ archive 需要 --dest <D>（外部交付根）。")
    D = os.path.abspath(to_native(D))
    ddir = os.path.join(D, args.pX)
    if not folder_nonempty(ddir):
        print("（外部交付树 %s 不存在或为空，无需归档）" % ddir)
        return
    prior = _detect_version(ddir)
    archive_root = os.path.join(D, "_archive", args.pX)
    target = os.path.join(archive_root, "v" + prior)
    i = 1
    while os.path.exists(target):
        target = os.path.join(archive_root, "v%s_%d" % (prior, i))
        i += 1
    os.makedirs(archive_root, exist_ok=True)
    os.replace(ddir, target)
    print("✓ 已归档旧版（v%s）至：%s" % (prior, target))


def _git_push(D, pX, message):
    """在 D（外部 git 仓库）提交并推送。凭据由平台/环境提供，不进脚本。"""
    try:
        subprocess.run(["git", "-C", D, "add", "-A"], check=True, capture_output=True)
        subprocess.run(["git", "-C", D, "commit", "-m", message], check=True, capture_output=True)
        subprocess.run(["git", "-C", D, "push"], check=True, capture_output=True)
    except (subprocess.CalledProcessError, FileNotFoundError) as e:
        sys.stderr.write(
            "⚠ git 提交/推送失败：%s\n"
            "  运行态成品已复制到 D，但未入库。请由平台发布步骤用其凭据补 push；\n"
            "  或在 D 手动执行：git add -A && git commit -m '%s' && git push\n" % (e, message)
        )
        sys.exit(2)


def cmd_publish(args):
    """R/<pX>/ → D/<pX>/ 外推 + git。旧版先归档，外推幂等覆盖。"""
    R = resolve_root(args.root)
    if not delivery_complete(R, args.pX):
        sys.exit("✗ 运行态交付树不完整，请先 finalize：%s" % dest_dir(R, args.pX))
    if not args.dest:
        sys.exit("✗ publish 需要 --dest <D>（外部交付根 public/cases）。")
    D = os.path.abspath(to_native(args.dest))
    src = dest_dir(R, args.pX)
    ddir = os.path.join(D, args.pX)

    # 1) 归档既有旧版（publish 前的版本保护）
    if folder_nonempty(ddir):
        prior = _detect_version(ddir)
        archive_root = os.path.join(D, "_archive", args.pX)
        target = os.path.join(archive_root, "v" + prior)
        i = 1
        while os.path.exists(target):
            target = os.path.join(archive_root, "v%s_%d" % (prior, i))
            i += 1
        os.makedirs(archive_root, exist_ok=True)
        os.replace(ddir, target)
        print("✓ 已归档旧版（v%s）至：%s" % (prior, target))

    # 2) 外推：复制运行态交付树到外部交付根
    if os.path.isdir(ddir):
        shutil.rmtree(ddir, ignore_errors=True)
    shutil.copytree(src, ddir, ignore=COPY_IGNORE)
    print("✓ 已外推运行态成品至：%s" % ddir)

    # 3) git 提交 + 推送（凭据不进脚本）
    if not args.no_git:
        msg = args.message or ("chore: publish %s v%s via case-fivefolders agent" % (args.pX, _detect_version(src)))
        _git_push(D, args.pX, msg)
        print("✓ git 已提交并推送")
    else:
        print("（跳过 git：--no-git）")


def cmd_baseline(args):
    """重新生成 references/asset_baseline.json：四类模板 SHA-256。"""
    assets_dir = knowledge_assets()
    refs_dir = knowledge_refs()
    names = ["animation-shell.html", "code-skeleton.py", "guide-shell.html", "result-shell.html", "replay-shell.html"]
    out = {"generated_at": args.date, "purpose": "四类模板 SHA-256 基线，供 §9.1『模板未被改写』判据比对。", "algorithm": "sha256", "assets": {}}
    for n in names:
        p = os.path.join(assets_dir, n)
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for blk in iter(lambda: f.read(65536), b""):
                h.update(blk)
        out["assets"][n] = {"sha256": h.hexdigest(), "bytes": os.path.getsize(p)}
    os.makedirs(refs_dir, exist_ok=True)
    with open(os.path.join(refs_dir, "asset_baseline.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
    print("✓ 已重新生成 %s" % os.path.join(refs_dir, "asset_baseline.json"))
    active = set(ACTIVE_TEMPLATES.values())
    for n, v in out["assets"].items():
        print("  %-22s %s%s" % (n, v["sha256"], "" if n in active else "  （非活跃：当前交付面不含该类型）"))


# --------------------------------------------------------------------------- #
def main():
    ap = argparse.ArgumentParser(description="case-fivefolders 隔离脚手架（v2.6）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("init", help="建隔离构建区骨架")
    p.add_argument("pX"); p.add_argument("--root", default=None, help="运行态根 R（平台注入；或 env CF_ROOT；本地调试传目录）")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("finalize", help="事务性落盘到运行态交付树")
    p.add_argument("pX"); p.add_argument("--root", default=None)
    p.set_defaults(func=cmd_finalize)

    p = sub.add_parser("clean", help="仅删 __build__")
    p.add_argument("pX"); p.add_argument("--root", default=None)
    p.set_defaults(func=cmd_clean)

    p = sub.add_parser("status", help="打印 __build__ 与交付树现状")
    p.add_argument("pX"); p.add_argument("--root", default=None)
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("archive", help="归档外部交付树旧版到 _archive/v(prev)/")
    p.add_argument("pX"); p.add_argument("--dest", default=None, help="外部交付根 D=public/cases")
    p.set_defaults(func=cmd_archive)

    p = sub.add_parser("publish", help="运行态成品外推到 D + git 提交")
    p.add_argument("pX")
    p.add_argument("--root", default=None, help="运行态根 R（源）")
    p.add_argument("--dest", default=None, help="外部交付根 D=public/cases（目标）")
    p.add_argument("--no-git", action="store_true", help="跳过 git 提交/推送")
    p.add_argument("-m", "--message", default=None, help="git commit 信息")
    p.set_defaults(func=cmd_publish)

    p = sub.add_parser("baseline", help="重新生成 asset_baseline.json")
    p.add_argument("--date", default="2026-11-02")
    p.set_defaults(func=cmd_baseline)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
