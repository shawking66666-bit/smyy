"""案例环境与路径。复制到案例的代码目录，与各问脚本一起交付。"""

import os
from pathlib import Path


# ==================== 路径设置｜只改这里 ====================
CODE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CODE_DIR  # 原项目若为 project/src/脚本.py，改成 CODE_DIR.parent

CASE_ID = ""  # 平台分配后手填，例如 "p12"。待定时留空
SERVER_WORKSPACE_ROOT = Path("/data/data/workspaces/cab4a2df-23fa-4ad9-b6f0-5012c1e42bff")
SERVER_INPUT_SUBDIRS = ("result/data", "attachments")  # 路径相对于 CASE_ID

LOCAL_ATTACH_DIR = PROJECT_ROOT / "附件"
LOCAL_ATTACH_FALLBACK = (PROJECT_ROOT.parent / "附件", PROJECT_ROOT)
LOCAL_DATA_DIR = PROJECT_ROOT / "data"
LOCAL_RESULT_DIR = PROJECT_ROOT  # 沿用当前案例的代码目录

PRODUCTION_FILE = "附件2：2024.1-8生产系统数据 4.14.xlsx"
PRODUCTION_ALIASES = ("附件2.xlsx", "2.xlsx")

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
    ATTACH_DIRS = (LOCAL_ATTACH_DIR, *LOCAL_ATTACH_FALLBACK)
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
