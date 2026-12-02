"""案例环境与路径。复制到案例的代码目录，与各问脚本一起交付。"""

import os
from pathlib import Path


# ==================== 路径设置｜只改这里 ====================
CODE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CODE_DIR
# 案例根自动探测：代码可能放在 代码/ 也可能放在 支撑材料/可运行的源程序代码/，
# 两种层级的父目录数不同，靠「向上找到含 支撑材料 的目录」确定，避免写死。
def _find_case_root(start):
    for d in (start, *start.parents):
        if (d / "支撑材料").is_dir():
            return d
    return start.parent

CASE_ROOT = _find_case_root(CODE_DIR)
CASE_ID = ""
SERVER_WORKSPACE_ROOT = Path(os.environ.get("SMYY_SERVER_ROOT", ""))
SERVER_INPUT_SUBDIRS = ("result/data", "attachments")

LOCAL_ATTACH_DIR = CASE_ROOT / "支撑材料/自主查阅与使用的数据"
LOCAL_DATA_DIR = PROJECT_ROOT / "data"
LOCAL_RESULT_DIR = CASE_ROOT / "支撑材料/中间结果图表"

SKILL_SCRIPTS = Path(os.environ.get("USERPROFILE", "")) / ".workbuddy/skills/mm-case-factory/scripts"
ANIMATION_DIR = CASE_ROOT / "动画演示"
REPORT_PATH = CASE_ROOT / "成果/成果页.html"
REPLAY_TEMPLATE = SKILL_SCRIPTS.parent / "assets/hzb18a-source/replay.html"
REPLAY_SHOTS = CASE_ROOT / "复现/shots"
REPLAY_PATH = CASE_ROOT / "复现/复现页_2026美赛ICM-F生成式AI取舍_replay_v1.html"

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
