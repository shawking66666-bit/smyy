"""Exercise both P14 lessons in Chrome and save viewport evidence."""

from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path
import re
import sys
import time

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".artifacts"
VIEWS = [(1366, 768), (1920, 1080), (390, 844)]


def load_builder():
    path = ROOT / "scripts" / "build.py"
    spec = importlib.util.spec_from_file_location("visual_lessons_build", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def build_four_scene_artifact() -> Path:
    """生成 4 幕全局页（追加一幕 trace 收束），验证幕数可扩展，不影响正式 fixtures。"""
    builder = load_builder()
    config = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))
    config["global"]["scenes"].append(
        {"id": "trace-wrap", "kind": "trace", "title": "收束与边界", "question": "这条追踪链说明了什么边界？", "sources": ["assignments"]}
    )
    target = OUT / "p14-global4.html"
    target.write_text(builder.render(config, "global"), encoding="utf-8")
    return target


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def check_overflow(page, label: str) -> None:
    sizes = page.locator("html").evaluate("el => ({viewport: innerWidth, document: el.scrollWidth, stage: document.querySelector('#stage').scrollWidth, stageClient: document.querySelector('#stage').clientWidth})")
    require(sizes["document"] <= sizes["viewport"] + 1, f"{label}: document overflow {sizes}")
    require(sizes["stage"] <= sizes["stageClient"] + 1, f"{label}: stage overflow {sizes}")


IN_STAGE_VIEW = """el => {
  const s = document.getElementById('stage').getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.left >= s.left - 1 && r.right <= s.right + 1;
}"""


def assert_in_view(lesson, selector: str, label: str) -> None:
    deadline = time.time() + 3
    while True:
        try:
            if lesson.locator(selector).evaluate(IN_STAGE_VIEW):
                return
        except Exception:
            pass
        if time.time() >= deadline:
            require(False, f"{label}: {selector} 不在舞台可视区内")
        time.sleep(0.15)


def scatter_point_geometry() -> dict[int, tuple[float, float]]:
    """复算散点像素坐标（与 lesson.js 的投影一致），用于挑选可点击的孤立点。"""
    scatter_data = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem1"]["scatter"]
    W, Hh, padL, padR, padT, padB = 680, 320, 46, 18, 16, 36
    plotW, plotH = W - padL - padR, Hh - padT - padB
    x_max = max(p["orders"] for p in scatter_data) + 1
    y_min = min(p["union_kinds"] for p in scatter_data) - 8
    y_max = 206
    return {
        p["group"]: (
            padL + (p["orders"] - 1) / (x_max - 1) * plotW,
            padT + (1 - (p["union_kinds"] - y_min) / (y_max - y_min)) * plotH,
        )
        for p in scatter_data
    }


def isolated_batches() -> list[int]:
    """按最近邻像素距离从大到小排序的批号，首位最适合点击。"""
    coords = scatter_point_geometry()
    def nearest(group):
        gx, gy = coords[group]
        others = [coords[g] for g in coords if g != group]
        return min(((gx - ox) ** 2 + (gy - oy) ** 2) ** 0.5 for ox, oy in others)
    ranked = sorted(coords, key=nearest, reverse=True)
    require(nearest(ranked[0]) > 10, f"isolated point spacing {nearest(ranked[0]):.0f}px")
    return ranked


def check_lesson(page, outer, section: str, label: str) -> None:
    expected = {"global": 3, "problem1": 4, "problem2": 5, "problem3": 5, "problem4": 4}[section]
    require(page.locator("meta[name='smyy-visual-template']").get_attribute("content") == "visual-lessons-v1", f"{label}: marker")
    require(page.locator("#sceneDots button").count() == expected, f"{label}: scene count")
    require(page.locator("#prevButton").is_disabled(), f"{label}: first prev")
    check_overflow(page, label)
    page.locator("#sourceButton").click()
    require(page.locator("#sourcePanel").is_visible(), f"{label}: source panel")
    require(page.locator("#sourceList .source-entry").count() >= 2, f"{label}: source refs")
    page.locator("#sourceClose").click()
    require(page.locator("#sourcePanel").is_hidden(), f"{label}: source close")
    page.locator("#motionButton").click()
    require(page.locator("#motionButton").get_attribute("aria-pressed") == "true", f"{label}: motion")
    page.locator("#replayButton").click()

    if section == "global":
        page.locator("[data-object='items']").click()
        require(page.locator("[data-object='items']").get_attribute("aria-pressed") == "true", f"{label}: object state")
        require("货品" in page.locator("#objectDetail").inner_text(), f"{label}: object detail")
        page.locator("#nextButton").click()
        page.locator("[data-question='assign']").click()
        require(page.locator("[data-question='assign']").get_attribute("aria-pressed") == "true", f"{label}: question state")
        require("工人" in page.locator("#questionDetail").inner_text(), f"{label}: question detail")
        outer.wait_for_timeout(650)
        outer.screenshot(path=str(OUT / f"{label}-roadmap.png"), full_page=True)
        page.locator("#nextButton").click()
        check_trace_scene(page, outer, label)
        require(page.locator("#nextButton").is_disabled(), f"{label}: last next")
        page.locator("#sourceButton").click()
        require("assignment_summary.csv" in page.locator("#sourceList").inner_text(), f"{label}: trace sources")
        page.locator("#sourceClose").click()
    elif section == "problem1":
        check_union_rule_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_process_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_scatter_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_result_scene(page, outer, label)
        require(page.locator("#nextButton").is_disabled(), f"{label}: last next")
    elif section == "problem2":
        check_span_rule_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_coexist_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_order_change_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_batch_effect_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_boundary2_scene(page, outer, label)
        require(page.locator("#nextButton").is_disabled(), f"{label}: last next")
    elif section == "problem3":
        check_worker_goal_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_marginal_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_lpt_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_final_routes_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_makespan_scatter_scene(page, outer, label)
        require(page.locator("#nextButton").is_disabled(), f"{label}: last next")
    elif section == "problem4":
        check_order_review_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_evidence_chain_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_assumption_scene(page, outer, label)
        page.locator("#nextButton").click()
        check_fact_check_scene(page, outer, label)
        require(page.locator("#nextButton").is_disabled(), f"{label}: last next")
    check_overflow(page, label + ":last")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-last.png"), full_page=True)
    page.locator("body").evaluate("el => el.dispatchEvent(new KeyboardEvent('keydown', {key:'Home', bubbles:true}))")
    require(page.locator("#pageNow").inner_text() == "01", f"{label}: Home")
    page.locator("body").evaluate("el => el.dispatchEvent(new KeyboardEvent('keydown', {key:'End', bubbles:true}))")
    require(page.locator("#pageNow").inner_text() == f"0{expected}", f"{label}: End")
    page.locator("#sceneDots button").first.click()
    require(page.locator("#pageNow").inner_text() == "01", f"{label}: dot navigation")


def check_union_rule_scene(page, outer, label: str) -> None:
    """P1-1 并集规则：开关切换时高亮、等式与解释同步。"""
    require("D0190" in page.locator("#unionStage").inner_text() and "D0145" in page.locator("#unionStage").inner_text(), f"{label}: union orders")
    require("118 ＋ 78 − 3 ＝ 193" in page.locator("#unionEquation").inner_text(), f"{label}: union equation")
    require("数了两次" in page.locator("#unionExplain").inner_text(), f"{label}: union explain before")
    require(page.locator(".kind-chip.dup").count() == 0, f"{label}: no dup chips before")
    page.locator("[data-dup]").click()
    require(page.locator("[data-dup]").get_attribute("aria-pressed") == "true", f"{label}: dup state")
    require(page.locator(".kind-chip.dup").count() == 6, f"{label}: dup chips highlighted")
    require("P0452" in page.locator("#unionStage").inner_text() and "P0856" in page.locator("#unionStage").inner_text(), f"{label}: shared items shown")
    require("并集为 193 种" in page.locator("#unionExplain").inner_text(), f"{label}: union explain after")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-union.png"), full_page=True)
    page.locator("[data-dup]").click()
    require(page.locator(".kind-chip.dup").count() == 0, f"{label}: dup chips cleared")


