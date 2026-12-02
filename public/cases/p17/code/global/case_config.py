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
SANDBOX_ATTACH_ZIP = "附件数据.zip"  # 平台不自动解压；检测到就解到 data/
# ============================================================


def _unpack_sandbox_zip(root: Path) -> None:
    """把平台平铺到 data/ 的数据包解压回原目录结构。

    SMYY 前端把每个附件按文件名放进 data/，不会自动解压 zip。若数据包内
    带 附件1/ 这类目录，代码按目录取文件时会失败，因此在这里自解压。
    """
    import zipfile

    data_root = root / SANDBOX_ATTACH_SUBDIR
    archive = data_root / SANDBOX_ATTACH_ZIP
    if not archive.is_file():
        return

    with zipfile.ZipFile(archive) as bundle:
        tops = {name.split("/", 1)[0] for name in bundle.namelist()
                if "/" in name and not name.startswith("__MACOSX")}
        if tops and any((data_root / top).is_dir() for top in tops):
            return
        base = data_root.resolve()
        for info in bundle.infolist():
            target = (data_root / info.filename).resolve()
            try:
                inside = os.path.commonpath([str(base), str(target)]) == str(base)
            except ValueError:
                inside = False
            if not inside:
                raise ValueError(f"沙箱附件包含越界路径，拒绝解压：{info.filename}")
        bundle.extractall(data_root)


_local_only = os.environ.get("MM_CASE_LOCAL_ONLY") == "1"
_sandbox_workspace = "" if _local_only else os.environ.get("SMYY_WORKSPACE", "")

if _sandbox_workspace:
    _root = Path(_sandbox_workspace)
    _unpack_sandbox_zip(_root)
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
    names = [filename, *aliases]
    if "/" in filename or "\\" in filename:
        names.append(Path(filename.replace("\\", "/")).name)
    for directory in ATTACH_DIRS:
        for name in names:
            candidate = directory / name
            if candidate.is_file():
                return candidate
    names_text = " / ".join(names)
    searched = "\n".join(f"  {directory}" for directory in ATTACH_DIRS)
    raise FileNotFoundError(f"找不到附件 {names_text}，请检查 case_config.py。已查目录：\n{searched}")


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
