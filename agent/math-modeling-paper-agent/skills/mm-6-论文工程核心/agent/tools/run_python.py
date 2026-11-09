"""受限 Python 脚本执行器。

约束：
- 只执行运行目录内的 .py 文件；
- 不经过 shell，禁止管道与命令拼接；
- 子进程内安装审计钩子：写盘限定在运行目录、默认禁止网络与新建进程；
- 清除密钥类环境变量，HOME/TEMP/缓存重定向到运行目录；
- POSIX 下设置 CPU、文件大小、文件描述符上限；
- 设置超时，超时后终止整个进程组；
- 每次执行写入 JSON 日志（脚本哈希、退出码、耗时、约束报告、输出尾部）。

本工具仍不是操作系统级沙箱：ctypes、已授权子进程等路径无法完全约束，
只适合执行可信成员编写的求解代码。
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

from agent.runtime.artifacts import (
    atomic_write_json,
    now_iso,
    sha256_file,
    tail_text,
)
from agent.runtime.errors import ToolError

_SECRET_MARKERS = (
    "API_KEY",
    "APIKEY",
    "ACCESS_KEY",
    "SECRET",
    "TOKEN",
    "PASSWORD",
    "PASSWD",
    "CREDENTIAL",
    "PRIVATE_KEY",
)
_DROP_ENV = {
    "PYTHONPATH",
    "PYTHONHOME",
    "PYTHONSTARTUP",
    "PYTHONINSPECT",
    "PYTHONBREAKPOINT",
    "SSLKEYLOGFILE",
}


def _child_env(run_dir: Path) -> tuple[dict[str, str], list[str]]:
    env = dict(os.environ)
    removed: list[str] = []
    for key in list(env):
        upper = key.upper()
        if upper in _DROP_ENV or any(marker in upper for marker in _SECRET_MARKERS):
            env.pop(key, None)
            removed.append(key)

    sandbox = run_dir / ".state" / "sandbox"
    home = sandbox / "home"
    tmp = sandbox / "tmp"
    cache = sandbox / "cache"
    for path in (home, tmp, cache, sandbox / "config", sandbox / "data"):
        path.mkdir(parents=True, exist_ok=True)

    env.update({
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUTF8": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "MPLBACKEND": "Agg",
        "MPLCONFIGDIR": str(run_dir / ".state" / "mpl"),
        "MM_AGENT_RUN_DIR": str(run_dir),
        "MM_AGENT_CONTAINED": "1",
        "HOME": str(home),
        "USERPROFILE": str(home),
        "TEMP": str(tmp),
        "TMP": str(tmp),
        "TMPDIR": str(tmp),
        "XDG_CACHE_HOME": str(cache),
        "XDG_CONFIG_HOME": str(sandbox / "config"),
        "XDG_DATA_HOME": str(sandbox / "data"),
    })
    return env, sorted(removed)


def _limit_setter(*, memory_mb: int | None, cpu_seconds: int, file_mb: int, nofile: int):
    def apply() -> None:
        import resource

        if memory_mb:
            cap = memory_mb * 1024 * 1024
            for name in ("RLIMIT_AS", "RLIMIT_DATA"):
                if hasattr(resource, name):
                    try:
                        resource.setrlimit(getattr(resource, name), (cap, cap))
                    except (ValueError, OSError):
                        pass
        if hasattr(resource, "RLIMIT_CPU") and cpu_seconds:
            try:
                resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds + 5))
            except (ValueError, OSError):
                pass
        if hasattr(resource, "RLIMIT_FSIZE") and file_mb:
            cap = file_mb * 1024 * 1024
            try:
                resource.setrlimit(resource.RLIMIT_FSIZE, (cap, cap))
            except (ValueError, OSError):
                pass
        if hasattr(resource, "RLIMIT_NOFILE") and nofile:
            try:
                resource.setrlimit(resource.RLIMIT_NOFILE, (nofile, nofile))
            except (ValueError, OSError):
                pass

    return apply


def _kill_tree(proc: subprocess.Popen) -> None:
    if os.name == "posix":
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            proc.kill()
        return
    proc.kill()
    try:
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            capture_output=True,
            shell=False,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        pass


def _read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def run_script(
    script: str | Path,
    *,
    run_dir: str | Path,
    args: list[str] | None = None,
    timeout: int = 600,
    log_dir: str | Path | None = None,
    allow_network: bool = False,
    allow_subprocess: bool = False,
    memory_mb: int | None = None,
    cpu_seconds: int | None = None,
    file_mb: int = 2048,
    nofile: int = 1024,
) -> dict:
    run_dir = Path(run_dir).resolve()
    script = Path(script)
    if not script.is_absolute():
        script = run_dir / script
    script = script.resolve()
    if script.suffix.lower() != ".py":
        raise ToolError(f"只允许执行 .py 文件: {script}")
    if run_dir not in script.parents and script != run_dir:
        raise ToolError(f"脚本不在运行目录内: {script}")
    if not script.exists():
        raise ToolError(f"脚本不存在: {script}")

    log_dir = Path(log_dir).resolve() if log_dir else run_dir / "代码" / ".runlogs"
    if log_dir != run_dir and run_dir not in log_dir.parents:
        raise ToolError(f"日志目录必须在运行目录内: {log_dir}")
    log_dir.mkdir(parents=True, exist_ok=True)
    script_hash = sha256_file(script)

    env, scrubbed = _child_env(run_dir)
    guard_script = Path(__file__).resolve().with_name("_guard.py")
    if not guard_script.exists():
        raise ToolError(f"约束执行器缺失: {guard_script}")

    started = time.time()
    report_path = log_dir / f"guard-{script.stem.replace(' ', '_')}-{int(started)}.json"
    command = [
        sys.executable,
        "-B",
        "-X",
        "utf8",
        str(guard_script),
        "--script",
        str(script),
        "--run",
        str(run_dir),
        "--report",
        str(report_path),
    ]
    if allow_network:
        command.append("--allow-network")
    if allow_subprocess:
        command.append("--allow-subprocess")
    if args:
        command.extend(["--", *args])

    cpu_limit = cpu_seconds if cpu_seconds is not None else int(timeout) + 30
    popen_kwargs: dict = {
        "cwd": str(run_dir),
        "env": env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "shell": False,
    }
    if os.name == "posix":
        popen_kwargs["start_new_session"] = True
        popen_kwargs["preexec_fn"] = _limit_setter(
            memory_mb=memory_mb,
            cpu_seconds=cpu_limit,
            file_mb=file_mb,
            nofile=nofile,
        )
    else:
        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    timed_out = False
    proc = subprocess.Popen(command, **popen_kwargs)
    try:
        out_b, err_b = proc.communicate(timeout=timeout)
        exit_code = proc.returncode
    except subprocess.TimeoutExpired:
        timed_out = True
        exit_code = 124
        _kill_tree(proc)
        try:
            out_b, err_b = proc.communicate(timeout=15)
        except subprocess.TimeoutExpired:
            out_b, err_b = b"", b""
    stdout = out_b.decode("utf-8", errors="replace")
    stderr = err_b.decode("utf-8", errors="replace")
    if timed_out:
        stderr += f"\n[超时] 脚本执行超过 {timeout} 秒，已终止整个进程组。"

    guard = _read_json(report_path)
    if timed_out and guard is None:
        guard = {
            "schema_version": "1.0",
            "status": "timeout",
            "violations": [],
            "containment": {
                "mode": "audit",
                "writes": "run_dir",
                "network": allow_network,
                "subprocess": allow_subprocess,
            },
        }
    blocked = bool(guard and guard.get("status") == "blocked")
    duration = round(time.time() - started, 3)
    relative = script.relative_to(run_dir).as_posix()
    log = {
        "schema_version": "1.0",
        "at": now_iso(),
        "script": relative,
        "script_sha256": script_hash,
        "args": args or [],
        "command": command,
        "cwd": str(run_dir),
        "exit_code": exit_code,
        "ok": exit_code == 0 and not timed_out,
        "timed_out": timed_out,
        "blocked": blocked,
        "duration_s": duration,
        "stdout": tail_text(stdout),
        "stderr": tail_text(stderr),
        "containment": {
            "mode": "audit",
            "writes": "run_dir",
            "network": allow_network,
            "subprocess": allow_subprocess,
            "env_scrubbed": scrubbed,
            "limits": {
                "memory_mb": memory_mb,
                "cpu_seconds": cpu_limit if os.name == "posix" else None,
                "file_mb": file_mb if os.name == "posix" else None,
                "nofile": nofile if os.name == "posix" else None,
            },
            "report": report_path.relative_to(run_dir).as_posix(),
        },
        "violations": (guard or {}).get("violations", []),
        "guard_status": (guard or {}).get("status"),
    }
    stem = script.stem.replace(" ", "_")
    log_path = log_dir / f"{stem}-{int(started)}.json"
    atomic_write_json(log_path, log)
    log["log_path"] = log_path.as_posix()
    return log


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="执行运行目录内的 Python 求解脚本")
    parser.add_argument("--script", required=True)
    parser.add_argument("--run", required=True, help="运行目录")
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--log-dir", default=None)
    parser.add_argument("--allow-network", action="store_true", help="允许子进程联网（默认禁止）")
    parser.add_argument("--allow-subprocess", action="store_true", help="允许子进程创建进程（默认禁止）")
    parser.add_argument("--memory-mb", type=int, default=None, help="POSIX 虚拟内存上限，默认不设")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("script_args", nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)

    extra = list(args.script_args)
    if extra and extra[0] == "--":
        extra = extra[1:]
    try:
        result = run_script(
            args.script,
            run_dir=args.run,
            args=extra,
            timeout=args.timeout,
            log_dir=args.log_dir,
            allow_network=args.allow_network,
            allow_subprocess=args.allow_subprocess,
            memory_mb=args.memory_mb,
        )
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2

    if args.json:
        print(json.dumps({k: v for k, v in result.items() if k not in ("stdout", "stderr")}, ensure_ascii=False, indent=2))
    else:
        print(f"[{'OK' if result['ok'] else 'FAIL'}] {result['script']} 退出码={result['exit_code']} 耗时={result['duration_s']}s")
        if result["blocked"]:
            print("已被约束执行器拦截：", file=sys.stderr)
            for item in result["violations"]:
                print(f"  - {item}", file=sys.stderr)
        if result["stdout"]:
            print("--- stdout ---")
            print(result["stdout"])
        if result["stderr"]:
            print("--- stderr ---", file=sys.stderr)
            print(result["stderr"], file=sys.stderr)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