def check_process_scene(page, outer, label: str) -> None:
    """P1-2 形成过程：滑杆回放时图、读数、解释同步变化；已回放实色、未回放淡化。"""
    require(page.locator(".process-chart #unionSolid.line.union").count() == 1, f"{label}: union curve")
    require(page.locator(".process-chart #sumSolid.line.sum").count() == 1, f"{label}: sum curve")
    require(page.locator(".process-chart .line.ghost.sum").count() == 1, f"{label}: ghost sum curve")
    require(page.locator(".process-chart .line.ghost.union").count() == 1, f"{label}: ghost union curve")
    require(page.locator(".process-chart .cap-line").count() == 1, f"{label}: capacity line")
    require(page.locator(".process-chart .cap-label").count() == 1, f"{label}: capacity label")
    require(page.locator("#processSlider").get_attribute("max") == "27", f"{label}: slider max")
    # 初始从第 1 单开始（教学顺序），未回放曲线淡化
    require(page.locator("#stepOut").inner_text() == "1", f"{label}: initial replay at first order")
    require("D0190" in page.locator("#readOrder").inner_text(), f"{label}: first order id")
    require(page.locator(".process-chart .cap-label").count() == 1, f"{label}: capacity label")
    require("linear-gradient" in (page.locator("#processSlider").get_attribute("style") or ""), f"{label}: slider progress fill")
    require("当前订单" in page.locator("#processReadout").inner_text(), f"{label}: readout present")
    # 「跳到终点」直达第 27 单看结论，滑杆值同步
    page.locator("[data-jump='end']").click()
    require(page.locator("#stepOut").inner_text() == "27", f"{label}: jump to endpoint")
    require(page.locator("#processSlider").get_attribute("value") == "27" or page.locator("#processSlider").input_value() == "27", f"{label}: slider synced after jump")
    require("608" in page.locator("#readSum").inner_text() and "408" in page.locator("#readDup").inner_text(), f"{label}: endpoint 608/408 after jump")
    require("终点" in page.locator("#processExplain").inner_text(), f"{label}: endpoint explain after jump")
    # 滑杆拖到第 20 单：并集首次满 200
    page.locator("#processSlider").fill("20")
    require(page.locator("#stepOut").inner_text() == "20", f"{label}: step 20 output")
    require("D0116" in page.locator("#readOrder").inner_text(), f"{label}: order 20 id")
    require("200" in page.locator("#readUnion").inner_text(), f"{label}: union 200 at 20")
    require("479" not in page.locator("#processReadout").inner_text() and "582" in page.locator("#readSum").inner_text(), f"{label}: sum 582 at 20")
    require("首次达到容量" in page.locator("#processExplain").inner_text(), f"{label}: explain at 20")
    # 键盘箭头：+1 后解释切换为"不再增长"
    page.locator("#processSlider").press("ArrowRight")
    require(page.locator("#stepOut").inner_text() == "21", f"{label}: slider keyboard step 21")
    require("并集不涨" in page.locator("#processExplain").inner_text(), f"{label}: explain at 21")
    # 终点
    page.locator("#processSlider").fill("27")
    require("608" in page.locator("#readSum").inner_text() and "408" in page.locator("#readDup").inner_text(), f"{label}: endpoint 608/408")
    require("次提及" in page.locator("#processExplain").inner_text(), f"{label}: endpoint explain")
    require("回放" in page.locator(".process-panel").inner_text(), f"{label}: replay note")
    if outer.viewport_size["width"] <= 650:
        # 手机：SVG 等比缩小后图内小字隐藏，关键节点移到图外可读说明
        require(not page.locator(".process-chart .mark-text").first.is_visible(), f"{label}: mobile hides in-chart marks")
        require(not page.locator(".process-chart .axis-text").first.is_visible(), f"{label}: mobile hides axis texts")
        require(not page.locator(".process-chart .cap-label").first.is_visible(), f"{label}: mobile hides capacity label")
        require(page.locator(".process-marks").is_visible(), f"{label}: mobile shows out-of-chart marks")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-process.png"), full_page=True)


def check_scatter_scene(page, outer, label: str) -> None:
    """P1-3 批次探索：下拉选批入口、折叠批次列表、散点与重叠按钮组同步，反馈保持在视线内。"""
    require(page.locator(".scatter-chart circle.pt").count() == 78, f"{label}: 78 points")
    require(page.locator("#batchChips .mini-chip").count() == 78, f"{label}: 78 chips")
    require(not page.locator("#batchChips").is_visible(), f"{label}: batch list collapsed by default")
    require(page.locator("#batchSelect").is_visible(), f"{label}: pick entry visible")
    # 默认焦点批 2
    require("第 2 批" in page.locator(".scatter-focus").inner_text(), f"{label}: default focus")
    require("608" in page.locator(".scatter-focus").inner_text(), f"{label}: focus values")
    # 选批入口：下拉直接切换
    page.locator("#batchSelect").select_option("35")
    outer.wait_for_timeout(250)
    require("第 35 批" in page.locator(".scatter-focus").inner_text(), f"{label}: select entry switches batch")
    assert_in_view(page, "#scatterDetail", f"{label}: feedback in view after select")
    # 点选散点：挑图上最孤立（最近邻像素距离最大）的批次点击
    lone = isolated_batches()[0]
    selected = False
    for _ in range(3):
        page.locator(f".scatter-chart circle.pt[data-batch='{lone}']").click()
        outer.wait_for_timeout(250)
        if f"第 {lone} 批" in page.locator(".scatter-focus").inner_text():
            selected = True
            break
    require(selected, f"{label}: point click selected batch {lone}")
    expect(page.locator(f".scatter-chart circle.pt[data-batch='{lone}']")).to_have_class(re.compile(r"(^| )on( |$)"), timeout=4000)
    # 展开折叠列表，经批次按钮选中重叠点批次（(9,200) 重叠 9 批之一）
    stack_members = [p["group"] for p in json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem1"]["scatter"] if p["orders"] == 9 and p["union_kinds"] == 200]
    require(len(stack_members) >= 2, f"{label}: expected stacked batches at (9,200)")
    page.locator(".batch-details summary").click()
    require(page.locator("#batchChips").is_visible(), f"{label}: batch list expands")
    page.locator(f"#batchChips .mini-chip[data-batch='{stack_members[1]}']").click()
    outer.wait_for_timeout(200)
    require(page.locator(f"#batchChips .mini-chip[data-batch='{stack_members[1]}']").get_attribute("aria-pressed") == "true", f"{label}: chip selected")
    require(f"第 {stack_members[1]} 批" in page.locator(".scatter-focus").inner_text(), f"{label}: focus stacked batch")
    require("重叠" in page.locator("#scatterExplain").inner_text(), f"{label}: overlap note")
    require(page.locator("#overlapMenu").is_visible(), f"{label}: overlap menu visible")
    # 重叠按钮组选中另一批
    page.locator(f"#overlapMenu .mini-chip[data-batch='{stack_members[0]}']").click()
    outer.wait_for_timeout(200)
    require(f"第 {stack_members[0]} 批" in page.locator(".scatter-focus").inner_text(), f"{label}: overlap menu picks exact batch")
    assert_in_view(page, "#scatterDetail", f"{label}: feedback in view after chip switch")
    if outer.viewport_size["width"] <= 650:
        # 手机：隐藏图内轴刻度与容量小字，轴含义移到图外说明
        require(not page.locator(".scatter-chart .axis-text").first.is_visible(), f"{label}: mobile hides axis texts")
        require(not page.locator(".scatter-chart .mark-text").first.is_visible(), f"{label}: mobile hides capacity text")
        require(page.locator(".scatter-caption").is_visible(), f"{label}: mobile shows out-of-chart caption")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-scatter.png"), full_page=True)


def check_result_scene(page, outer, label: str) -> None:
    """P1-4 结果与边界：占比、先判断再揭示，揭示条保持在视线内。"""
    require("78" in page.locator("#batchCount").inner_text(), f"{label}: batch total")
    require("顶满" in page.locator(".ratio-caption").inner_text() and "66" in page.locator(".ratio-caption").inner_text() and "12" in page.locator(".ratio-caption").inner_text(), f"{label}: ratio caption")
    require("是否已经证明" in page.locator(".result-copy h2").inner_text(), f"{label}: judgment question")
    require(page.locator("#revealBand").count() == 0, f"{label}: reveal hidden before judgment")
    page.locator("[data-judge='proven']").click()
    require(page.locator("[data-judge='proven']").get_attribute("aria-pressed") == "true", f"{label}: judgment state")
    require("再想一想" in page.locator("#revealBand").inner_text(), f"{label}: reveal on wrong choice")
    assert_in_view(page, "#revealBand", f"{label}: reveal in view after wrong choice")
    chosen = False
    for _ in range(3):
        page.locator("[data-judge='feasible']").click()
        outer.wait_for_timeout(300)
        if "判断正确" in page.locator("#revealBand").inner_text():
            chosen = True
            break
    require(chosen, f"{label}: reveal on right choice")
    require("未证明" in page.locator("#revealBand").inner_text() and "result1.csv" in page.locator("#revealBand").inner_text(), f"{label}: reveal content")
    require("不能" in page.locator(".boundary").inner_text(), f"{label}: optimality boundary")
    assert_in_view(page, "#revealBand", f"{label}: reveal in view after judgment")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-result.png"), full_page=True)


def check_span_rule_scene(page, outer, label: str) -> None:
    """P2-1 跨度端点：默认 D0031 跨度 199；切换 D0243 时端点、区间、数字与解释同步。"""
    require("D0031" in page.locator("#spanDetail").inner_text(), f"{label}: default order D0031")
    require("199" in page.locator("#spanDetail").inner_text() and "109" in page.locator("#spanDetail").inner_text(), f"{label}: D0031 values")
    # 初始视区断言按规格只查 PC（≥651px）：窄屏允许纵向滚动，操作后反馈可见即可（下方切换后补查）
    if outer.viewport_size["width"] > 650:
        for selector in (".span-chart", ".order-chips", "#spanExplain"):
            assert_in_view(page, selector, f"{label}: initial chart/chips/explain in view")
    require(page.locator(".span-chart .span-pin").count() == 2, f"{label}: two endpoint pins")
    require("跨批查货架必须同时使用 GroupNo" in page.locator(".span-panel").inner_text(), f"{label}: GroupNo note")
    page.locator("[data-spancase='1']").click()
    outer.wait_for_timeout(250)
    require(page.locator("[data-spancase='1']").get_attribute("aria-pressed") == "true", f"{label}: span case state")
    detail = page.locator("#spanDetail").inner_text()
    require("D0243" in detail and "第 1 批" in detail, f"{label}: switched to D0243")
    require("22" in detail and "跨度 ＝ 0" in page.locator("#spanExplain").inner_text(), f"{label}: D0243 zero span")
    require(page.locator(".span-chart .span-pin").count() == 1, f"{label}: single pin for single item")
    assert_in_view(page, "#spanDetail", f"{label}: span feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-span.png"), full_page=True)
    page.locator("[data-spancase='0']").click()
    outer.wait_for_timeout(200)
    require("199" in page.locator("#spanDetail").inner_text(), f"{label}: switch back to D0031")


