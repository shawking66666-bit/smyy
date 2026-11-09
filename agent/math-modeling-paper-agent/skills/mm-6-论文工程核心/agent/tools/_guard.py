"""求解脚本的运行时约束。

在目标脚本执行前安装审计钩子，限制：
- 写入、删除、改名只允许在运行目录内；
- 默认禁止网络连接；
- 默认禁止创建子进程（字体探测等只读命令除外）。

这不是操作系统级沙箱，无法阻止通过 ctypes 直接调用系统接口；它的目标是
把“误写、误删、联网、起进程”这类常见风险拦在运行目录边界内，并留下报告。
"""

from __future__ import annotations

import argparse
import json
import os
import runpy
import sys
import time
import traceback
from pathlib import Path

_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND
_WRITE_EVENTS = {
    "os.remove",
    "os.rmdir",
    "os.mkdir",
    "os.chmod",
    "os.chown",
    "os.truncate",
    "os.utime",
}
_TWO_PATH_EVENTS = {
    "os.rename",
    "os.replace",
    "os.link",
    "os.symlink",
    "shutil.copyfile",
    "shutil.move",
    "shutil.copytree",
}
_NETWORK_EVENTS = {
    "socket.connect",
    "socket.bind",
    "socket.getaddrinfo",
    "socket.gethostbyname",
    "socket.gethostbyaddr",
    "socket.sendto",
}
_PROCESS_EVENTS = {
    "os.system",
    "os.exec",
    "os.spawn",
    "os.posix_spawn",
    "os.fork",
    "os.forkpty",
}
_SAFE_SUBPROCESS = {"fc-list", "fc-cache", "fc-match"}


def _mode_writes(mode, flags) -> bool:
    if isinstance(mode, str) and any(char in mode for char in "wax+"):
        return True
    if isinstance(flags, int) and flags & _WRITE_FLAGS:
        return True
    return False


class Guard:
    def __init__(self, run_dir: Path, report_path: Path, *, allow_network: bool, allow_subprocess: bool):
        self.root = os.path.realpath(str(run_dir))
        self.report_path = report_path
        self.allow_network = allow_network
        self.allow_subprocess = allow_subprocess
        self.violations: list[str] = []
        self.started_at = time.time()
        self._busy = False
        self._finished = False
        report_path.parent.mkdir(parents=True, exist_ok=True)
        self._fd = os.open(
            str(report_path),
            os.O_WRONLY | os.O_CREAT | os.O_TRUNC,
            0o600,
        )

    def _inside(self, path) -> bool:
        if isinstance(path, int):
            return True
        try:
            target = os.path.realpath(os.fspath(path))
        except (TypeError, ValueError):
            return False
        return target == self.root or target.startswith(self.root + os.sep)

    def _write_report(self, status: str, exit_code: int, error: str = "") -> None:
        if self._busy or self._finished:
            return
        self._busy = True
        payload = {
            "schema_version": "1.0",
            "status": status,
            "started_at": self.started_at,
            "ended_at": time.time(),
            "exit_code": exit_code,
            "containment": {
                "mode": "audit",
                "writes": "run_dir",
                "network": self.allow_network,
                "subprocess": self.allow_subprocess,
            },
            "violations": self.violations,
            "error": error,
        }
        try:
            os.write(self._fd, json.dumps(payload, ensure_ascii=False).encode("utf-8"))
            os.fsync(self._fd)
        finally:
            self._busy = False

    def _deny(self, message: str) -> None:
        self.violations.append(message)
        self._write_report("blocked", 97, message)
        try:
            sys.stdout.flush()
            sys.stderr.write(f"[guard] {message}\n")
            sys.stderr.flush()
        finally:
            os._exit(97)

    def hook(self, event: str, args: tuple) -> None:
        if self._busy:
            return
        if event == "open":
            path = args[0] if args else None
            mode = args[1] if len(args) > 1 else None
            if _mode_writes(mode, None) and not self._inside(path):
                self._deny(f"拒绝写入运行目录之外: {path} (event=open)")
            return
        if event == "os.open":
            path = args[0] if args else None
            flags = args[1] if len(args) > 1 else None
            if _mode_writes(None, flags) and not self._inside(path):
                self._deny(f"拒绝写入运行目录之外: {path} (event=os.open)")
            return
        if event in _WRITE_EVENTS or event == "shutil.rmtree":
            if args and not self._inside(args[0]):
                self._deny(f"拒绝修改运行目录之外: {args[0]} (event={event})")
            return
        if event in _TWO_PATH_EVENTS:
            for path in args[:2]:
                if not self._inside(path):
                    self._deny(f"拒绝修改运行目录之外: {path} (event={event})")
            return
        if event == "subprocess.Popen":
            executable = args[0] if args else None
            argv = args[1] if len(args) > 1 else None
            if not executable and argv:
                executable = argv[0]
            base = os.path.basename(os.fsdecode(executable or "")).lower()
            if self.allow_subprocess or base in _SAFE_SUBPROCESS:
                return
            self._deny(f"拒绝创建子进程: {executable}（如需允许，使用 --allow-subprocess）")
            return
        if event in _PROCESS_EVENTS:
            if not self.allow_subprocess:
                self._deny(f"拒绝创建子进程或执行系统命令 (event={event})")
            return
        if event in _NETWORK_EVENTS:
            if not self.allow_network:
                self._deny(f"拒绝网络访问: {event}（如需允许，使用 --allow-network）")

    def finish(self, exit_code: int, error: str = "") -> None:
        if self._finished:
            return
        self._write_report("pass" if exit_code == 0 else "failed", exit_code, error)
        self._finished = True
        try:
            os.close(self._fd)
        except OSError:
            pass


def _split_argv(argv: list[str]) -> tuple[list[str], list[str]]:
    if "--" in argv:
        index = argv.index("--")
        return argv[:index], argv[index + 1:]
    return argv, []


def main(argv: list[str] | None = None) -> int:
    head, script_args = _split_argv(list(sys.argv[1:] if argv is None else argv))
    parser = argparse.ArgumentParser(description="在运行目录约束下执行 Python 脚本")
    parser.add_argument("--script", required=True)
    parser.add_argument("--run", required=True)
    parser.add_argument("--report", required=True)
    parser.add_argument("--allow-network", action="store_true")
    parser.add_argument("--allow-subprocess", action="store_true")
    args = parser.parse_args(head)

    script = Path(args.script).resolve()
    run_dir = Path(args.run).resolve()
    guard = Guard(
        run_dir,
        Path(args.report).resolve(),
        allow_network=args.allow_network,
        allow_subprocess=args.allow_subprocess,
    )

    sys.addaudithook(guard.hook)
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(run_dir))
    sys.path.insert(0, str(script.parent))
    os.chdir(run_dir)
    sys.argv = [str(script), *script_args]

    code = 0
    error = ""
    try:
        runpy.run_path(str(script), run_name="__main__")
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else (0 if exc.code is None else 1)
    except BaseException as exc:  # noqa: BLE001 - 需要保留原始 traceback 并写报告
        error = f"{type(exc).__name__}: {exc}"
        traceback.print_exc()
        code = 1
    finally:
        guard.finish(code, error)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
