#!/usr/bin/env python3
"""P14 新版五段接入的集成校验（静态 + 一条 PC 端完整走查）。

静态：五段文件与 .artifacts 源逐字节一致、模板标记齐全、无外部资源引用、
      内嵌配置的幕数/幕类型/段标题正确；复现页 v13 的 5 段预览与新页面一致、
      note 与 definition 对齐、五段顺序正确。
走查：1366×768 逐段打开 case 目录下的正式文件，检查运行时渲染幕数、翻页走查、
      每段一处关键交互、无控制台错误；复现页逐段打开预览 iframe 确认内容渲染。
"""
import html as H
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
P14 = REPO / "public/cases/p14"
ART = REPO / "templates/visual-lessons/.artifacts"

SECTIONS = {
    "global": ["system", "roadmap", "trace"],
    "problem1": ["union_rule", "process", "scatter", "result"],
    "problem2": ["span_rule", "coexist", "order_change", "batch_effect", "boundary"],
    "problem3": ["worker_goal", "marginal_replay", "lpt_replay", "final_routes", "makespan_scatter"],
    "problem4": ["order_review", "evidence_chain", "assumption_map", "fact_check"],
}
failures = []


def require(cond, label):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        failures.append(label)


def static_checks():
    for name, kinds in SECTIONS.items():
        page = (P14 / f"animation/{name}.html").read_text(encoding="utf-8")
        src = (ART / f"p14-{name}.html").read_text(encoding="utf-8")
        require(page == src, f"{name}.html 与 .artifacts 源逐字节一致")
        require('name="smyy-visual-template" content="visual-lessons-v1"' in page,
                f"{name}.html 模板标记")
        require(not re.search(r'(?:src|href)="https?://', page), f"{name}.html 无外部资源引用")
        cfg = json.loads(re.search(
            r'<script id="lesson-data" type="application/json">(.*?)</script>', page, re.S).group(1))
        sec = cfg[name]
        kinds_actual = [s.get("kind") or s.get("id") for s in sec["scenes"]]
        require(kinds_actual == kinds, f"{name}.html 幕类型顺序 {kinds_actual}")
        require(bool(sec.get("title")), f"{name}.html 段标题: {sec.get('title')}")
        require(cfg.get("case_id") == "p14", f"{name}.html case_id=p14")

    replay = (P14 / "replay/p14_case-p14_replay_v13.html").read_text(encoding="utf-8")
    m = re.search(r'<script type="application/json" id="source-data">(.*?)</script>', replay, re.S)
    require(bool(m), "复现页 v13 含 source-data JSON")
    payload = json.loads(m.group(1))
    require(len(payload) == 22, f"复现页产物键数 22 == {len(payload)}")
    for name in SECTIONS:
        doc = (P14 / f"animation/{name}.html").read_text(encoding="utf-8")
        expect = (f'<iframe loading="lazy" sandbox="allow-scripts allow-downloads" '
                  f'title="{name}.html" srcdoc="{H.escape(doc, quote=True)}"></iframe>')
        require(payload[f"animation/{name}.html"] == expect,
                f"复现页 animation/{name}.html 预览与当前页面一致")
        require("visual-lessons-v1" in payload[f"animation/{name}.html"],
                f"复现页 animation/{name}.html 预览为新模板")
    definition = json.loads((P14 / "replay/p14_definition.json").read_text(encoding="utf-8"))
    for step in definition["steps"]:
        for art in step.get("artifacts", []):
            if art.get("kind") == "animation":
                require(f'data-note-text="{art["previewNote"]}"' in replay,
                        f'note 对齐 definition: {art["previewNote"][:16]}…')
    require("回放两种分单方案" in replay and "切换两种分单方案" not in replay,
            "problem3 note 定点修正生效")
    mdef = re.search(r'<script type="application/json" id="replay-definition">(.*?)</script>', replay, re.S)
    require(bool(mdef) and json.loads(mdef.group(1)) == definition,
            "复现页内嵌 replay-definition 与 p14_definition.json 一致")
    order = [mm.group(1) for mm in re.finditer(r'data-file="animation/([a-z0-9]+)\.html"', replay)]
    require(order[:5] == ["global", "problem1", "problem2", "problem3", "problem4"],
            f"复现页五段顺序正确: {order[:5]}")