def check_coexist_scene(page, outer, label: str) -> None:
    """P2-2 共现对照：默认对 P0489/P1820；切到变远反例对时解释同步。"""
    detail = page.locator("#coexistDetail").inner_text()
    require("P0489" in detail and "P1820" in detail, f"{label}: default pair")
    require("4" in detail and "51" in detail and "189" in detail and "15" in detail and "16" in detail, f"{label}: pair values")
    require("共现加权排序" in detail, f"{label}: mechanism note")
    require("解释机制的例子" in page.locator(".coexist-panel").inner_text(), f"{label}: caveat present")
    require(page.locator(".coexist-chart .pair-pin").count() == 4, f"{label}: four pins on two tracks")
    # 切到优化后距离反而变远的反例对（P0275 × P0768）
    page.locator("[data-pair='4']").click()
    outer.wait_for_timeout(250)
    require(page.locator("[data-pair='4']").get_attribute("aria-pressed") == "true", f"{label}: pair state")
    require("P0275" in page.locator("#coexistDetail").inner_text() and "P0768" in page.locator("#coexistDetail").inner_text(), f"{label}: counter pair shown")
    require("反而" in page.locator("#coexistExplain").inner_text(), f"{label}: counter explain")
    assert_in_view(page, "#coexistExplain", f"{label}: coexist feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-coexist.png"), full_page=True)
    page.locator("[data-pair='0']").click()
    outer.wait_for_timeout(200)
    require("51" in page.locator("#coexistDetail").inner_text(), f"{label}: back to default pair")


def check_order_change_scene(page, outer, label: str) -> None:
    """P2-3 前后变化：默认 D0470 168→24；批合计 4151→2748；切到变差订单时明示不暗示每单改善。"""
    fixture = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem2"]["order_change"]
    detail = page.locator("#orderDetail").inner_text()
    require("D0470" in detail and "168" in detail and "24" in detail, f"{label}: D0470 values")
    require("4151" in detail and "2748" in detail, f"{label}: batch totals")
    require("改善" in page.locator("#orderExplain").inner_text(), f"{label}: D0470 improved")
    worse = next(row for row in fixture["orders"] if row["opt_span"] > row["base_span"])
    page.locator("#orderSelect").select_option(worse["order"])
    outer.wait_for_timeout(250)
    require(worse["order"] in page.locator("#orderDetail").inner_text(), f"{label}: switched to worse order")
    require("变差" in page.locator("#orderExplain").inner_text(), f"{label}: worse order flagged")
    assert_in_view(page, "#orderExplain", f"{label}: order feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-order.png"), full_page=True)
    page.locator("#orderSelect").select_option("D0470")
    outer.wait_for_timeout(200)
    require("168" in page.locator("#orderDetail").inner_text(), f"{label}: back to D0470")


def check_batch_effect_scene(page, outer, label: str) -> None:
    """P2-4 78 批柱图：主数字、柱图点选与下拉入口同步；批号不是时间。"""
    headline = page.locator(".effect-headline").inner_text()
    require("154716" in headline and "83922" in headline and "70794" in headline and "45.8%" in headline, f"{label}: headline numbers")
    require(page.locator(".effect-chart .imp-bar").count() == 78, f"{label}: 78 bars")
    require("批号不是时间" in page.locator(".effect-plot").inner_text(), f"{label}: not-a-time note")
    require(page.locator("#batchSelect2").is_visible(), f"{label}: batch select entry")
    # 点选柱：切到第 10 批
    fixture = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem2"]["batches"]
    row10 = next(row for row in fixture if row["group"] == 10)
    page.locator(".effect-chart rect[data-p2batch='10']").click()
    outer.wait_for_timeout(250)
    require("第 10 批" in page.locator("#batchDetail").inner_text(), f"{label}: bar click focuses batch 10")
    expect(page.locator(".effect-chart rect[data-p2batch='10']")).to_have_class(re.compile(r"(^| )on( |$)"), timeout=4000)
    require(str(row10["improvement"]) in page.locator("#batchDetail").inner_text(), f"{label}: batch 10 improvement")
    assert_in_view(page, "#batchDetail", f"{label}: batch feedback in view")
    # 下拉切到第 3 批（29 单：4151 → 2748）
    page.locator("#batchSelect2").select_option("3")
    outer.wait_for_timeout(250)
    require("第 3 批" in page.locator("#batchDetail").inner_text() and "4151" in page.locator("#batchDetail").inner_text() and "2748" in page.locator("#batchDetail").inner_text(), f"{label}: select entry batch 3")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-effect.png"), full_page=True)


