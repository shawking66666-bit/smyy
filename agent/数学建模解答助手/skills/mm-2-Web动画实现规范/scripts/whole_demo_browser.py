"""Run declared whole-problem interactions with an installed Playwright browser."""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import os
import shutil
import sys

from whole_demo import DESKTOP_VIEWPORTS, HTML_NAME, digest, verify_output, write_json


def find_browser(executable=None):
    """Resolve an available Chromium/Chrome/Edge executable across Windows/macOS/Linux."""
    candidates = [
        executable,
        os.environ.get("S2_BROWSER_EXECUTABLE"),
        os.environ.get("CHROME_PATH"),
    ]
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA", "")
        pf = os.environ.get("PROGRAMFILES", r"C:\Program Files")
        pf86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
        candidates += [
            rf"{pf}\Google\Chrome\Application\chrome.exe",
            rf"{pf86}\Google\Chrome\Application\chrome.exe",
            rf"{local}\Google\Chrome\Application\chrome.exe",
            rf"{pf86}\Microsoft\Edge\Application\msedge.exe",
            rf"{pf}\Microsoft\Edge\Application\msedge.exe",
        ]
    elif sys.platform == "darwin":
        candidates += [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
    else:
        for cmd in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(cmd)
            if found:
                candidates.append(found)
    for item in candidates:
        if item and Path(item).is_file():
            return str(item)
    return None


def inspect(page, case):
    figure = page.locator(case["figure"])
    image = figure.screenshot(animations="allow")
    readout = page.locator(case["readout"]).inner_text() if case.get("readout") else None
    return {"figure_sha256": sha256(image).hexdigest(), "readout": readout}


def apply_control(page, control):
    target = page.locator(control["selector"])
    action = control.get("action", "click")
    if action == "click":
        target.click(position=control.get("position"))
    elif action == "fill":
        target.fill(str(control["value"]))
    elif action == "range":
        target.evaluate("(el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); }", control["value"])
    elif action == "select":
        target.select_option(str(control["value"]))
    elif action == "press":
        target.press(control["value"])
    elif action == "drag":
        target.scroll_into_view_if_needed()
        box = target.bounding_box()
        start, end = control["from"], control["to"]
        page.mouse.move(box["x"] + box["width"] * start[0], box["y"] + box["height"] * start[1])
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * end[0], box["y"] + box["height"] * end[1], steps=12)
        page.mouse.up()
    else:
        raise ValueError(f"未知操作：{action}")


def check_assertions(page, assertions):
    results = []
    for assertion in assertions:
        target = page.locator(assertion["selector"])
        actual = target.get_attribute(assertion["attribute"]) if assertion.get("attribute") else target.inner_text()
        expected = assertion["equals"]
        if isinstance(expected, (int, float)):
            try:
                value = float(actual)
                passed = math.isfinite(value) and abs(value - expected) <= assertion.get("tolerance", 0)
            except (TypeError, ValueError):
                passed = False
        else:
            passed = actual is not None and actual.strip() == expected
        actual_unit = None
        if assertion.get("unit_selector"):
            actual_unit = page.locator(assertion["unit_selector"]).inner_text().strip()
            passed = passed and actual_unit == assertion["expected_unit"]
        results.append({**assertion, "actual": actual, "actual_unit": actual_unit, "status": "PASS" if passed else "FAIL"})
    return results


def prepare_case(page, url, case):
    page.goto(url, wait_until="load")
    page.wait_for_timeout(250)
    for control in case.get("setup", []):
        apply_control(page, control)
    page.wait_for_timeout(case.get("setup_settle_ms", 150))


def save_shot(page, path, out, report):
    page.screenshot(path=str(path), full_page=True, animations="allow")
    report["screenshots"].append({"path": str(path.relative_to(out.parent).as_posix()), "sha256": digest(path)})