INTERACTION = {
    "global": ("[data-trace]", 3),
    "problem1": ("#processSlider", 2),
    "problem2": ("[data-judge2]", 5),
    "problem3": ("#marginalSlider", 2),
    "problem4": ("[data-rstep]", 1),
}


def browser_checks():
    from playwright.sync_api import sync_playwright

    base = P14 / "animation"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        errors = []
        page = browser.new_page(viewport={"width": 1366, "height": 768})
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda exc: errors.append(str(exc)))

        for name, kinds in SECTIONS.items():
            page.goto(f"file:///{(base / (name + '.html')).as_posix()}")
            page.wait_for_timeout(900)
            dots = page.locator("#sceneDots button")
            require(dots.count() == len(kinds), f"{name}: 运行时幕数 {dots.count()} == {len(kinds)}")
            order_ok = True
            for i, kind in enumerate(kinds):
                dots.nth(i).click()
                page.wait_for_timeout(250)
                got = page.locator("#stage .page").first.get_attribute("data-scene")
                if got != kind:
                    order_ok = False
                    print(f"  {name}: 幕{i+1} data-scene={got} 期望 {kind}")
            require(order_ok, f"{name}: 幕顺序 data-scene 正确")
            selector, scene_idx = INTERACTION[name]
            dots.nth(scene_idx - 1).click()
            page.wait_for_timeout(300)
            require(page.locator(selector).count() > 0,
                    f"{name}: 第{scene_idx}幕关键交互元素 {selector} 存在")
            # 直达末幕，next 禁用、页码指示正确
            dots.nth(len(kinds) - 1).click()
            page.wait_for_timeout(250)
            require(page.locator("#nextButton").is_disabled(), f"{name}: 末幕 next 禁用")
            require(page.locator("#pageNow").inner_text() == f"{len(kinds):02d}",
                    f"{name}: 页码指示 {len(kinds):02d}")
            page.reload()
            page.wait_for_timeout(500)
        require(not errors, f"五段无控制台错误（{len(errors)} 条）")
        for e in errors[:5]:
            print("  console:", e[:160])

        page.goto(f"file:///{(P14 / 'replay/p14_case-p14_replay_v13.html').as_posix()}")
        page.wait_for_timeout(800)
        steps = page.locator("nav a")
        require(steps.count() == 5, f"复现页 5 步导航 == {steps.count()}")
        rendered_ok = 0
        order_names = list(SECTIONS)
        for i in range(5):
            steps.nth(i).click()
            page.wait_for_timeout(300)
            card = page.locator(f"main section:nth-of-type({i+1}) [data-kind='animation']").first
            card.scroll_into_view_if_needed()
            card.click()
            page.wait_for_timeout(1200)
            ok = False
            for f in page.frames:
                if f != page.main_frame and f.url == "about:srcdoc":
                    try:
                        first_scene = f.locator("#stage .page").first.get_attribute("data-scene")
                        ok = first_scene == SECTIONS[order_names[i]][0]
                    except Exception:
                        ok = False
                    break
            rendered_ok += 1 if ok else 0
            print(f"  复现页 step{i+1} 动画预览渲染: {'OK' if ok else 'FAIL'}")
            if not ok:
                failures.append(f"复现页 step{i+1} 预览未渲染")
            page.locator("aside .close").click()
            page.wait_for_timeout(150)
        require(rendered_ok == 5, f"复现页 5 段预览全部渲染 == {rendered_ok}")
        browser.close()


def main() -> int:
    static_checks()
    browser_checks()
    print(f"\n结果：{'全部通过' if not failures else f'{len(failures)} 项失败'}")
    for f in failures:
        print("  FAIL:", f)
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