def check_boundary2_scene(page, outer, label: str) -> None:
    """P2-5 结论边界：判断前隐藏答案性内容（占比/反例/结论），标题中性；判断后一起揭示。"""
    require(page.locator("#revealBand").count() == 0, f"{label}: reveal hidden before judgment")
    require(page.locator(".ratio-block").count() == 0, f"{label}: ratio hidden before judgment")
    require(page.locator("#counterEvidence").count() == 0, f"{label}: counterexample hidden before judgment")
    require(page.locator(".boundary-panel .boundary").count() == 0, f"{label}: boundary hidden before judgment")
    require("变短了吗" in page.locator("h1").inner_text(), f"{label}: neutral question title")
    panel_before = page.locator(".boundary-panel").inner_text()
    require("871" not in panel_before and "23" not in panel_before and "D0031" not in panel_before, f"{label}: no answer leak before judgment")
    page.locator("[data-judge2='all-better']").click()
    outer.wait_for_timeout(250)
    require("再想一想" in page.locator("#revealBand").inner_text(), f"{label}: reveal on wrong choice")
    assert_in_view(page, "#revealBand", f"{label}: reveal in view after wrong choice")
    require(page.locator(".ratio-seg").count() == 3, f"{label}: three ratio segments after judgment")
    require("D0031" in page.locator("#counterEvidence").inner_text() and "197" in page.locator("#counterEvidence").inner_text() and "199" in page.locator("#counterEvidence").inner_text(), f"{label}: counterexample evidence")
    require("未证明理论最小" in page.locator(".boundary-panel .boundary").inner_text(), f"{label}: boundary after judgment")
    chosen = False
    for _ in range(3):
        page.locator("[data-judge2='mixed']").click()
        outer.wait_for_timeout(300)
        if "判断正确" in page.locator("#revealBand").inner_text():
            chosen = True
            break
    require(chosen, f"{label}: reveal on right choice")
    reveal = page.locator("#revealBand").inner_text()
    require("871" in reveal and "29" in reveal and "23" in reveal and "923" in reveal, f"{label}: outcome counts in reveal")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-boundary.png"), full_page=True)


def check_worker_goal_scene(page, outer, label: str) -> None:
    """P3-1 看懂目标：五条并行任务条、最大值高亮、点选工人看订单数/距离/任务顺序。"""
    require(page.locator(".p3-worker-row").count() == 5, f"{label}: five worker rows")
    require(page.locator(".p3-worker-row .trace-bar.top").count() == 1, f"{label}: makespan bar highlighted")
    panel = page.locator(".p3-panel").inner_text()
    require("870" in panel and "3916" in panel, f"{label}: max vs total numbers")
    require("最大值" in page.locator("#p3GoalExplain").inner_text(), f"{label}: goal explain")
    require("工人 1" in page.locator("#p3WorkerDetail").inner_text(), f"{label}: default worker detail")
    page.locator("[data-p3worker='2']").click()
    outer.wait_for_timeout(250)
    require(page.locator("[data-p3worker='2']").get_attribute("aria-pressed") == "true", f"{label}: worker state")
    detail = page.locator("#p3WorkerDetail").inner_text()
    require("工人 2" in detail and "864" in detail and "→" in detail, f"{label}: worker detail with task order")
    assert_in_view(page, "#p3WorkerDetail", f"{label}: worker feedback in view")
    page.locator("[data-p3worker='1']").click()
    outer.wait_for_timeout(200)
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-goal.png"), full_page=True)


def check_marginal_scene(page, outer, label: str) -> None:
    """P3-2 边际增量陷阱：滑杆回放同步更新条形/读数/解释；终点 3794/0/0/0/0。"""
    require(page.locator("#marginalSlider").get_attribute("max") == "27", f"{label}: marginal slider max")
    require(page.locator("#margStepOut").inner_text() == "1", f"{label}: marginal starts at step 1")
    require("D0095" in page.locator("#margOrder").inner_text(), f"{label}: first order")
    require(page.locator("[data-mbar]").count() == 5, f"{label}: five marginal bars")
    page.locator("#marginalSlider").fill("2")
    outer.wait_for_timeout(200)
    require(page.locator("#margStepOut").inner_text() == "2", f"{label}: marginal step 2")
    require("边际增量＝0" in page.locator("#margExplain").inner_text(), f"{label}: zero-delta trap explained")
    page.locator("[data-jump3='marg']").click()
    outer.wait_for_timeout(250)
    require(page.locator("#margStepOut").inner_text() == "27", f"{label}: marginal jump to end")
    require("终点" in page.locator("#margExplain").inner_text(), f"{label}: marginal endpoint explain")
    dists = page.locator("[data-mdist]").all_inner_texts()
    require(dists == ["3794", "0", "0", "0", "0"], f"{label}: marginal endpoint 3794/0/0/0/0")
    require("3794" in page.locator("#margMax").inner_text(), f"{label}: marginal endpoint max chip")
    assert_in_view(page, "#margExplain", f"{label}: marginal feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-marginal.png"), full_page=True)


def check_lpt_scene(page, outer, label: str) -> None:
    """P3-3 LPT 分担：滑杆回放估算负载；终点 1724/1618/1612/1598/1728；明示不是实际距离。"""
    require(page.locator("#lptSlider").get_attribute("max") == "27", f"{label}: lpt slider max")
    require(page.locator("#lptStepOut").inner_text() == "1", f"{label}: lpt starts at step 1")
    require("独立负载" in page.locator(".p3-panel").inner_text(), f"{label}: independent load wording")
    require("实际行走距离" in page.locator(".p3-panel").inner_text(), f"{label}: not-actual-distance note")
    page.locator("#lptSlider").fill("5")
    outer.wait_for_timeout(200)
    require(page.locator("#lptWorker").inner_text() == "5", f"{label}: lpt step 5 worker")
    loads = page.locator("[data-ldist]").all_inner_texts()
    require(loads == ["398", "396", "390", "376", "372"], f"{label}: lpt loads after 5 orders")
    page.locator("[data-jump3='lpt']").click()
    outer.wait_for_timeout(250)
    require(page.locator("#lptStepOut").inner_text() == "27", f"{label}: lpt jump to end")
    require("终点" in page.locator("#lptExplain").inner_text(), f"{label}: lpt endpoint explain")
    loads = page.locator("[data-ldist]").all_inner_texts()
    require(loads == ["1724", "1618", "1612", "1598", "1728"], f"{label}: lpt endpoint loads balanced")
    assert_in_view(page, "#lptExplain", f"{label}: lpt feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-lpt.png"), full_page=True)


def check_final_routes_scene(page, outer, label: str) -> None:
    """P3-4 核对最终路线：同尺度对照、3794→870、3794→204、2-opt 前后为复算值。"""
    headline = page.locator(".effect-headline").inner_text()
    require("3794" in headline and "870" in headline and "204" in headline, f"{label}: final headline numbers")
    require(page.locator(".p3-compare-block").count() == 2, f"{label}: two compare blocks")
    right = page.locator(".p3-compare-block").nth(1).inner_text()
    require("920" in right and "768" in right and "666" in right, f"{label}: before→after recomputed values")
    require("2-opt" in page.locator("#finalExplain").inner_text(), f"{label}: 2-opt explain")
    require("复算" in page.locator(".p3-panel").inner_text(), f"{label}: recomputation provenance note")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-final.png"), full_page=True)


def check_makespan_scatter_scene(page, outer, label: str) -> None:
    """P3-5 78 批对照散点：两系列标记、点选/下拉批次同步、结论边界。"""
    require(page.locator(".p3-scatter rect.deg-mark").count() == 78, f"{label}: 78 degenerate marks")
    require(page.locator(".p3-scatter circle.lpt-mark").count() == 78, f"{label}: 78 lpt marks")
    headline = page.locator(".effect-headline").inner_text()
    require("3794" in headline and "870" in headline and "107198" in headline and "149288" in headline, f"{label}: global numbers")
    require(page.locator("#batchSelect3").is_visible(), f"{label}: batch select entry")
    page.locator("#batchSelect3").select_option("2")
    outer.wait_for_timeout(250)
    detail = page.locator("#p3BatchDetail").inner_text()
    require("第 2 批" in detail and "2936" in detail and "740" in detail, f"{label}: select entry batch 2")
    assert_in_view(page, "#p3BatchDetail", f"{label}: batch feedback in view")
    page.locator(".p3-scatter circle.lpt-mark[data-p3batch='15']").click()
    outer.wait_for_timeout(250)
    detail = page.locator("#p3BatchDetail").inner_text()
    require("第 15 批" in detail and "3794" in detail and "870" in detail, f"{label}: marker click batch 15")
    require("未证明全局最优" in page.locator(".p3-panel .boundary").inner_text(), f"{label}: heuristic boundary")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-scatter.png"), full_page=True)


