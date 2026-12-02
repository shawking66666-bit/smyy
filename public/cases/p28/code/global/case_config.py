"""案例环境与路径。复制到案例的代码目录，与各问脚本一起交付。"""

import os
from pathlib import Path


# ==================== 路径设置｜只改这里 ====================
CODE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CODE_DIR  # 原项目若为 project/src/脚本.py，改成 CODE_DIR.parent

CASE_ID = ""  # 生成时保持空字符串，平台分配后由用户手填
SERVER_WORKSPACE_ROOT = Path(os.environ.get("SMYY_SERVER_ROOT", ""))  # 留空＝不读服务器存储；换机器不用改这里
SERVER_INPUT_SUBDIRS = ("result/data", "attachments")  # 路径相对于 CASE_ID

LOCAL_ATTACH_DIR = PROJECT_ROOT / "附件"
LOCAL_DATA_DIR = PROJECT_ROOT / "data"
LOCAL_RESULT_DIR = PROJECT_ROOT / "output"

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
    """按配置的目录和文件名查找附件。别名由案例显式指定。

    支持两种上传布局：
      ① 保留子目录：附件/附件1/A1.csv（本机与完整包）
      ② 摊平到根：附件/A1.csv（平台上传时子目录被压平）
    布局 ② 下按 basename 回退匹配，避免「读取不到附件」。
    """
    for directory in ATTACH_DIRS:
        for name in (filename, *aliases):
            candidate = directory / name
            if candidate.is_file():
                return candidate
        # 摊平回退：用 basename 在附件根目录下再找一次
        base = Path(filename).name
        if base != filename:
            flat = directory / base
            if flat.is_file():
                return flat
    names = " / ".join((filename, *aliases))
    searched = "\n".join(f"  {directory}" for directory in ATTACH_DIRS)
    raise FileNotFoundError(f"找不到附件 {names}，请检查 case_config.py。已查目录：\n{searched}")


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