def check_mode(browser, animation, out, quality, report, motion_mode, requests):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion=motion_mode)
    try:
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda error: report["errors"].append(str(error)))
        page.on("request", lambda req: requests.append(req.url) if req.url.startswith(("http:", "https:")) else None)
        url = (animation / HTML_NAME).resolve().as_uri()
        shots = out.parent / "screenshots"
        shots.mkdir(parents=True, exist_ok=True)
        page.goto(url, wait_until="load")
        page.wait_for_timeout(250)
        for viewport in DESKTOP_VIEWPORTS:
            page.set_viewport_size(viewport)
            page.wait_for_timeout(200)
            dimensions = page.evaluate("({overflow:document.documentElement.scrollWidth-innerWidth, bodyHeight:document.body.scrollHeight, surfaces:[...document.querySelectorAll('canvas,svg')].map(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}))})")
            ok = dimensions["overflow"] <= 1 and any(s["w"] > 0 and s["h"] > 0 for s in dimensions["surfaces"])
            report["layouts"].append({**viewport, "motion_mode": motion_mode, "status": "PASS" if ok else "FAIL", **dimensions})
            save_shot(page, shots / f"whole-{viewport['width']}-{viewport['height']}-{motion_mode}.png", out, report)
        page.set_viewport_size({"width": 1440, "height": 900})
        if motion_mode == "no-preference":
            has_webgl = page.evaluate("Boolean(document.body.dataset.renderer === 'webgl' && document.querySelector('#scene canvas'))")
            if has_webgl:
                apply_control(page, {"selector": "#scene canvas", "action": "drag", "from": [0.5, 0.55], "to": [0.72, 0.20]})
                page.wait_for_timeout(350)
                save_shot(page, shots / "whole-orbit-lowpitch.png", out, report)
        for case in quality["checks"]:
            prepare_case(page, url, case)
            before = inspect(page, case)
            apply_control(page, case["control"])
            page.wait_for_timeout(case.get("settle_ms", 250))
            after = inspect(page, case)
            assertions = check_assertions(page, case.get("assertions", []))
            figure_changed = before["figure_sha256"] != after["figure_sha256"]
            readout_changed = before["readout"] != after["readout"]
            expected = case.get("expect") or {"figure_change": True}
            passed = ((not expected.get("figure_change", False) or figure_changed)
                      and (not expected.get("readout_change", False) or readout_changed)
                      and all(item["status"] == "PASS" for item in assertions))
            report["mechanisms"].append({"id": case["id"], "motion_mode": motion_mode,
                "status": "PASS" if passed else "FAIL", "expected_feedback": case["expected_feedback"],
                "before": before, "after": after, "figure_changed": figure_changed,
                "readout_changed": readout_changed, "assertions": assertions})
        for index, case in enumerate(quality.get("motion_checks", [])):
            prepare_case(page, url, case)
            save_shot(page, shots / f"motion-{index}-{motion_mode}-before.png", out, report)
            apply_control(page, case["control"])
            for sample, delay in enumerate((0, 120, 360)):
                page.wait_for_timeout(delay)
                save_shot(page, shots / f"motion-{index}-{motion_mode}-{sample}.png", out, report)
            report["motion"].append({"id": case["id"], "motion_mode": motion_mode, "status": "CAPTURED",
                "detail": "操作后采样间等待0/120/360ms，含截图开销；平滑程度仍须独立复核"})
    finally:
        context.close()


def run(animation, out, executable=None):
    manifest, quality = verify_output(animation)
    report = {"protocol": quality["protocol"], "html_sha256": manifest["html_files"][HTML_NAME],
              "profile": "desktop-v1",
              "quality_sha256": digest(animation / "quality_report.json"), "status": "NOT_TESTED",
              "mechanisms": [], "layouts": [], "screenshots": [], "motion": [], "errors": [],
              "scope": "Browser execution and visible changes only; independent semantic and visual review still required."}
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        report["reason"] = "当前解释器未安装 Playwright；由平台镜像提供浏览器依赖后重跑，不可声称通过"
        write_json(out, report)
        return report
    manager = sync_playwright()
    try:
        playwright = manager.start()
    except Exception as error:
        report["reason"] = f"Playwright 驱动不可用：{error}"
        write_json(out, report)
        return report
    try:
        resolved_browser = find_browser(executable)
        try:
            options = {"headless": True, "args": ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"]}
            if resolved_browser:
                options["executable_path"] = resolved_browser
            try:
                browser = playwright.chromium.launch(**options)
            except Exception:
                options["args"] = ["--enable-unsafe-swiftshader"]
                browser = playwright.chromium.launch(**options)
        except Exception as error:
            report["reason"] = f"浏览器不可用：{error}"
            write_json(out, report)
            return report
        try:
            requests = []
            for motion_mode in ("no-preference", "reduce"):
                check_mode(browser, animation, out, quality, report, motion_mode, requests)
            report["external_requests"] = requests
            failed = report["errors"] or requests or any(i["status"] == "FAIL" for i in report["layouts"] + report["mechanisms"])
            report["status"] = "FAIL" if failed else "PASS"
            report["environment"] = {"browser": browser.version, "motion_modes": ["no-preference", "reduce"], "gpu_performance_verified": False}
        except Exception as error:
            report["status"] = "FAIL"
            report["errors"].append(str(error))
        finally:
            browser.close()
    finally:
        playwright.stop()
    write_json(out, report)
    return report


def main():
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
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