def check_order_review_scene(page, outer, label: str) -> None:
    """C-1 自主追踪订单：揭示前无答案、逐项揭示给文件/字段/口径、切换订单后进度重置。"""
    require("D0243" in page.locator("#reviewPanel").inner_text(), f"{label}: default order D0243")
    panel_before = page.locator("#reviewPanel").inner_text()
    require("第 1 批" not in panel_before and "22 号架" not in panel_before and "工人 3" not in panel_before, f"{label}: no answer leak before reveal")
    require("切换" in page.locator(".scene-controls").inner_text(), f"{label}: switch entry")
    page.locator("[data-rstep='1']").click()
    outer.wait_for_timeout(250)
    panel1 = page.locator("#reviewPanel").inner_text()
    require("第 1 批" in panel1 and "11 笔订单" in panel1, f"{label}: step1 batch revealed with batch size")
    require("result1.csv" in panel1 and "GroupNo=1" in panel1, f"{label}: step1 file/field")
    page.locator("[data-rstep='2']").click()
    outer.wait_for_timeout(250)
    panel2 = page.locator("#reviewPanel").inner_text()
    require("22 号架" in panel2 and "距离 ＝ 0" in panel2, f"{label}: step2 shelf/span revealed")
    require("result2.csv" in panel2 and "GroupNo" in panel2, f"{label}: step2 file/field")
    page.locator("[data-rstep='3']").click()
    outer.wait_for_timeout(250)
    panel3 = page.locator("#reviewPanel").inner_text()
    require("工人 3 的第 2 单" in panel3, f"{label}: step3 worker/task revealed")
    require("result3.csv" in panel3 and "TaskNo=2" in panel3, f"{label}: step3 file/field")
    assert_in_view(page, "#reviewStep3", f"{label}: reveal feedback in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-review.png"), full_page=True)
    # 切换 D0031：进度重置、无残留答案；逐项揭示后为第 3 批 / 199 / 工人 1 第 1 单
    page.locator("[data-revieworder='1']").click()
    outer.wait_for_timeout(250)
    panel_reset = page.locator("#reviewPanel").inner_text()
    require("D0031" in panel_reset and "第 3 批" not in panel_reset and "199" not in panel_reset, f"{label}: switch resets reveal")
    for step_no in ("1", "2", "3"):
        page.locator(f"[data-rstep='{step_no}']").click()
        outer.wait_for_timeout(200)
    panel_all = page.locator("#reviewPanel").inner_text()
    require("第 3 批" in panel_all and "199" in panel_all and "工人 1 的第 1 单" in panel_all, f"{label}: D0031 contrast records")
    require("整题地图" in panel_all, f"{label}: cross-reference note")


def check_evidence_chain_scene(page, outer, label: str) -> None:
    """C-2 三问证据链：三段卡片 78/83922/870；点选分段后目标/方法/基线/证据同步；不画同一数值轴。"""
    cards = page.locator(".chain-cards").inner_text()
    require("78" in cards and "83922" in cards and "870" in cards, f"{label}: three segment results")
    require(page.locator(".chain-seg").count() == 3, f"{label}: three segment cards")
    detail = page.locator("#chainDetail").inner_text()
    require("分批" in detail and "best-fit" in detail and "result1.csv" in detail, f"{label}: default focus batch segment")
    require("不画在同一数值轴" in page.locator(".chain-axis-note").inner_text(), f"{label}: not-same-axis note")
    page.locator("[data-chain='place']").click()
    outer.wait_for_timeout(250)
    detail = page.locator("#chainDetail").inner_text()
    require("154716" in detail and "45.8%" in detail and "placement_baseline.csv" in detail, f"{label}: place segment baseline/evidence")
    page.locator("[data-chain='assign']").click()
    outer.wait_for_timeout(250)
    detail = page.locator("#chainDetail").inner_text()
    require("3794" in detail and "870" in detail and "assignment_baseline.csv" in detail, f"{label}: assign segment baseline/evidence")
    assert_in_view(page, "#chainDetail", f"{label}: chain feedback in view")
    page.locator("[data-chain='batch']").click()
    outer.wait_for_timeout(200)
    require("无下界对照" in page.locator("#chainDetail").inner_text(), f"{label}: batch segment no-baseline note")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-chain.png"), full_page=True)


def check_assumption_scene(page, outer, label: str) -> None:
    """C-3 口径依赖：点选条件高亮受影响环节、不受影响环节明确说明、不给新参数数值。"""
    require(page.locator("[data-assume]").count() == 4, f"{label}: four condition chips")
    require("货架上限 N=200" in page.locator("[data-assume='capacity']").inner_text(), f"{label}: capacity chip")
    # 默认 N=200：三个环节都受影响
    require(page.locator(".stage-card.hit").count() == 3, f"{label}: capacity hits all three stages")
    page.locator("[data-assume='workers']").click()
    outer.wait_for_timeout(250)
    require(page.locator(".stage-card.hit").count() == 1, f"{label}: n=5 only hits assign")
    require("不直接进入" in page.locator(".assume-grid").inner_text(), f"{label}: unaffected stage explained")
    assert_in_view(page, ".stage-card.hit", f"{label}: assume feedback in view")
    page.locator("[data-assume='independent']").click()
    outer.wait_for_timeout(250)
    require(page.locator(".stage-card.hit").count() == 2, f"{label}: independence hits place+assign")
    require("GroupNo" in page.locator("#assumeDetail").inner_text(), f"{label}: GroupNo dependency note")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-assume.png"), full_page=True)


def check_fact_check_scene(page, outer, label: str) -> None:
    """C-4 结论判断：判断前无答案渲染、逐条判断逐条揭示、四条后给出结论边界。"""
    require(page.locator(".fact-reveal").count() == 0, f"{label}: no reveal before judgment")
    require(page.locator("#factFinal").count() == 0, f"{label}: final band hidden before all judged")
    panel_before = page.locator(".fact-panel").inner_text()
    require("判断正确" not in panel_before and "再想一想" not in panel_before, f"{label}: no verdict before judgment")
    # s1 是事实
    page.locator("[data-judge4='s1:fact']").click()
    outer.wait_for_timeout(250)
    require("判断正确" in page.locator("#factReveal-s1").inner_text(), f"{label}: s1 fact correct")
    assert_in_view(page, "#factReveal-s1", f"{label}: s1 reveal in view")
    # s4 判断成事实 → 再想一想；改判为尚未证明 → 判断正确
    page.locator("[data-judge4='s4:fact']").click()
    outer.wait_for_timeout(250)
    require("再想一想" in page.locator("#factReveal-s4").inner_text(), f"{label}: s4 wrong choice flagged")
    page.locator("[data-judge4='s4:limit']").click()
    outer.wait_for_timeout(250)
    require("判断正确" in page.locator("#factReveal-s4").inner_text(), f"{label}: s4 limit correct")
    require("未证明" in page.locator("#factReveal-s4").inner_text(), f"{label}: s4 explain content")
    require(page.locator("#factFinal").count() == 0, f"{label}: final band still hidden")
    # 补齐 s2/s3
    page.locator("[data-judge4='s2:fact']").click()
    outer.wait_for_timeout(200)
    page.locator("[data-judge4='s3:fact']").click()
    outer.wait_for_timeout(300)
    require(page.locator("#factFinal").is_visible(), f"{label}: final boundary shown after all judged")
    require("未证明全局最优" in page.locator("#factFinal").inner_text(), f"{label}: final boundary content")
    assert_in_view(page, "#factFinal", f"{label}: final band in view")
    outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-fact.png"), full_page=True)


def check_trace_scene(page, outer, label: str) -> None:
    """全局第 3 幕：三步切换时选中态、说明、证据与图形必须同步。"""
    require("D0031" in page.locator(".trace-panel").inner_text(), f"{label}: trace order")
    steps = {
        "batch": ("第 3 批", "result1.csv"),
        "place": ("199", "result2.csv"),
        "assign": ("工人 1", "assignment_summary.csv"),
    }
    for step_id, (needle, evidence) in steps.items():
        page.locator(f"[data-trace='{step_id}']").click()
        require(page.locator(f"[data-trace='{step_id}']").get_attribute("aria-pressed") == "true", f"{label}: trace state {step_id}")
        panel = page.locator(".trace-panel").inner_text()
        require(needle in panel, f"{label}: trace {step_id} expected {needle}")
        require(evidence in page.locator("#traceEvidence").inner_text(), f"{label}: trace {step_id} evidence")
        if step_id == "place":
            require(page.locator(".trace-pin").count() == 2, f"{label}: shelf pins")
            require(page.locator(".trace-span").count() == 1, f"{label}: span bar")
        if step_id == "assign":
            require(page.locator(".trace-worker").count() == 5, f"{label}: worker bars")
            require(page.locator(".trace-bar.top").count() == 1, f"{label}: makespan highlight")
        outer.wait_for_timeout(650)
    outer.screenshot(path=str(OUT / f"{label}-trace.png"), full_page=True)


