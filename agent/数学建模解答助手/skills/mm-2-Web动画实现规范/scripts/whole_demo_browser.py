"""Run declared whole-problem interactions with an installed Playwright browser."""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path
import os
import sys

from whole_demo import HTML_NAME, digest, read_json, verify_output, write_json


def inspect(page, case):
    figure = page.locator(case["figure"])
    image = figure.screenshot(animations="disabled")
    readout = page.locator(case["readout"]).inner_text() if case.get("readout") else None
    return {"figure_sha256": sha256(image).hexdigest(), "readout": readout}


def apply_control(page, control):
    target = page.locator(control["selector"])
    action = control.get("action", "click")
    if action == "click":
        target.click()
    elif action == "fill":
        target.fill(str(control["value"]))
    elif action == "range":
        target.evaluate("(el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); }", control["value"])
    elif action == "select":
        target.select_option(str(control["value"]))
    else:
        raise ValueError(f"未知操作：{action}")


def run(animation, out, executable=None):
    manifest, quality = verify_output(animation)
    report = {"protocol": quality["protocol"], "html_sha256": manifest["html_files"][HTML_NAME],
              "quality_sha256": digest(animation / "quality_report.json"), "status": "NOT_TESTED",
              "mechanisms": [], "layouts": [], "screenshots": [], "errors": [],
              "scope": "Browser execution and visible changes only; independent semantic and visual review still required."}
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        report["reason"] = "当前解释器未安装 Playwright；由平台镜像提供浏览器依赖后重跑，不可声称通过"
        write_json(out, report)
        return report
    with sync_playwright() as playwright:
        try:
            options = {"headless": True, "args": ["--enable-unsafe-swiftshader"]}
            if executable:
                options["executable_path"] = executable
            browser = playwright.chromium.launch(**options)
        except Exception as error:
            report["reason"] = f"浏览器不可用：{error}"
            write_json(out, report)
            return report
        try:
            context = browser.new_context(viewport={"width": 1440, "height": 1100}, reduced_motion="reduce")
            page = context.new_page()
            page.on("pageerror", lambda error: report["errors"].append(str(error)))
            requests = []
            page.on("request", lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None)
            url = (animation / HTML_NAME).resolve().as_uri()
            shots = out.parent / "screenshots"
            shots.mkdir(parents=True, exist_ok=True)
            for width in quality.get("viewports", [1440, 390]):
                page.set_viewport_size({"width": width, "height": 1100 if width > 500 else 844})
                page.goto(url, wait_until="load")
                page.wait_for_timeout(500)
                dimensions = page.evaluate("({overflow:document.documentElement.scrollWidth-innerWidth, bodyHeight:document.body.scrollHeight, surfaces:[...document.querySelectorAll('canvas,svg')].map(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}))})")
                ok = dimensions["overflow"] <= 1 and any(s["w"] > 0 and s["h"] > 0 for s in dimensions["surfaces"])
                report["layouts"].append({"width": width, "status": "PASS" if ok else "FAIL", **dimensions})
                shot = shots / f"whole-{width}.png"
                page.screenshot(path=str(shot), full_page=True, animations="disabled")
                report["screenshots"].append({"path": str(shot.relative_to(out.parent).as_posix()), "sha256": digest(shot)})
            page.set_viewport_size({"width": 1440, "height": 1100})
            for case in quality["checks"]:
                page.goto(url, wait_until="load")
                page.wait_for_timeout(500)
                if case.get("setup"):
                    for control in case["setup"]:
                        apply_control(page, control)
                    page.wait_for_timeout(300)
                before = inspect(page, case)
                apply_control(page, case["control"])
                page.wait_for_timeout(case.get("settle_ms", 500))
                after = inspect(page, case)
                figure_changed = before["figure_sha256"] != after["figure_sha256"]
                readout_changed = before["readout"] != after["readout"]
                expected = case.get("expect", {"figure_change": True})
                passed = (not expected.get("figure_change", False) or figure_changed) and (not expected.get("readout_change", False) or readout_changed)
                report["mechanisms"].append({"id": case["id"], "status": "PASS" if passed else "FAIL", "expected_feedback": case["expected_feedback"], "before": before, "after": after,
                                              "figure_changed": figure_changed, "readout_changed": readout_changed})
            report["external_requests"] = requests
            failed = report["errors"] or requests or any(i["status"] == "FAIL" for i in report["layouts"] + report["mechanisms"])
            report["status"] = "FAIL" if failed else "PASS"
            report["environment"] = {"browser": browser.version, "reduced_motion": True, "gpu_performance_verified": False}
        except Exception as error:
            report["status"] = "FAIL"
            report["errors"].append(str(error))
        finally:
            browser.close()
    write_json(out, report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--animation", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--executable", default=os.environ.get("S2_BROWSER_EXECUTABLE"))
    args = parser.parse_args()
    report = run(args.animation, args.out, args.executable)
    print(json.dumps(report, ensure_ascii=False))
    return {"PASS": 0, "FAIL": 1, "NOT_TESTED": 2}[report["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
