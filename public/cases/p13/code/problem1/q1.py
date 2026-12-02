"""问题一：对附件2（216 色）与附件3（200 色）逐色选最近瓷砖编号。

主口径 CIE76 Lab 色差，对照口径 sRGB 欧氏距离，并做跨口径一致性与偏差分析。
输出 result1.csv / result2.csv（严格按附件4：序号 + 瓷砖颜色编号两列）。
路径统一在同目录 case_config.py 修改。
"""

import sys

import case_config as cfg
import common as cm


def solve_image(filename, alias, template, metric):
    """对单个附件逐色求最近瓷砖，返回逐行明细。"""
    colors = cm.load_image_colors(filename, (alias,))
    expected = cm.load_submission_template(template)
    if [seq for seq, _ in colors] != expected:
        raise ValueError(f"{filename} 的序号与提交模板不一致，无法按附件4对齐")
    rows = []
    for seq, rgb in colors:
        tile_id, dist, tile_rgb = cm.nearest_tile(rgb, metric)
        rows.append({
            "seq": seq, "rgb": rgb, "tile_id": tile_id,
            "dist": dist, "tile_rgb": tile_rgb,
        })
    return rows


def agreement_stats(rows_lab, rows_rgb):
    """统计 Lab 主口径与 RGB 对照口径选色编号的一致率。"""
    same = sum(1 for a, b in zip(rows_lab, rows_rgb) if a["tile_id"] == b["tile_id"])
    return {"same": same, "total": len(rows_lab), "rate": same / len(rows_lab)}


def disagreement_detail(rows_lab, rows_rgb):
    """列出两种口径选色不一致的样本，供人工核查。"""
    out = []
    for a, b in zip(rows_lab, rows_rgb):
        if a["tile_id"] != b["tile_id"]:
            out.append({
                "seq": a["seq"], "rgb": cm.fmt_rgb(a["rgb"]),
                "lab_id": a["tile_id"], "rgb_id": b["tile_id"],
            })
    return out


def tile_frequency(rows):
    """统计各瓷砖被选次数，用于发现未被覆盖的瓷砖。"""
    freq = {tid: 0 for tid in cm.TILE_IDS}
    for row in rows:
        freq[row["tile_id"]] += 1
    return freq


def uncovered_tiles(freq):
    return [tid for tid, count in freq.items() if count == 0]


def mean_nearest_distance(rows):
    return sum(row["dist"] for row in rows) / len(rows)


def write_submission(rows, out_name):
    """按附件4写结果文件：序号 + 瓷砖颜色编号，只写编号不写 RGB。"""
    cm.write_csv(
        cfg.RESULT_DIR / out_name,
        ["序号", "瓷砖颜色编号"],
        [[row["seq"], row["tile_id"]] for row in rows],
    )


def write_detail(rows, out_name):
    """写逐色明细（用于验算与成果页配图，不作为提交文件）。"""
    cm.write_csv(
        cfg.RESULT_DIR / out_name,
        ["序号", "原色RGB", "瓷砖编号", "瓷砖RGB", "CIE76色差"],
        [[row["seq"], cm.fmt_rgb(row["rgb"]), row["tile_id"],
          cm.fmt_rgb(row["tile_rgb"]), round(row["dist"], 4)] for row in rows],
    )


def build_answer():
    """返回问题一的完整结果对象（不落盘，供 run_all 汇总）。"""
    result = {}
    for key, filename, alias, template, out_name, detail_name in [
        ("image1", "附件2：图像1颜色列表.txt", "附件2", "result1.txt", "result1.csv", "detail1.csv"),
        ("image2", "附件3：图像2颜色列表.txt", "附件3", "result2.txt", "result2.csv", "detail2.csv"),
    ]:
        lab_rows = solve_image(filename, alias, template, "lab")
        rgb_rows = solve_image(filename, alias, template, "rgb")
        write_submission(lab_rows, out_name)
        write_detail(lab_rows, detail_name)
        colors = [row["rgb"] for row in lab_rows]
        freq = tile_frequency(lab_rows)
        result[key] = {
            "n": len(lab_rows),
            "submission": out_name,
            "lab_summary": cm.palette_distance_summary(colors, "lab"),
            "rgb_baseline": cm.palette_distance_summary(colors, "rgb"),
            "mean_lab_distance": mean_nearest_distance(lab_rows),
            "agreement": agreement_stats(lab_rows, rgb_rows),
            "disagreements": disagreement_detail(lab_rows, rgb_rows),
            "tile_frequency": freq,
            "uncovered_tiles": uncovered_tiles(freq),
        }
    all_rows = solve_image("附件2：图像1颜色列表.txt", "附件2", "result1.txt", "lab") + \
        solve_image("附件3：图像2颜色列表.txt", "附件3", "result2.txt", "lab")
    all_freq = tile_frequency(all_rows)
    result["combined"] = {
        "n": len(all_rows),
        "mean_lab_distance": mean_nearest_distance(all_rows),
        "uncovered_tiles": uncovered_tiles(all_freq),
        "top_tiles": sorted(all_freq.items(), key=lambda item: (-item[1], item[0]))[:6],
    }
    return result


if __name__ == "__main__":
    cm.ensure_dirs()
    payload = build_answer()
    cm.write_json(cfg.RESULT_DIR / "problem1.json", payload)
    print("问题一完成：image1=%d 色, image2=%d 色" % (payload["image1"]["n"], payload["image2"]["n"]))
    sys.stdout.flush()