def check_four_scene_navigation(page, outer, label: str) -> None:
    """验证幕数可扩展：4 幕页面的圆点、End 键与点页码导航。"""
    target = OUT / "p14-global4.html"
    require(target.is_file(), f"{label}: 4-scene artifact missing")
    page.goto(target.as_uri())
    page.locator("#pageNow").wait_for()
    require(page.locator("#sceneDots button").count() == 4, f"{label}: 4-scene dots")
    page.locator("body").evaluate("el => el.dispatchEvent(new KeyboardEvent('keydown', {key:'End', bubbles:true}))")
    require(page.locator("#pageNow").inner_text() == "04", f"{label}: 4-scene End")
    check_overflow(page, label)
    page.locator("#sceneDots button").nth(3).click()
    require(page.locator("#pageNow").inner_text() == "04", f"{label}: 4-scene dot nav")
    outer.screenshot(path=str(OUT / f"{label}-four-scenes.png"), full_page=True)


def capture_problem1_evidence(browser) -> list[str]:
    """1366×768 独立视口：四幕初始状态与关键交互截图；补查初始可见性、键盘激活与操作后滚动位置。"""
    label = "problem1-evidence-1366x768"
    failures: list[str] = []
    context = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    target = OUT / "p14-problem1.html"
    try:
        scatter_data = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem1"]["scatter"]
        stack_members = [p["group"] for p in scatter_data if p["orders"] == 9 and p["union_kinds"] == 200]
        lone, second_lone = isolated_batches()[:2]
        page.goto(target.as_uri())
        page.locator("#pageNow").wait_for()
        # 第 1 幕：初始 + 重复货品开关
        page.screenshot(path=str(OUT / "problem1-initial-01-union.png"))
        page.locator("[data-dup]").click()
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / "problem1-after-01-dup.png"))
        # 第 2 幕：初始首屏同屏可见曲线、容量线、滑杆与当前读数；初始为第 1 单
        page.locator("#sceneDots button").nth(1).click()
        page.wait_for_timeout(300)
        for selector in (".process-chart", ".process-chart .cap-line", ".process-chart .cap-label", "#processSlider", "#processReadout"):
            assert_in_view(page, selector, f"{label}:scene2-initial")
        require(page.locator("#stepOut").inner_text() == "1", f"{label}: scene2 initial at first order")
        require(not page.locator(".process-marks").is_visible(), f"{label}: desktop keeps in-chart marks")
        page.screenshot(path=str(OUT / "problem1-initial-02-process.png"))
        # 关键交互：滑杆重放到第 20 单（并集首次满 200）
        page.locator("#processSlider").fill("20")
        page.wait_for_timeout(300)
        require("首次达到容量" in page.locator("#processExplain").inner_text(), f"{label}: slider 20 explain")
        page.screenshot(path=str(OUT / "problem1-after-02-slider20.png"))
        # 第 3 幕：初始首屏同屏可见主要分布、选中批次详情与选批入口
        page.locator("#sceneDots button").nth(2).click()
        page.wait_for_timeout(300)
        for selector in (".scatter-chart", "#scatterDetail", "#batchSelect"):
            assert_in_view(page, selector, f"{label}:scene3-initial")
        page.screenshot(path=str(OUT / "problem1-initial-03-scatter.png"))
        # 关键交互：点击重叠点 → 重叠按钮组选中具体批次
        page.locator(f".scatter-chart circle.pt[data-batch='{max(stack_members)}']").click()
        page.wait_for_timeout(400)
        require(page.locator("#overlapMenu").is_visible(), f"{label}: overlap menu after stacked click")
        page.locator(f"#overlapMenu .mini-chip[data-batch='{stack_members[0]}']").click()
        page.wait_for_timeout(400)
        require(f"第 {stack_members[0]} 批" in page.locator(".scatter-focus").inner_text(), f"{label}: exact stacked batch picked")
        page.screenshot(path=str(OUT / "problem1-after-03-overlap.png"))
        # 键盘：Enter / Space 激活散点
        page.locator(f".scatter-chart circle.pt[data-batch='{lone}']").focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
        require(f"第 {lone} 批" in page.locator(".scatter-focus").inner_text(), f"{label}: Enter activates point")
        page.locator(f".scatter-chart circle.pt[data-batch='{second_lone}']").focus()
        page.keyboard.press("Space")
        page.wait_for_timeout(400)
        require(f"第 {second_lone} 批" in page.locator(".scatter-focus").inner_text(), f"{label}: Space activates point")
        page.screenshot(path=str(OUT / "problem1-after-03-keyboard.png"))
        # 滚动位置：滚到舞台底部再经批次列表切批，详情必须回到视线内
        page.locator("#stage").evaluate("el => el.scrollTop = el.scrollHeight")
        page.locator(".batch-details summary").click()
        page.locator("#batchChips .mini-chip[data-batch='2']").click()
        page.wait_for_timeout(600)
        assert_in_view(page, "#scatterDetail", f"{label}: feedback in view after scrolled switch")
        # 第 4 幕：初始 + 判断揭示保持在视线内
        page.locator("#sceneDots button").nth(3).click()
        page.wait_for_timeout(300)
        require(page.locator("#revealBand").count() == 0, f"{label}: no reveal before judgment")
        page.screenshot(path=str(OUT / "problem1-initial-04-result.png"))
        page.locator("[data-judge='feasible']").click()
        page.wait_for_timeout(400)
        require("判断正确" in page.locator("#revealBand").inner_text(), f"{label}: reveal shown")
        assert_in_view(page, "#revealBand", f"{label}: reveal in view")
        page.screenshot(path=str(OUT / "problem1-after-04-judged.png"))
        require(not errors, f"{label}: script errors {errors}")
        print("PASS", label)
    except Exception as error:
        failures.append(f"{label}: {error}")
        page.screenshot(path=str(OUT / f"FAIL-{label}.png"), full_page=True)
    finally:
        context.close()
    return failures


