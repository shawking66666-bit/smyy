from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from agent.runtime.errors import ToolError
from agent.runtime.orchestrator import Orchestrator
from agent.runtime.validators import paper_pdf_present
from agent.tools import check_artifacts, env_check, md_to_docx, run_python

ROOT = Path(__file__).resolve().parents[1]


def _write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


class DoctorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_report_and_capabilities(self) -> None:
        report = env_check.run_checks(self.run)
        self.assertIn(report["status"], ("ready", "degraded"))
        ids = {check["id"] for check in report["checks"]}
        self.assertIn("capability.pdf", ids)
        self.assertIn("capability.docx", ids)
        self.assertIn("write.run", ids)
        path = env_check.write_report(report, self.run)
        self.assertTrue(path.is_file())
        saved = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(saved["status"], report["status"])
        self.assertIn("api_key_present", saved["model"])

    def test_required_packages_present(self) -> None:
        report = env_check.run_checks(self.run)
        required = [c for c in report["checks"] if c["required"]]
        self.assertTrue(required)
        self.assertTrue(all(c["status"] == "pass" for c in required), required)


class PdfCapabilityTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)
        (self.run / "论文").mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_missing_capability_warns_instead_of_failing(self) -> None:
        capability = {"available": False, "missing": ["浏览器（Edge/Chrome）"], "browser": None, "pymupdf": False}
        with mock.patch.object(env_check, "pdf_capability", return_value=capability):
            result = paper_pdf_present(self.run, ROOT)
        self.assertEqual(result["status"], "warn", result)
        self.assertIn("not_tested", result["detail"])

    def test_present_capability_still_requires_pdf(self) -> None:
        capability = {"available": True, "missing": [], "browser": "edge", "pymupdf": True}
        with mock.patch.object(env_check, "pdf_capability", return_value=capability):
            result = paper_pdf_present(self.run, ROOT)
        self.assertEqual(result["status"], "fail", result)

    def test_optional_pdf_output_is_warn(self) -> None:
        checks = check_artifacts.check_step_outputs(self.run, ROOT, "paper")
        pdf = [c for c in checks if c["id"].endswith("paper.pdf")]
        self.assertTrue(pdf, checks)
        self.assertEqual(pdf[0]["status"], "warn", pdf[0])


class DocxCapabilityTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)
        _write(self.run / "论文" / "paper.md", "# 标题\n\n正文。\n")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_strict_convert_does_not_fall_back(self) -> None:
        with mock.patch.dict(sys.modules, {"docx": None}):
            output = self.run / "论文" / "paper.docx"
            with self.assertRaises(ToolError):
                md_to_docx.convert(self.run / "论文" / "paper.md", output, fallback=False)
            self.assertFalse(output.exists())
            self.assertFalse(output.with_suffix(".html").exists())

    def test_direct_tool_fallback_remains_html(self) -> None:
        with mock.patch.dict(sys.modules, {"docx": None}):
            output = self.run / "论文" / "paper.docx"
            result = md_to_docx.convert(self.run / "论文" / "paper.md", output)
        self.assertEqual(result["format"], "html")
        self.assertTrue(Path(result["output"]).is_file())

    def test_export_paper_reports_missing_docx(self) -> None:
        capability = {"available": False, "python_docx": False, "missing": ["python-docx"]}
        orch = Orchestrator(self.run)
        with mock.patch.object(env_check, "docx_capability", return_value=capability):
            with self.assertRaises(ToolError) as ctx:
                orch.export_paper("docx")
        self.assertIn("python-docx", str(ctx.exception))
        self.assertFalse((self.run / "论文" / "paper.docx").exists())


class GuardTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name) / "run"
        (self.run / "code").mkdir(parents=True)
        (self.run / "data").mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def script(self, name: str, body: str) -> Path:
        return _write(self.run / "code" / name, body)

    def execute(self, name: str, body: str, **kwargs) -> dict:
        path = self.script(name, body)
        return run_python.run_script(path, run_dir=self.run, timeout=kwargs.pop("timeout", 30), **kwargs)

    def test_inside_write_allowed(self) -> None:
        result = self.execute(
            "normal.py",
            "from pathlib import Path\nPath('data/ok.txt').write_text('ok', encoding='utf-8')\nprint('done')\n",
        )
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["guard_status"], "pass")
        self.assertTrue((self.run / "data" / "ok.txt").is_file())

    def test_write_outside_blocked(self) -> None:
        outside = Path(self.tmp.name) / "outside.txt"
        result = self.execute(
            "outside.py",
            f"from pathlib import Path\nPath({str(outside)!r}).write_text('bad', encoding='utf-8')\n",
        )
        self.assertEqual(result["exit_code"], 97, result)
        self.assertTrue(result["blocked"])
        self.assertFalse(outside.exists())
        self.assertTrue(any("运行目录之外" in item for item in result["violations"]), result)

    def test_network_blocked(self) -> None:
        result = self.execute(
            "net.py",
            "import socket\nsocket.create_connection(('127.0.0.1', 9), timeout=1)\n",
        )
        self.assertEqual(result["exit_code"], 97, result)
        self.assertTrue(result["blocked"])
        self.assertTrue(any("网络访问" in item for item in result["violations"]), result)

    def test_subprocess_blocked(self) -> None:
        result = self.execute(
            "proc.py",
            "import sys, subprocess\nsubprocess.run([sys.executable, '-c', 'print(1)'], check=True)\n",
        )
        self.assertEqual(result["exit_code"], 97, result)
        self.assertTrue(result["blocked"])

    def test_subprocess_opt_in(self) -> None:
        result = self.execute(
            "proc_ok.py",
            "import sys, subprocess\nsubprocess.run([sys.executable, '-c', 'print(1)'], check=True)\n",
            allow_subprocess=True,
        )
        self.assertTrue(result["ok"], result)

    def test_timeout_kills_process(self) -> None:
        result = self.execute(
            "slow.py",
            "import time\nprint('start', flush=True)\ntime.sleep(30)\n",
            timeout=1,
        )
        self.assertTrue(result["timed_out"])
        self.assertEqual(result["exit_code"], 124)
        self.assertLess(result["duration_s"], 15)

    def test_env_secrets_scrubbed_and_home_moved(self) -> None:
        with mock.patch.dict(os.environ, {"MM_AGENT_API_KEY": "secret-value"}):
            result = self.execute(
                "env.py",
                "import os\nprint('key' if os.environ.get('MM_AGENT_API_KEY') else 'no-key')\n"
                "print(os.environ.get('HOME', ''))\n",
            )
        self.assertTrue(result["ok"], result)
        stdout = result["stdout"]
        self.assertIn("no-key", stdout)
        self.assertNotIn("secret-value", stdout)
        self.assertIn("sandbox", stdout.replace("\\", "/"))


if __name__ == "__main__":
    unittest.main()
