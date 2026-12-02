"""案例环境与路径。复制到案例的代码目录，与各问脚本一起交付。"""

import os
from pathlib import Path


# ==================== 路径设置｜只改这里 ====================
CODE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CODE_DIR
CASE_ROOT = CODE_DIR.parent
CASE_ID = ""
SERVER_WORKSPACE_ROOT = Path(os.environ.get("SMYY_SERVER_ROOT", ""))
SERVER_INPUT_SUBDIRS = ("result/data", "attachments")

# 支撑材料被整体复制出去单独复跑时，脚本所在目录的父目录就是支撑材料的根，
# 此时不能再拼一层“支撑材料/”。
_SUP_ROOT = CASE_ROOT / "支撑材料"
_SUP_ROOT = _SUP_ROOT if _SUP_ROOT.is_dir() else CASE_ROOT

LOCAL_ATTACH_DIR = _SUP_ROOT / "02_数据与参考资料/数据附件"
LOCAL_DATA_DIR = PROJECT_ROOT / "data"
LOCAL_RESULT_DIR = _SUP_ROOT / "03_补充结果与证明/结果表"

SKILL_SCRIPTS = Path(os.environ.get("USERPROFILE", "")) / ".workbuddy/skills/mm-case-factory/scripts"
ANIMATION_DIR = CASE_ROOT / "动画演示"
PAPER_DIR = CASE_ROOT / "论文"
REPLAY_TEMPLATE = SKILL_SCRIPTS.parent / "assets/hzb18a-source/replay.html"
REPLAY_SHOTS = CASE_ROOT / "复现/shots"
REPLAY_PATH = CASE_ROOT / "复现/复现页_2025美赛MCM-A楼梯磨损_replay_v1.html"

SANDBOX_ATTACH_SUBDIR = "data"
SANDBOX_DATA_SUBDIR = "output/data"
SANDBOX_RESULT_SUBDIR = "output"
# ============================================================


_local_only = os.environ.get("MM_CASE_LOCAL_ONLY") == "1"
_sandbox_workspace = "" if _local_only else os.environ.get("SMYY_WORKSPACE", "")

if _sandbox_workspace:
    _root = Path(_sandbox_workspace)
    ATTACH_DIRS = (_root / SANDBOX_ATTACH_SUBDIR,)
    DATA_DIR = _root / SANDBOX_DATA_SUBDIR
    RESULT_DIR = _root / SANDBOX_RESULT_SUBDIR
else:
    ATTACH_DIRS = (LOCAL_ATTACH_DIR,)
    if CASE_ID and SERVER_WORKSPACE_ROOT.is_absolute() and not _local_only:
        _case = SERVER_WORKSPACE_ROOT / CASE_ID
        ATTACH_DIRS += tuple(_case / subdir for subdir in SERVER_INPUT_SUBDIRS)
    DATA_DIR = LOCAL_DATA_DIR
    RESULT_DIR = LOCAL_RESULT_DIR


def attachment_path(filename, *aliases):
    """按配置的目录和文件名查找附件。别名由案例显式指定。"""
    for directory in ATTACH_DIRS:
        for name in (filename, *aliases):
            candidate = directory / name
            if candidate.is_file():
                return candidate
    names = " / ".join((filename, *aliases))
    searched = "\n".join(f"  {directory}" for directory in ATTACH_DIRS)
    raise FileNotFoundError(f"找不到附件 {names}，请检查 case_config.py。已查目录：\n{searched}")


def attachment_out(filename):
    """数据附件只在生成阶段写一次，落回查找目录的第一项。"""
    directory = ATTACH_DIRS[0]
    directory.mkdir(parents=True, exist_ok=True)
    return directory / filename


def result_path(filename):
    path = RESULT_DIR / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def prepare_outputs():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    RESULT_DIR.mkdir(parents=True, exist_ok=True)


if __name__ == "__main__":
    print("路径配置", Path(__file__).resolve())
    print("案例编号", CASE_ID or "待填写")
    print("环境", "SMYY 沙箱" if _sandbox_workspace else "本地或服务器 Python")
    for directory in ATTACH_DIRS:
        print("查找附件", directory)
    print("中间数据", DATA_DIR)
    print("结果目录", RESULT_DIR)
