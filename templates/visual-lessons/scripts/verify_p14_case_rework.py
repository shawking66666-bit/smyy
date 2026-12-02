# -*- coding: utf-8 -*-
"""P14 登记页返修后的本地浏览器验收（只读打开 public/cases/p14，截图写入 .artifacts）。"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path("E:/company_project/gitlab-migration/smyy/public/cases/p14/animation")
OUT = Path("E:/company_project/gitlab-migration/smyy/templates/visual-lessons/.artifacts")
SCENE_OF_CHIPS = {"global": 2, "problem1": 1, "problem2": 1, "problem3": 1, "problem4": 0}
SCENES = {"global": 4, "problem1": 3, "problem2": 3, "problem3": 3, "problem4": 3}
fails = []


def require(cond, label):
    print(("  PASS " if cond else "  FAIL ") + label)
    if not cond:
        fails.append(label)


def interactions(page, name, label):
    page.evaluate(f"Deck.goTo({SCENE_OF_CHIPS[name]})")
    page.wait_for_timeout(250)
    if name == "global":
        page.locator('[data-trace="shelf"]').click()
        page.wait_for_timeout(150)
        require("摆放" in page.locator("#traceH").inner_text(), f"{label}: 切摆放→标题同步")
        require("199" in page.locator("#traceBody").inner_text() and "107" in page.locator("#traceBody").inner_text(), f"{label}: 摆放 199/其余107种 同步")
        page.locator('[data-trace="worker"]').click()
        page.wait_for_timeout(150)
        require("工人 1" in page.locator("#traceH").inner_text(), f"{label}: 切指派→工人1 标题同步")
        require("828" in page.locator("#traceBody").inner_text(), f"{label}: 指派完工 828 同步")
        require(page.locator(".chipbtn.on").get_attribute("data-trace") == "worker", f"{label}: 选中态随切换移动")
    elif name == "problem1":
        page.locator('[data-batch="2"]').click()
        page.wait_for_timeout(150)
        require("27" in page.locator("#b-n").inner_text(), f"{label}: 批2→27 单")
        require(page.locator("#b-sum").inner_text() == "608" and page.locator("#b-union").inner_text() == "200", f"{label}: 批2 求和608/并集200")
        require("重叠 408" in page.locator("#b-note").inner_text(), f"{label}: 证据行同步")
        page.locator('[data-batch="4"]').click()
        page.wait_for_timeout(150)
        require(page.locator("#b-save").inner_text() == "72", f"{label}: 批4 节省 272-200=72")
    elif name == "problem2":
        page.locator('[data-order="D0175"]').click()
        page.wait_for_timeout(150)
        require(page.locator("#o-k").inner_text() == "85" and page.locator("#o-span").inner_text() == "178", f"{label}: D0175→85种/178 同步")
        require("跨度 178" in page.locator("#tSpan").text_content(), f"{label}: 图上跨度标签同步")
        page.locator('[data-order="D0169"]').click()
        page.wait_for_timeout(150)
        require(page.locator("#o-span").inner_text() == "0", f"{label}: D0169 单货品跨度 0")
    elif name == "problem3":
        page.locator('[data-plan="lpt"]').click()
        page.wait_for_timeout(150)
        require(page.locator("#w-max").inner_text() == "870", f"{label}: LPT→870")
        page.locator('[data-plan="degen"]').click()
        page.wait_for_timeout(150)
        require(page.locator("#w-max").inner_text() == "3794" and page.locator("#w-total").inner_text() == "3794", f"{label}: 退化→3794 同步")
    elif name == "problem4":
        page.locator('[data-case="D0148"]').click()
        page.wait_for_timeout(150)
        require("第 1 批" in page.locator("#crossBody").inner_text(), f"{label}: D0148→第1批")
        page.locator('[data-case="D0243"]').click()
        page.wait_for_timeout(150)
        require("0（单货品货架 22）" in page.locator("#crossBody").inner_text(), f"{label}: D0243→跨度0/货架22")


def check_page(page, name):
    label = name
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto((BASE / f"{name}.html").as_uri())
    page.wait_for_timeout(500)
    n = page.locator("#dots .dot").count()
    require(n == SCENES[name], f"{label}: 幕数 {n}=={SCENES[name]}")
    require("分拣系统优化" in page.locator(".kicker").first.inner_text(), f"{label}: kicker=分拣系统优化前缀")
    require("华数杯" not in page.content() and "华中杯" not in page.content() and "十四届" not in page.content(), f"{label}: 无届别/比赛前缀残留")
    if page.locator(".chipbtn").count():
        st = page.locator(".chipbtn").first.evaluate("el => getComputedStyle(el).borderRadius")
        require(st == "999px", f"{label}: chipbtn 圆角样式生效")
        onst = page.locator(".chipbtn.on").first.evaluate("el => getComputedStyle(el).backgroundColor")
        require("rgb(18, 165, 148)" in onst, f"{label}: chipbtn 选中态底色 teal ({onst})")
    interactions(page, name, label)
    page.evaluate("Deck.goTo(0)")
    page.wait_for_timeout(200)
    page.locator("#btnNext").click()
    page.wait_for_timeout(150)
    require(int(page.locator("#pgNow").inner_text()) == 2, f"{label}: 下一幕→2")
    page.keyboard.press("End")
    page.wait_for_timeout(150)
    require(page.locator("#btnNext").is_disabled(), f"{label}: End→末幕禁用")
    ow = page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")
    require(ow, f"{label}: 1366 无横向溢出")
    require(not errors, f"{label}: 无 console 错误" + (f" ({errors[:2]})" if errors else ""))
    page.screenshot(path=str(OUT / f"p14case-{name}-1366.png"), full_page=True)
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(300)
    ow2 = page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")
    require(ow2, f"{label}: 390 无横向溢出")
    page.screenshot(path=str(OUT / f"p14case-{name}-390.png"), full_page=True)
    page.set_viewport_size({"width": 1366, "height": 768})


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True)
        ctx = b.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
        page = ctx.new_page()
        for name in ("global", "problem1", "problem2", "problem3", "problem4"):
            check_page(page, name)
        b.close()
    print()
    print(f"=== 结果: {'全部 PASS' if not fails else str(len(fails)) + ' 项 FAIL'} ===")
    for f in fails:
        print("  FAIL:", f)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