def capture_problem2_evidence(browser) -> list[str]:
    """1366×768 独立视口（PC 为主）：五幕初始状态与关键交互截图；补查初始可见性、键盘激活与操作后滚动位置。"""
    label = "problem2-evidence-1366x768"
    failures: list[str] = []
    context = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    target = OUT / "p14-problem2.html"
    try:
        page.goto(target.as_uri())
        page.locator("#pageNow").wait_for()
        page.wait_for_timeout(800)
        # 幕 1：初始首屏同屏可见货架区间图、端点标记、切换入口与读数
        for selector in (".span-chart", "#spanDetail", "[data-spancase='0']"):
            assert_in_view(page, selector, f"{label}:scene1-initial")
        require(page.locator(".span-chart .span-pin").count() == 2, f"{label}: two endpoint pins")
        page.screenshot(path=str(OUT / "problem2-initial-01-span.png"))
        # 关键交互：切换 D0243
        page.locator("[data-spancase='1']").click()
        page.wait_for_timeout(750)
        require("D0243" in page.locator("#spanDetail").inner_text(), f"{label}: span switched")
        page.screenshot(path=str(OUT / "problem2-after-01-spancase.png"))
        page.locator("[data-spancase='0']").click()
        page.wait_for_timeout(300)
        # 幕 2：初始首屏同屏可见两条同尺度货架轴、默认货品对与对切换入口
        page.locator("#sceneDots button").nth(1).click()
        page.wait_for_timeout(800)
        for selector in (".coexist-chart", "[data-pair='0']"):
            assert_in_view(page, selector, f"{label}:scene2-initial")
        require("51" in page.locator("#coexistDetail").inner_text() and "189" in page.locator("#coexistDetail").inner_text(), f"{label}: default pair values in view")
        page.screenshot(path=str(OUT / "problem2-initial-02-coexist.png"))
        # 关键交互：切到变远反例对，反馈（解释）保持在视线内
        page.locator("[data-pair='4']").click()
        page.wait_for_timeout(750)
        require("反而" in page.locator("#coexistExplain").inner_text(), f"{label}: counter pair explain")
        assert_in_view(page, "#coexistExplain", f"{label}: pair feedback in view")
        page.screenshot(path=str(OUT / "problem2-after-02-pair.png"))
        page.locator("[data-pair='0']").click()
        page.wait_for_timeout(300)
        # 幕 3：初始首屏同屏可见前后对齐区间图、订单切换入口与批合计读数
        page.locator("#sceneDots button").nth(2).click()
        page.wait_for_timeout(800)
        for selector in (".change-chart", "#orderSelect"):
            assert_in_view(page, selector, f"{label}:scene3-initial")
        require("4151" in page.locator("#orderDetail").inner_text() and "2748" in page.locator("#orderDetail").inner_text(), f"{label}: batch totals in scene3")
        page.screenshot(path=str(OUT / "problem2-initial-03-order.png"))
        fixture_change = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))["problem2"]["order_change"]
        worse = next(row for row in fixture_change["orders"] if row["opt_span"] > row["base_span"])
        page.locator("#orderSelect").select_option(worse["order"])
        page.wait_for_timeout(750)
        require("变差" in page.locator("#orderExplain").inner_text(), f"{label}: worse order explain")
        page.screenshot(path=str(OUT / "problem2-after-03-order.png"))
        page.locator("#orderSelect").select_option("D0470")
        page.wait_for_timeout(300)
        # 幕 4：初始首屏同屏可见主数字、柱图分布与点选/选批入口
        page.locator("#sceneDots button").nth(3).click()
        page.wait_for_timeout(800)
        for selector in (".effect-headline", ".effect-chart", "#batchSelect2"):
            assert_in_view(page, selector, f"{label}:scene4-initial")
        page.screenshot(path=str(OUT / "problem2-initial-04-batches.png"))
        # 关键交互：键盘 Enter 激活柱 + 下拉切批后滚动位置保持在详情视线内
        page.locator(".effect-chart rect[data-p2batch='20']").focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(750)
        require("第 20 批" in page.locator("#batchDetail").inner_text(), f"{label}: Enter activates bar")
        page.locator("#stage").evaluate("el => el.scrollTop = el.scrollHeight")
        page.locator("#batchSelect2").select_option("2")
        page.wait_for_timeout(600)
        assert_in_view(page, "#batchDetail", f"{label}: batch detail in view after scrolled switch")
        page.screenshot(path=str(OUT / "problem2-after-04-batch.png"))
        # 幕 5：初始 + 判断揭示保持在视线内
        page.locator("#sceneDots button").nth(4).click()
        page.wait_for_timeout(800)
        require(page.locator("#revealBand").count() == 0, f"{label}: no reveal before judgment")
        require(page.locator(".ratio-block").count() == 0 and page.locator("#counterEvidence").count() == 0, f"{label}: no answer content before judgment")
        require("变短了吗" in page.locator("h1").inner_text(), f"{label}: neutral title")
        page.screenshot(path=str(OUT / "problem2-initial-05-boundary.png"))
        page.locator("[data-judge2='mixed']").click()
        page.wait_for_timeout(750)
        require("判断正确" in page.locator("#revealBand").inner_text(), f"{label}: reveal shown")
        require(page.locator(".ratio-seg").count() == 3 and "D0031" in page.locator("#counterEvidence").inner_text(), f"{label}: answers revealed together")
        assert_in_view(page, "#revealBand", f"{label}: reveal in view")
        page.screenshot(path=str(OUT / "problem2-after-05-judged.png"))
        require(not errors, f"{label}: script errors {errors}")
        print("PASS", label)
    except Exception as error:
        failures.append(f"{label}: {error}")
        page.screenshot(path=str(OUT / f"FAIL-{label}.png"), full_page=True)
    finally:
        context.close()
    return failures


def capture_problem3_evidence(browser) -> list[str]:
    """问题三五幕独立样板（PC 为主）：1366×768 初始状态与关键交互截图；补查初始可见性与反馈视线内。"""
    label = "problem3-evidence-1366x768"
    failures: list[str] = []
    context = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    target = OUT / "p14-problem3.html"
    try:
        page.goto(target.as_uri())
        page.locator("#pageNow").wait_for()
        page.wait_for_timeout(800)
        # 幕 1：初始首屏同屏可见五条任务条、最大值/总和读数与工人详情
        for selector in (".p3-worker-rows", "#p3WorkerDetail", ".p3-chips"):
            assert_in_view(page, selector, f"{label}:scene1-initial")
        require(page.locator(".p3-worker-row .trace-bar.top").count() == 1, f"{label}: scene1 makespan highlight")
        page.screenshot(path=str(OUT / "problem3-initial-01-goal.png"))
        page.locator("[data-p3worker='4']").click()
        page.wait_for_timeout(750)
        require("工人 4" in page.locator("#p3WorkerDetail").inner_text() and "666" in page.locator("#p3WorkerDetail").inner_text(), f"{label}: worker 4 detail")
        page.screenshot(path=str(OUT / "problem3-after-01-worker.png"))
        page.locator("[data-p3worker='1']").click()
        page.wait_for_timeout(300)
        # 幕 2：初始首屏同屏可见五人条形、滑杆与解释；关键交互：滑杆重放 + 跳到终点
        page.locator("#sceneDots button").nth(1).click()
        page.wait_for_timeout(800)
        for selector in (".p3-rows", "#marginalSlider", "#margExplain"):
            assert_in_view(page, selector, f"{label}:scene2-initial")
        require(page.locator("#margStepOut").inner_text() == "1", f"{label}: scene2 initial at step 1")
        page.screenshot(path=str(OUT / "problem3-initial-02-marginal.png"))
        page.locator("#marginalSlider").fill("13")
        page.wait_for_timeout(400)
        require(page.locator("#margStepOut").inner_text() == "13", f"{label}: marginal slider 13")
        page.screenshot(path=str(OUT / "problem3-after-02-slider13.png"))
        page.locator("[data-jump3='marg']").click()
        page.wait_for_timeout(500)
        require(page.locator("[data-mdist]").all_inner_texts() == ["3794", "0", "0", "0", "0"], f"{label}: marginal endpoint in evidence")
        assert_in_view(page, "#margExplain", f"{label}: marginal endpoint explain in view")
        page.screenshot(path=str(OUT / "problem3-after-02-endpoint.png"))
        # 幕 3：初始首屏同屏可见负载条形、滑杆与估算负载说明；跳到终点看均衡
        page.locator("#sceneDots button").nth(2).click()
        page.wait_for_timeout(800)
        for selector in (".p3-rows", "#lptSlider", "#lptExplain"):
            assert_in_view(page, selector, f"{label}:scene3-initial")
        require("独立负载" in page.locator(".p3-panel").inner_text(), f"{label}: load wording in view")
        page.screenshot(path=str(OUT / "problem3-initial-03-lpt.png"))
        page.locator("[data-jump3='lpt']").click()
        page.wait_for_timeout(500)
        require(page.locator("[data-ldist]").all_inner_texts() == ["1724", "1618", "1612", "1598", "1728"], f"{label}: balanced loads endpoint")
        page.screenshot(path=str(OUT / "problem3-after-03-endpoint.png"))
        # 幕 4：初始首屏同屏可见前后对照与主数字
        page.locator("#sceneDots button").nth(3).click()
        page.wait_for_timeout(800)
        for selector in (".effect-headline", ".p3-compare"):
            assert_in_view(page, selector, f"{label}:scene4-initial")
        page.screenshot(path=str(OUT / "problem3-initial-04-final.png"))
        # 幕 5：初始首屏同屏可见散点、下拉选批入口与批详情；点选标记后反馈保持在视线内
        page.locator("#sceneDots button").nth(4).click()
        page.wait_for_timeout(800)
        for selector in (".p3-scatter", "#batchSelect3", "#p3BatchDetail"):
            assert_in_view(page, selector, f"{label}:scene5-initial")
        page.screenshot(path=str(OUT / "problem3-initial-05-scatter.png"))
        page.locator(".p3-scatter rect.deg-mark[data-p3batch='15']").focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(500)
        require("第 15 批" in page.locator("#p3BatchDetail").inner_text(), f"{label}: Enter activates degenerate mark")
        page.locator("#stage").evaluate("el => el.scrollTop = el.scrollHeight")
        page.locator("#batchSelect3").select_option("2")
        page.wait_for_timeout(600)
        assert_in_view(page, "#p3BatchDetail", f"{label}: batch detail in view after scrolled switch")
        page.screenshot(path=str(OUT / "problem3-after-05-batch.png"))
        require(not errors, f"{label}: script errors {errors}")
        print("PASS", label)
    except Exception as error:
        failures.append(f"{label}: {error}")
        page.screenshot(path=str(OUT / f"FAIL-{label}.png"), full_page=True)
    finally:
        context.close()
    return failures


def capture_problem4_evidence(browser) -> list[str]:
    """结论与复核四幕独立样板（PC 为主）：1366×768 初始状态与关键交互截图；补查初始可见性与反馈视线内。"""
    label = "problem4-evidence-1366x768"
    failures: list[str] = []
    context = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    target = OUT / "p14-problem4.html"
    try:
        page.goto(target.as_uri())
        page.locator("#pageNow").wait_for()
        page.wait_for_timeout(800)
        # 幕 1：初始首屏同屏可见切换入口、当前揭示卡与揭示按钮；揭示前无答案（面板整体较高，按卡与控件断言）
        for selector in (".scene-controls", ".review-step.current", "[data-rstep='1']"):
            assert_in_view(page, selector, f"{label}:scene1-initial")
        panel_before = page.locator("#reviewPanel").inner_text()
        require("第 1 批" not in panel_before and "22 号架" not in panel_before, f"{label}: no leak before reveal")
        page.screenshot(path=str(OUT / "problem4-initial-01-review.png"))
        # 关键交互：逐项揭示三步
        for step_no in ("1", "2", "3"):
            page.locator(f"[data-rstep='{step_no}']").click()
            page.wait_for_timeout(400)
        require("工人 3 的第 2 单" in page.locator("#reviewPanel").inner_text(), f"{label}: all steps revealed")
        assert_in_view(page, "#reviewStep3", f"{label}: reveal feedback in view")
        page.screenshot(path=str(OUT / "problem4-after-01-revealed.png"))
        # 切换 D0031 对照：进度重置后再全部揭示
        page.locator("[data-revieworder='1']").click()
        page.wait_for_timeout(400)
        require("第 3 批" not in page.locator("#reviewPanel").inner_text(), f"{label}: reset after switch")
        for step_no in ("1", "2", "3"):
            page.locator(f"[data-rstep='{step_no}']").click()
            page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "problem4-after-01-d0031.png"))
        # 幕 2：初始首屏同屏可见三段卡片、详情区与「不画同一数值轴」说明；点选分段反馈在视线内
        page.locator("#sceneDots button").nth(1).click()
        page.wait_for_timeout(800)
        # 幕 2：初始首屏同屏可见三段卡片与详情区（规格要求项）；「不画同一数值轴」说明在下方，走查已断言文案
        for selector in (".chain-cards", "#chainDetail"):
            assert_in_view(page, selector, f"{label}:scene2-initial")
        page.screenshot(path=str(OUT / "problem4-initial-02-chain.png"))
        page.locator("[data-chain='assign']").click()
        page.wait_for_timeout(500)
        require("3794" in page.locator("#chainDetail").inner_text() and "assignment_baseline.csv" in page.locator("#chainDetail").inner_text(), f"{label}: assign detail in view")
        assert_in_view(page, "#chainDetail", f"{label}: chain feedback in view")
        page.screenshot(path=str(OUT / "problem4-after-02-chain.png"))
        # 幕 3：初始首屏同屏可见条件入口与三环节卡片；点选条件后高亮与解释同步
        page.locator("#sceneDots button").nth(2).click()
        page.wait_for_timeout(800)
        for selector in ("#assumeDetail", ".assume-grid"):
            assert_in_view(page, selector, f"{label}:scene3-initial")
        page.screenshot(path=str(OUT / "problem4-initial-03-assume.png"))
        page.locator("[data-assume='workers']").click()
        page.wait_for_timeout(500)
        require(page.locator(".stage-card.hit").count() == 1, f"{label}: n=5 highlight")
        assert_in_view(page, ".stage-card.hit", f"{label}: assume feedback in view")
        page.screenshot(path=str(OUT / "problem4-after-03-assume.png"))
        # 幕 4：初始无答案；逐条判断后揭示与结论边界保持在视线内
        page.locator("#sceneDots button").nth(3).click()
        page.wait_for_timeout(800)
        require(page.locator(".fact-reveal").count() == 0, f"{label}: no reveal before judgment")
        page.screenshot(path=str(OUT / "problem4-initial-04-fact.png"))
        for value in ("s1:fact", "s2:fact", "s3:fact", "s4:limit"):
            page.locator(f"[data-judge4='{value}']").click()
            page.wait_for_timeout(300)
        require(page.locator("#factFinal").is_visible() and "未证明全局最优" in page.locator("#factFinal").inner_text(), f"{label}: final boundary after judged")
        assert_in_view(page, "#factFinal", f"{label}: final band in view")
        page.screenshot(path=str(OUT / "problem4-after-04-judged.png"))
        require(not errors, f"{label}: script errors {errors}")
        print("PASS", label)
    except Exception as error:
        failures.append(f"{label}: {error}")
        page.screenshot(path=str(OUT / f"FAIL-{label}.png"), full_page=True)
    finally:
        context.close()
    return failures


def main() -> int:
    OUT.mkdir(exist_ok=True)
    build_four_scene_artifact()
    failures: list[str] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        for width, height in VIEWS:
            context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
            for section in ("global", "problem1", "problem2", "problem3", "problem4"):
                for embedded in (False, True):
                    label = f"{section}-{width}x{height}-{'iframe' if embedded else 'standalone'}"
                    page = context.new_page()
                    errors: list[str] = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    target = OUT / (f"preview-{section}.html" if embedded else f"p14-{section}.html")
                    try:
                        page.goto(target.as_uri())
                        lesson = page.frame_locator("iframe") if embedded else page
                        lesson.locator("#pageNow").wait_for()
                        check_lesson(lesson, page, section, label)
                        require(not errors, f"{label}: script errors {errors}")
                        page.wait_for_timeout(650)
                        page.screenshot(path=str(OUT / f"{label}.png"), full_page=True)
                        if embedded:
                            page.locator("#full").click()
                            require(page.locator("body.full").count() == 1, f"{label}: fullscreen")
                            check_overflow(lesson, label + ":fullscreen")
                            page.screenshot(path=str(OUT / f"{label}-fullscreen.png"), full_page=True)
                        print("PASS", label)
                    except Exception as error:
                        failures.append(f"{label}: {error}")
                        page.screenshot(path=str(OUT / f"FAIL-{label}.png"), full_page=True)
                    finally:
                        page.close()
            context.close()
        browser.close()
    # 问题一四幕独立样板：1366×768 初始状态/关键交互取证与补查。
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        failures.extend(capture_problem1_evidence(browser))
        browser.close()
    # 问题二五幕独立样板（PC 为主）：1366×768 初始状态/关键交互取证与补查。
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        failures.extend(capture_problem2_evidence(browser))
        browser.close()
    # 问题三五幕独立样板（PC 为主）：1366×768 初始状态/关键交互取证与补查。
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        failures.extend(capture_problem3_evidence(browser))
        browser.close()
    # 结论与复核四幕独立样板（PC 为主）：1366×768 初始状态/关键交互取证与补查。
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        failures.extend(capture_problem4_evidence(browser))
        browser.close()
    # 幕数扩展性：用 4 幕全局配置生成独立页，验证导航（仅 1366×768 一组）。
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            check_four_scene_navigation(page, page, "global4-1366x768")
            require(not errors, f"global4: script errors {errors}")
            print("PASS global4-1366x768")
        except Exception as error:
            failures.append(f"global4-1366x768: {error}")
            page.screenshot(path=str(OUT / "FAIL-global4-1366x768.png"), full_page=True)
        finally:
            page.close()
        context.close()
        browser.close()
    for failure in failures:
        print("FAIL", failure, file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
